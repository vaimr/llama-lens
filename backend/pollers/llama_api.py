"""llama-server HTTP 采集器（LlamaPoller）。

- /slots 每 interval（默认 1s）轮询；/props + /v1/models 每 slow_interval（默认 30s）。
- 每 slot 速度差分（n_decoded / n_prompt_tokens_processed），任务开始/结束事件。
- 连续 3 次请求失败 → online=False + llama_down 事件；恢复 → llama_up。
- 模型路径变化 → model_change 事件。
- dialect="gufo"（add-gufo-support, design D1）：同一循环形状内的 gufo 方言 —
  ctx 数学（prompt-only + decoded）、speculative 保留、/props modalities
  объектная форма、/v1/models extras、slow-цикл /metrics → телеметрия +
  mtp_acceptance（ring）。
- 兼容 Python 3.9。
"""
import asyncio
import logging
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from ..config import HostConfig
from ..events import EventDetector
from ..store import RingBuffer
from ._modality import modalities as _modalities
from ._url import base_url
from . import _prom

log = logging.getLogger("llamalens.llama")

FAIL_OFFLINE = 3  # 连续失败次数 → 判定离线


def _slot_decoded(slot: dict) -> Optional[int]:
    """slot 已解码 token 数。

    上游 llama.cpp：顶层 n_decoded 字段。
    部分自定义 build：无顶层 n_decoded，计数在 next_token[0].n_decoded；
    且该 build 的 n_prompt_tokens 已包含 decoded（即上下文已用总量）。
    """
    n = slot.get("n_decoded")
    if n is not None:
        try:
            return int(n)
        except (TypeError, ValueError):
            return None
    nt = slot.get("next_token")
    if isinstance(nt, list) and nt and isinstance(nt[0], dict):
        n = nt[0].get("n_decoded")
        if n is not None:
            try:
                return int(n)
            except (TypeError, ValueError):
                return None
    return None


# ---------------------------------------------------------------------------
# gufo /metrics: курация curated-подмножества (design D5)
# ---------------------------------------------------------------------------

# Средние задержки: mean = <семейство>_sum / <семейство>_count (count > 0)
_GUFO_LATENCY_FAMILIES = (
    ("ttft_s", "gufo_time_to_first_token_seconds"),
    ("itl_s", "gufo_inter_token_latency_seconds"),
    ("e2e_s", "gufo_e2e_request_latency_seconds"),
    ("queue_s", "gufo_request_queue_seconds"),
)


def _prom_value(families: Dict[str, List["_prom.Sample"]], name: str) -> Optional[float]:
    """Значение sample без labels заданного семейства; None — семейство отсутствует."""
    samples = families.get(name)
    if not samples:
        return None
    for labels, v in samples:
        if not labels:
            return v
    return samples[0][1]


def _curate_gufo_telemetry(
        families: Dict[str, List["_prom.Sample"]]) -> Dict[str, Any]:
    """Curated-подмножество gufo /metrics → telemetry["gufo"] (design D5).

    Ключ включается только если соответствующее семейство присутствовало;
    пустые под-словари отбрасываются. Неизвестные семейства игнорируются.
    """
    out: Dict[str, Any] = {}

    def _counter(key: str, family: str, target: Dict[str, int]) -> None:
        v = _prom_value(families, family)
        if v is not None:
            target[key] = int(v)

    spec: Dict[str, int] = {}
    _counter("rounds", "llamacpp:spec_decode_num_drafts_total", spec)
    _counter("proposed", "llamacpp:spec_decode_num_draft_tokens_total", spec)
    _counter("accepted", "llamacpp:spec_decode_num_accepted_tokens_total", spec)
    if spec:
        out["spec"] = spec

    prefix_cache: Dict[str, int] = {}
    _counter("queries", "gufo_prefix_cache_queries_total", prefix_cache)
    _counter("hits", "gufo_prefix_cache_hits_total", prefix_cache)
    if prefix_cache:
        out["prefix_cache"] = prefix_cache

    kv = _prom_value(families, "llamacpp:kv_cache_usage_ratio")
    if kv is not None:
        out["kv_usage"] = kv

    requests: Dict[str, int] = {}
    _counter("processing", "llamacpp:requests_processing", requests)
    _counter("deferred", "llamacpp:requests_deferred", requests)
    if requests:
        out["requests"] = requests

    ntm = _prom_value(families, "llamacpp:n_tokens_max")
    if ntm is not None:
        out["n_tokens_max"] = int(ntm)

    dl = _prom_value(families, "gufo_device_lost_total")
    if dl is not None:
        out["device_lost"] = int(dl)

    pre = _prom_value(families, "gufo_request_preemptions_total")
    if pre is not None:
        out["preemptions"] = int(pre)

    finished: Dict[str, int] = {}
    for labels, v in families.get("gufo_request_success_total") or []:
        reason = labels.get("finished_reason")
        if reason is None:
            continue
        finished[reason] = finished.get(reason, 0) + int(v)
    if finished:
        out["finished"] = finished

    latency: Dict[str, float] = {}
    for key, base in _GUFO_LATENCY_FAMILIES:
        s = _prom_value(families, base + "_sum")
        c = _prom_value(families, base + "_count")
        if s is not None and c is not None and c > 0:
            latency[key] = s / c
    if latency:
        out["latency"] = latency

    totals: Dict[str, int] = {}
    _counter("prompt", "llamacpp:prompt_tokens_total", totals)
    _counter("cached", "llamacpp:prompt_tokens_cached_total", totals)
    _counter("predicted", "llamacpp:tokens_predicted_total", totals)
    if totals:
        out["totals"] = totals

    return out


class _SlotState:
    __slots__ = ("prev_task_id", "prev_decoded", "prev_prompt_processed",
                 "prev_ts", "task_start_ts", "gen_speed", "prompt_speed")

    def __init__(self):
        self.prev_task_id: Optional[int] = None
        self.prev_decoded = 0
        self.prev_prompt_processed = 0
        self.prev_ts: Optional[float] = None
        self.task_start_ts: Optional[float] = None
        self.gen_speed = 0.0
        self.prompt_speed = 0.0


class LlamaPoller:
    """每主机一个 HTTP 采集器。state 供 HostMonitor.snapshot 读取。

    dialect: "llamacpp"（默认）或 "gufo" — gufo 是同一循环形状内的方言
    （design D1/add-gufo-support）：仅字段语义不同（ctx 数学、speculative、
    /props modalities 形式、/v1/models extras、/metrics  телеметрия）。
    ring: Optional[RingBuffer] — gufo-диалект пушит mtp_acceptance из
    дельт /metrics-счётчиков (design D4); llamacpp-диалект ring не использует.
    """

    def __init__(self, cfg: HostConfig, events: EventDetector, stats=None,
                 dialect: str = "llamacpp", ring: Optional[RingBuffer] = None):
        if dialect not in ("llamacpp", "gufo"):
            raise ValueError("неизвестный dialect: %s" % dialect)
        self.cfg = cfg
        self.events = events
        self.stats = stats  # Optional[HostStats]: совокупная статистика (дельты /slots)
        self.dialect = dialect
        self.ring = ring    # Optional[RingBuffer]: серии mtp_acceptance (gufo, D4)
        # URL prefix: path "v1/llama" → "/v1/llama", empty → ""
        raw_path = cfg.llama.path
        if raw_path:
            self._prefix = "/" + raw_path
        else:
            self._prefix = ""
        self.state: Dict[str, Any] = {
            "online": False,
            "model": {},
            "slots": [],
            "ctx": {"used": None, "total": 0},
            "gen_speed_tps": 0.0,
            "prompt_speed_tps": 0.0,
            "telemetry": {},
        }
        self._slot_states: Dict[int, _SlotState] = {}
        self._mtp_prev: Optional[Tuple[float, float]] = None  # (accepted, proposed)
        self._fail_count = 0
        self._client: Optional[httpx.AsyncClient] = None
        self._stopped = False
        self._model_path: Optional[str] = None

    def set_dialect(self, name: str) -> None:
        """Переключение диалекта БЕЗ сброса _slot_states (id слотов
        совместимы, design D1).

        Вызывается монитором, когда авто-детект заключает gufo, пока
        временный LlamaPoller работает: дифф-базы (скорости, состояние
        задачи) переживают переключение, ctx-математика меняется сразу.
        """
        if name not in ("llamacpp", "gufo"):
            raise ValueError("неизвестный dialect: %s" % name)
        self.dialect = name

    # ------------------------------------------------------------------
    async def start(self) -> None:
        host = self.cfg.llama.host
        port = self.cfg.llama.port
        log.info("[%s] LlamaPoller 启动 %s:%s%s（%.1fs / 慢 %.1fs）",
                 self.cfg.id, host, port, self._prefix,
                 self.cfg.llama.interval, self.cfg.llama.slow_interval)
        self._client = httpx.AsyncClient(
            base_url=base_url(host, port),
            timeout=self.cfg.llama.timeout,
        )
        last_slow = 0.0
        try:
            while not self._stopped:
                try:
                    now = time.time()
                    await self._poll_fast(now)
                    if now - last_slow >= self.cfg.llama.slow_interval:
                        last_slow = now
                        await self._poll_slow(now)
                except Exception:
                    # 单周期异常（如 /slots 返回畸形数据）不能杀死整个 poller 任务，
                    # 否则该主机的 llama 采集将永久停止且无重启机制（同 SshPoller/LogPoller）
                    log.exception("[%s] llama 采集周期异常", self.cfg.id)
                await asyncio.sleep(self.cfg.llama.interval)
        finally:
            await self._client.aclose()

    def stop(self) -> None:
        self._stopped = True

    # ------------------------------------------------------------------
    async def _poll_fast(self, now: float) -> None:
        try:
            # /slots 即可判定在线（模型未加载 503 / 服务宕机连接失败），无需再发 /health
            resp = await self._client.get(self._prefix + "/slots")
            resp.raise_for_status()
            data = resp.json()
        except Exception as e:
            self._on_fail(now, e)
            return

        # 新版 llama.cpp 返回裸数组 [ {...} ]，旧版返回 {"slots": [...]}
        if isinstance(data, list):
            slots = data
        elif isinstance(data, dict):
            slots = data.get("slots")
            if slots is None and "default" in data:
                slots = [data["default"]]
        else:
            slots = None
        if not isinstance(slots, list):
            if self.dialect == "gufo":
                # gufo (как basalt):畸形 тело → упавший цикл; правило
                # последовательных сбоев (FAIL_OFFLINE) применяется.
                self._on_fail(now, ValueError(
                    "malformed /slots body: %s" % type(data).__name__))
                return
            # llamacpp: прежнее толерантное поведение — пустой список слотов
            slots = []

        self._fail_count = 0
        if not self.state["online"]:
            self.state["online"] = True
            self.events.set_llama_online(now, True, (self.state["model"] or {}).get("name", ""))
        self._process_slots(slots, now)

    def _on_fail(self, now: float, err: Exception) -> None:
        self._fail_count += 1
        if self._fail_count == 1 or self._fail_count % 30 == 0:
            log.warning("[%s] llama 请求失败(%d): %s", self.cfg.id, self._fail_count, err)
        if self._fail_count >= FAIL_OFFLINE and self.state["online"]:
            self.state["online"] = False
            self.state["gen_speed_tps"] = 0.0
            self.state["prompt_speed_tps"] = 0.0
            for s in self.state["slots"]:
                s["gen_speed_tps"] = 0.0
                s["prompt_speed_tps"] = 0.0
            self.events.set_llama_online(now, False)

    # ------------------------------------------------------------------
    def _process_slots(self, slots: list, now: float) -> None:
        out = []
        total_gen = 0.0
        total_prompt = 0.0
        agg_used = None
        agg_total = 0
        for slot in slots:
            if not isinstance(slot, dict):
                continue
            sid = slot.get("id", 0)
            st = self._slot_states.get(sid)
            if st is None:
                st = _SlotState()
                self._slot_states[sid] = st
            self._diff_slot(st, slot, now)

            n_ctx = slot.get("n_ctx") or 0
            if self.dialect == "gufo":
                # gufo: n_prompt_tokens — только prompt; decoded добавляется
                # (顶层 n_decoded или фолбэк next_token[0].n_decoded; design D2).
                ctx_used = (slot.get("n_prompt_tokens") or 0) + (_slot_decoded(slot) or 0)
            elif slot.get("n_decoded") is not None:
                # 上游 build：n_prompt_tokens 仅 prompt，需加 n_decoded；
                # 自定义 build（无顶层 n_decoded）：n_prompt_tokens 已含 decoded
                ctx_used = (slot.get("n_prompt_tokens") or 0) + (slot.get("n_decoded") or 0)
            else:
                ctx_used = slot.get("n_prompt_tokens") or 0
            params = slot.get("params")
            if params is None:
                # Нет объекта params: сохраняем серверный верхнеуровневый
                # булев флаг (gufo и любой build, рапортующий его напрямую;
                # design D2 — прежний код затирал его значением False).
                item_spec = bool(slot.get("speculative"))
            else:
                item_spec = bool((params.get("speculative") or {}).get("types") or [])
            item = dict(slot)
            item["n_decoded"] = _slot_decoded(slot)
            item["gen_speed_tps"] = round(st.gen_speed, 2)
            item["prompt_speed_tps"] = round(st.prompt_speed, 2)
            item["ctx_used"] = ctx_used
            item["ctx_pct"] = round(ctx_used / n_ctx * 100.0, 2) if n_ctx else None
            item["speculative"] = item_spec
            out.append(item)
            if agg_used is None or ctx_used > agg_used:
                agg_used = ctx_used
            if n_ctx > agg_total:
                agg_total = n_ctx
            if slot.get("is_processing"):
                total_gen = max(total_gen, st.gen_speed)
                total_prompt = max(total_prompt, st.prompt_speed)
        self.state["slots"] = out
        self.state["gen_speed_tps"] = round(total_gen, 2)
        self.state["prompt_speed_tps"] = round(total_prompt, 2)
        self.state["ctx"] = {"used": agg_used, "total": agg_total}
        # Совокупная статистика (аналог llama-swap): дельты по всем слотам.
        if self.stats is not None:
            try:
                self.stats.observe(out, now)
            except Exception:
                log.exception("[%s] stats.observe  упала", self.cfg.id)

    def _diff_slot(self, st: _SlotState, slot: dict, now: float) -> None:
        """按架构文档 §4.1 的差分算法更新单 slot 速度与任务事件。"""
        task_id = slot.get("id_task")
        n_decoded = _slot_decoded(slot)
        n_prompt_processed = slot.get("n_prompt_tokens_processed") or 0
        dt = (now - st.prev_ts) if st.prev_ts is not None else 0.0

        if slot.get("is_processing"):
            if st.prev_task_id is None:
                st.task_start_ts = now
                self.events.set_task_running(now, True, task_id, slot.get("n_prompt_tokens"))
            if task_id != st.prev_task_id or (
                    n_decoded is not None and n_decoded < st.prev_decoded):
                # 新任务（或任务边界）：重置基线，本周期速度 = 0
                st.prev_task_id = task_id
                st.prev_decoded = n_decoded if n_decoded is not None else 0
                st.prev_prompt_processed = n_prompt_processed
                st.gen_speed = 0.0
                st.prompt_speed = 0.0
            else:
                if dt > 0:
                    if n_decoded is not None:
                        st.gen_speed = max(0.0, (n_decoded - st.prev_decoded) / dt)
                    st.prompt_speed = max(
                        0.0, (n_prompt_processed - st.prev_prompt_processed) / dt)
                if n_decoded is not None:
                    st.prev_decoded = n_decoded
                st.prev_prompt_processed = n_prompt_processed
        else:
            if st.prev_task_id is not None:
                duration = (now - st.task_start_ts) if st.task_start_ts else None
                avg = (st.prev_decoded / duration) if (duration and duration > 0) else None
                self.events.task_end_with_stats(
                    now, st.prev_task_id, st.prev_decoded, duration, avg)
                st.prev_task_id = None
                st.task_start_ts = None
            st.gen_speed = 0.0
            st.prompt_speed = 0.0
        st.prev_ts = now

    # ------------------------------------------------------------------
    async def _poll_slow(self, now: float) -> None:
        model = dict(self.state["model"] or {})
        try:
            resp = await self._client.get(self._prefix + "/props")
            resp.raise_for_status()
            props = resp.json()
            model.update(self._parse_props(props))
        except Exception as e:
            log.debug("[%s] /props 失败: %s", self.cfg.id, e)
        try:
            resp = await self._client.get(self._prefix + "/v1/models")
            resp.raise_for_status()
            data = (resp.json() or {}).get("data") or []
            if data:
                model.update(self._parse_v1_model(data[0]))
                if self.dialect == "gufo":
                    self._apply_gufo_v1_extras(model, data[0])
        except Exception as e:
            log.debug("[%s] /v1/models 失败: %s", self.cfg.id, e)
        if self.dialect == "gufo":
            # gufo-only эндпоинт (design D5/D6): независимый guard — сбой
            # сохраняет предыдущую телеметрию и не трогает модель.
            await self._poll_gufo_metrics(now)

        if model:
            self.state["model"] = model
            path = model.get("path")
            if path and path != self._model_path:
                if self._model_path is not None:
                    self.events.set_model(now, path)
                self._model_path = path

    def _apply_gufo_v1_extras(self, model: Dict[str, Any], m: Any) -> None:
        """gufo /v1/models extras (design D6, task 2.3).

        context_length → n_ctx, когда /props не сообщил n_ctx (у gufo /props
        его нет); architecture.input_modalities → фолбэк modalities, когда
        /props не поставил modalities. owned_by сохраняет _parse_v1_model.
        """
        if not isinstance(m, dict):
            return
        if model.get("n_ctx") is None and m.get("context_length") is not None:
            model["n_ctx"] = m["context_length"]
        if not model.get("modalities"):
            arch = m.get("architecture")
            input_mod = arch.get("input_modalities") if isinstance(arch, dict) else None
            if input_mod:
                model["modalities"] = _modalities(input_mod)

    async def _poll_gufo_metrics(self, now: float) -> None:
        """gufo slow-цикл: /metrics (Prometheus text) → state["telemetry"]
        ["gufo"] + серия mtp_acceptance в ring (tasks 3.2/3.3, designs D4/D5).

        Независимый guard (D6): сбой запроса или畸形 тело → предыдущая
        телеметрия сохраняется, модель не очищается, исключение не поднимается.
        """
        try:
            resp = await self._client.get(self._prefix + "/metrics")
            resp.raise_for_status()
            body = resp.text
        except Exception as e:
            log.debug("[%s] /metrics 失败: %s", self.cfg.id, e)
            return
        families = _prom.parse(body)
        curated = _curate_gufo_telemetry(families)
        if curated:
            self.state["telemetry"] = {"gufo": curated}
        self._push_mtp_acceptance(families, now)

    def _push_mtp_acceptance(self, families: Dict[str, List["_prom.Sample"]],
                             now: float) -> None:
        """mtp_acceptance из дельт кумулятивных spec-decode счётчиков (D4).

        proposed_delta > 0 → пуш accepted_delta/proposed_delta (доля 0–1);
        proposed_delta == 0 → НЕ пушим (разрыв, а не ложный ноль);
        убывание счётчиков (рестарт сервера) → ре-база без пуша;
        первый образец → только база, без пуша.
        """
        if self.ring is None:
            return
        acc = _prom_value(families, "llamacpp:spec_decode_num_accepted_tokens_total")
        prop = _prom_value(families, "llamacpp:spec_decode_num_draft_tokens_total")
        if acc is None or prop is None:
            return  # семейства отсутствуют: базу не трогаем
        prev = self._mtp_prev
        if prev is not None:
            d_acc = acc - prev[0]
            d_prop = prop - prev[1]
            if d_prop > 0 and d_acc >= 0:
                self.ring.push("mtp_acceptance", now, round(d_acc / d_prop, 4))
            # иначе: нет draft-ростов или сброс счётчиков → ре-база без пуша
        self._mtp_prev = (acc, prop)

    def _parse_props(self, props: dict) -> Dict[str, Any]:
        model = {}
        path = props.get("model_path") or ""
        model["path"] = path
        model["name"] = props.get("model_alias") or (path.rsplit("/", 1)[-1] if path else "")
        for k in ("ftype", "n_embd", "n_vocab", "n_ctx", "n_ctx_train", "vocab_type", "owned_by"):
            if props.get(k) is not None:
                model[k] = props[k]
        # mmproj — llama.cpp /props 可能包含 mmproj_path
        mmproj = props.get("mmproj_path")
        if mmproj:
            model["mmproj_path"] = mmproj
        if self.dialect == "gufo":
            # gufo /props: modalities в объектной форме ({"vision": true, ...})
            # — общий нормализатор (design D5/task 2.2); list-форма тоже.
            model["modalities"] = _modalities(props.get("modalities"))
        else:
            modalities = props.get("modalities") or []
            model["modalities"] = {
                "vision": "image" in modalities,
                "video": "video" in modalities,
                "audio": "audio" in modalities,
            }
        caps = props.get("capabilities") or []
        model["capabilities"] = caps
        return model

    @staticmethod
    def _parse_v1_model(m: dict) -> Dict[str, Any]:
        model = {}
        # 定制 build（llama-cpp-turboquant）把元数据放在 data[0].meta 下，
        # 顶层字段为 null；先读顶层，再回退 meta（架构文档 §5.1 数据模型）。
        meta = m.get("meta") or {}
        for k in ("n_params", "n_embd", "n_vocab", "size", "ftype",
                  "vocab_type", "n_ctx", "n_ctx_train"):
            v = m.get(k)
            if v is None:
                v = meta.get(k)
            if v is not None:
                model[k] = v
        if model.get("size") is not None:
            model["file_size"] = model["size"]
        if m.get("owned_by"):
            model.setdefault("owned_by", m["owned_by"])
        return model
