"""basalt HTTP 采集器（BasaltPoller）。

- /slots 每 interval（默认 1s）轮询；/props + /v1/models 每 slow_interval（默认 30s）。
- 不调用 /health —— 后端类型检测（llamacpp/basalt）是 monitor.py 的职责（design D1）。
- 槽位归一化（design D3）：n_decoded←generated、n_prompt_tokens←prompt_tokens、
  原生 ctx_used 保留、ctx_pct=ctx_used/n_ctx、gen_speed_tps←tok_s（回退 generated 差分）、
  prompt_speed_tps←prefill_done 分块差分（块间保持上次速率，D24）、idle→processing 合成递增 id_task。
- 连续 3 次请求失败 → online=False + llama_down 事件；恢复 → llama_up。
- 模型路径变化 → model_change 事件。
- 接口与 LlamaPoller 同构（cfg, events, stats）+ 可选 ring（环形序列，design D4）。
- 兼容 Python 3.9。
"""
import asyncio
import logging
import time
from typing import Any, Dict, Optional

import httpx

from ..config import HostConfig
from ..events import EventDetector
from ..store import RingBuffer
from ._url import base_url

log = logging.getLogger("llamalens.basalt")

FAIL_OFFLINE = 3  # 连续失败次数 → 判定离线


def _as_int(v: Any) -> int:
    """容错转 int（None/мусор → 0）；basalt 所有原生字段都可选。"""
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0


def _as_float(v: Any, default: float = 0.0) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def _modalities(m: Any) -> Dict[str, bool]:
    """modalities → {vision, video, audio}。

    basalt /props 给出 dict（{"vision": true, ...}），/v1/models 的
    architecture.input_modalities 给出 list（["text", "image", ...]）；两种形状都容忍。
    """
    if isinstance(m, dict):
        return {"vision": bool(m.get("vision")),
                "video": bool(m.get("video")),
                "audio": bool(m.get("audio"))}
    if isinstance(m, list):
        return {"vision": "image" in m, "video": "video" in m, "audio": "audio" in m}
    return {"vision": False, "video": False, "audio": False}


class _SlotState:
    """单 slot 的差分/任务状态（合成 id_task 方案，design D3）。"""

    __slots__ = ("task_id", "prev_processing", "prev_generated",
                 "prev_ts", "task_start_ts", "gen_speed",
                 "last_change_pd", "last_change_t", "prompt_speed")

    def __init__(self):
        self.task_id: Optional[int] = None
        self.prev_processing = False
        self.prev_generated = 0
        self.prev_ts: Optional[float] = None
        self.task_start_ts: Optional[float] = None
        self.gen_speed = 0.0
        self.last_change_pd = 0
        self.last_change_t: Optional[float] = None
        self.prompt_speed = 0.0


class BasaltPoller:
    """每主机一个 basalt HTTP 采集器。state 供 HostMonitor.snapshot 读取。

    发射的状态契约与 LlamaPoller 相同：
    {online, model, slots, ctx:{used,total}, gen_speed_tps, prompt_speed_tps}。
    """

    def __init__(self, cfg: HostConfig, events: EventDetector,
                 stats=None, ring: Optional[RingBuffer] = None):
        self.cfg = cfg
        self.events = events
        self.stats = stats  # Optional[HostStats]: совокупная статистика (дельты /slots)
        self.ring = ring    # Optional[RingBuffer]: серии ctx_used / mtp_acceptance (D4)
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
        }
        self._slot_states: Dict[int, _SlotState] = {}
        self._task_seq = 0  # синтезированный id_task: глобальный счётчик (уникален между слотами)
        self._fail_count = 0
        self._client: Optional[httpx.AsyncClient] = None
        self._stopped = False

    # ------------------------------------------------------------------
    async def start(self) -> None:
        host = self.cfg.llama.host
        port = self.cfg.llama.port
        log.info("[%s] BasaltPoller 启动 %s:%s%s（%.1fs / 慢 %.1fs）",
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
                    # 否则该主机的 basalt 采集将永久停止且无重启机制（同 LlamaPoller）
                    log.exception("[%s] basalt 采集周期异常", self.cfg.id)
                await asyncio.sleep(self.cfg.llama.interval)
        finally:
            await self._client.aclose()

    def stop(self) -> None:
        self._stopped = True

    # ------------------------------------------------------------------
    async def _poll_fast(self, now: float) -> None:
        try:
            resp = await self._client.get(self._prefix + "/slots")
            resp.raise_for_status()
            data = resp.json()
        except Exception as e:
            self._on_fail(now, e)
            return

        # Толерантность к форме (как у llama poller):裸数组 / {"slots": [...]} / {"default": {...}}
        if isinstance(data, list):
            slots = data
        elif isinstance(data, dict):
            slots = data.get("slots")
            if slots is None and "default" in data:
                slots = [data["default"]]
        else:
            slots = None
        if not isinstance(slots, list):
            # Malformed тело → упавший цикл: не крашимся, не считаем успехом,
            # и НЕ сбрасываем счётчик (иначе он не накопится до FAIL_OFFLINE).
            self._on_fail(now, ValueError(
                "malformed /slots body: %s" % type(data).__name__))
            return

        self._fail_count = 0
        if not self.state["online"]:
            self.state["online"] = True
            self.events.set_llama_online(now, True, (self.state["model"] or {}).get("name", ""))
        self._process_slots(slots, now)

    def _on_fail(self, now: float, err: Exception) -> None:
        self._fail_count += 1
        if self._fail_count == 1 or self._fail_count % 30 == 0:
            log.warning("[%s] basalt 请求失败(%d): %s", self.cfg.id, self._fail_count, err)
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
        best_acc = None
        for slot in slots:
            if not isinstance(slot, dict):
                continue
            sid = slot.get("id", 0)
            st = self._slot_states.get(sid)
            if st is None:
                st = _SlotState()
                self._slot_states[sid] = st
            self._diff_slot(st, slot, now)

            n_ctx = _as_int(slot.get("n_ctx"))
            ctx_used = _as_int(slot.get("ctx_used"))
            generated = _as_int(slot.get("generated"))
            prompt_tokens = _as_int(slot.get("prompt_tokens"))
            processing = bool(slot.get("is_processing"))

            # prompt_speed ← chunk-дифф prefill_done с HOLD между чанками
            # (design D24; вычислен в _diff_slot выше)
            prompt_speed = st.prompt_speed

            item = dict(slot)  # нативные поля проходят дословно (как llama_api)
            item["n_decoded"] = generated
            item["n_prompt_tokens"] = prompt_tokens
            # processed = prompt - reused; нет reused → кэш неизвестен (None),
            # processed = prompt (design D-4 / delta несёт n_prompt_tokens_cache)
            reused = slot.get("reused")
            if reused is not None:
                cached = min(prompt_tokens, max(0, _as_int(reused)))
                item["n_prompt_tokens_cache"] = cached
                item["n_prompt_tokens_processed"] = max(0, prompt_tokens - cached)
            else:
                item["n_prompt_tokens_cache"] = None
                item["n_prompt_tokens_processed"] = prompt_tokens
            item["id_task"] = st.task_id if processing else -1
            item["gen_speed_tps"] = round(st.gen_speed, 2)
            item["prompt_speed_tps"] = round(prompt_speed, 2)
            item["ctx_used"] = ctx_used
            item["ctx_pct"] = round(ctx_used / n_ctx * 100.0, 2) if n_ctx else None
            item["speculative"] = (bool(_as_int(slot.get("drafts_offered")))
                                   or slot.get("draft_len") is not None)
            out.append(item)

            if agg_used is None or ctx_used > agg_used:
                agg_used = ctx_used
            if n_ctx > agg_total:
                agg_total = n_ctx
            if processing:
                total_gen = max(total_gen, st.gen_speed)
                total_prompt = max(total_prompt, prompt_speed)
                offered = _as_int(slot.get("drafts_offered"))
                if offered > 0:
                    acc = _as_int(slot.get("drafts_accepted")) / offered
                    if best_acc is None or acc > best_acc:
                        best_acc = acc

        self.state["slots"] = out
        self.state["gen_speed_tps"] = round(total_gen, 2)
        self.state["prompt_speed_tps"] = round(total_prompt, 2)
        self.state["ctx"] = {"used": agg_used, "total": agg_total}

        if self.ring is not None:
            if agg_used is not None:
                self.ring.push("ctx_used", now, agg_used)
            if best_acc is not None:
                self.ring.push("mtp_acceptance", now, round(best_acc, 4))

        if self.stats is not None:
            try:
                self.stats.observe(out, now)
            except Exception:
                log.exception("[%s] stats.observe 失败", self.cfg.id)

    def _diff_slot(self, st: _SlotState, slot: dict, now: float) -> None:
        """Обновление скорости и событий задачи одного слота (синтезированный id_task)."""
        processing = bool(slot.get("is_processing"))
        generated = _as_int(slot.get("generated"))
        raw_pd = slot.get("prefill_done")
        pd = None if raw_pd is None else _as_int(raw_pd)
        dt = (now - st.prev_ts) if st.prev_ts is not None else 0.0

        if processing:
            if not st.prev_processing:
                # idle→processing: синтез task id, событие старта, сброс базы диффа
                self._task_seq += 1
                st.task_id = self._task_seq
                st.task_start_ts = now
                st.prev_generated = generated
                st.prompt_speed = 0.0
                # база prefill: pd уже int → текущее значение; null (warmup) → 0
                st.last_change_pd = pd if pd is not None else 0
                st.last_change_t = now
                self.events.set_task_running(now, True, st.task_id,
                                             slot.get("prompt_tokens"))
            elif slot.get("state") != "prefill":
                # фаза prefill завершена (decode и прочие состояния) → скорость 0
                st.prompt_speed = 0.0
            elif pd is None:
                # warmup (pd=null): счётчик ещё не идёт — HOLD текущей скорости
                pass
            elif pd < st.last_change_pd:
                # сброс счётчика (граница задачи): ре-база, скорость 0
                st.last_change_pd = pd
                st.last_change_t = now
                st.prompt_speed = 0.0
            elif pd > st.last_change_pd:
                # рост чанка: dt накапливается между изменениями счётчика (design D24)
                chunk_dt = (now - st.last_change_t) if st.last_change_t is not None else 0.0
                if chunk_dt > 0:
                    st.prompt_speed = max(0.0, (pd - st.last_change_pd) / chunk_dt)
                st.last_change_pd = pd
                st.last_change_t = now
            # pd == last_change_pd: статичный счётчик между чанками → HOLD
            # gen speed: server tok_s приоритет, фолбэк — дифф generated (как llama poller)
            tok_s = slot.get("tok_s")
            if tok_s is not None:
                st.gen_speed = max(0.0, _as_float(tok_s))
            elif dt > 0:
                st.gen_speed = max(0.0, (generated - st.prev_generated) / dt)
            st.prev_generated = generated
        else:
            if st.task_id is not None:
                # processing→idle: событие завершения задачи
                duration = (now - st.task_start_ts) if st.task_start_ts else None
                avg = (st.prev_generated / duration) if (duration and duration > 0) else None
                self.events.task_end_with_stats(
                    now, st.task_id, st.prev_generated, duration, avg)
                st.task_id = None
                st.task_start_ts = None
            st.gen_speed = 0.0
            st.prompt_speed = 0.0
        st.prev_processing = processing
        st.prev_ts = now

    # ------------------------------------------------------------------
    async def _poll_slow(self, now: float) -> None:
        model = dict(self.state["model"] or {})
        try:
            resp = await self._client.get(self._prefix + "/props")
            resp.raise_for_status()
            model.update(self._parse_props(resp.json()))
        except Exception as e:
            log.debug("[%s] /props 失败: %s", self.cfg.id, e)
        try:
            resp = await self._client.get(self._prefix + "/v1/models")
            resp.raise_for_status()
            data = (resp.json() or {}).get("data") or []
            if data:
                model.update(self._parse_v1_model(data[0]))
        except Exception as e:
            log.debug("[%s] /v1/models 失败: %s", self.cfg.id, e)

        if model:
            self.state["model"] = model
            path = model.get("path")
            if path:
                self.events.set_model(now, path)

    @staticmethod
    def _parse_props(props: Any) -> Dict[str, Any]:
        model: Dict[str, Any] = {}
        if not isinstance(props, dict):
            return model
        path = props.get("model_path") or ""
        model["path"] = path
        model["name"] = props.get("model_alias") or (path.rsplit("/", 1)[-1] if path else "")
        if props.get("total_slots") is not None:
            model["total_slots"] = props["total_slots"]
        if props.get("build_info") is not None:
            model["build_info"] = props["build_info"]
        model["modalities"] = _modalities(props.get("modalities"))
        model["capabilities"] = (props.get("basalt") or {}).get("capabilities") or []
        return model

    @staticmethod
    def _parse_v1_model(m: Any) -> Dict[str, Any]:
        model: Dict[str, Any] = {}
        if not isinstance(m, dict):
            return model
        meta = m.get("meta") or {}
        n_ctx = meta.get("n_ctx")
        if n_ctx is None:
            n_ctx = m.get("context_length")
        if n_ctx is not None:
            model["n_ctx"] = n_ctx
        if m.get("owned_by"):
            model["owned_by"] = m["owned_by"]
        input_mod = (m.get("architecture") or {}).get("input_modalities")
        if input_mod:
            model["modalities"] = _modalities(input_mod)
        return model