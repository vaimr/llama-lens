"""HostMonitor / MonitorRegistry。

- HostMonitor：每台主机一个独立监控单元（采集 + 缓冲 + 事件 + 快照），一台故障不影响其他主机。
- 1s tick：速度来源优先级（日志 tg_3s > /slots 差分）→ 写 llama 环形缓冲 → 生成快照（含 alerts）。
- MonitorRegistry：管理所有 HostMonitor，提供门户摘要。
- 兼容 Python 3.9。
"""
import asyncio
import logging
import os
import time
from typing import Any, Dict, List, Optional

import httpx

from .alerts import evaluate_alerts
from .config import AppConfig, GlobalConfig, HostConfig, INVERTED_METRICS
from .events import EventDetector
from .diff import DiffEngine
from .llama_flags import parse_cmdline
from .store import RingBuffer, downsample
from .stats import HostStats, StatsStore, aggregate
from .pollers._url import base_url
from .pollers.basalt_api import BasaltPoller
from .pollers.llama_api import LlamaPoller
from .pollers.log_poller import LogPoller
from .pollers.ssh_conn import SshConnection
from .pollers.ssh_host import SshPoller

log = logging.getLogger("llamalens.monitor")

HOST_SERIES = ("cpu", "mem_used", "mem_buff_cache", "swap_used",
               "net_rx", "net_tx", "proc_cpu", "load_1", "load_5", "load_15")
GPU_PREFIXES = ("gpu_util_", "gpu_mem_", "gpu_temp_", "gpu_power_")

# Additive-поле payload'ов: метрики с инвертной логикой порогов
# (значение НИЖЕ порога = alert), например mtp
INVERTED_METRICS_LIST = sorted(INVERTED_METRICS)


async def detect_backend_type(cfg: HostConfig) -> Optional[str]:
    """Двухстадийный зонд определения типа бекенда (design D3).

    Стадия 1: GET {prefix}/health — 2xx JSON с "service": "basalt" → basalt;
    ошибка соединения / non-2xx / не-JSON → None (не кэшируется).
    Стадия 2 (health OK без basalt-маркера): GET {prefix}/v1/models —
    успешный 2xx JSON с data[0].owned_by == "gufo" → gufo; успешный зонд с
    иным/отсутствующим маркером (или пустым data) → llamacpp; сбой зонда
    (любое исключение, включая не-JSON) → None: НЕ definitive — вызывающий
    держит временный LlamaPoller и повторяет обе стадии каждый slow_interval.
    Health-OK сам по себе ≠ llamacpp: у gufo /health идентичен llama.cpp
    ("status":"ok"), definitive-маркер gufo — только /v1/models.
    Правило офлайна поллера (FAIL_OFFLINE последовательных сбоев) при этом
    применяется как обычно — зонд на него не влияет.
    """
    raw_path = cfg.llama.path
    prefix = "/" + raw_path if raw_path else ""
    base = base_url(cfg.llama.host, cfg.llama.port)
    client = httpx.AsyncClient(base_url=base, timeout=cfg.llama.timeout)
    try:
        # Стадия 1: /health (basalt-маркер)
        try:
            resp = await client.get(prefix + "/health")
            resp.raise_for_status()
            data = resp.json()
        except Exception as e:
            log.warning("[%s] зонд /health не удался (%s) → тип не определён",
                        cfg.id, e)
            return None
        if isinstance(data, dict) and data.get("service") == "basalt":
            return "basalt"
        # Стадия 2: /v1/models (маркер gufo; health-OK сам по себе ≠ llamacpp)
        try:
            resp = await client.get(prefix + "/v1/models")
            resp.raise_for_status()
            v1 = resp.json()
        except Exception as e:
            log.warning("[%s] зонд /v1/models не удался (%s) → тип не определён",
                        cfg.id, e)
            return None
    finally:
        await client.aclose()
    if isinstance(v1, dict):
        data_list = v1.get("data")
        if isinstance(data_list, list) and data_list:
            first = data_list[0]
            if isinstance(first, dict) and first.get("owned_by") == "gufo":
                return "gufo"
    return "llamacpp"


class HostMonitor:
    def __init__(self, cfg: HostConfig, global_cfg: GlobalConfig):
        self.cfg = cfg
        self.global_cfg = global_cfg
        self.events = EventDetector()
        self.diff = DiffEngine()
        self.ring_llama = RingBuffer(global_cfg.llama_points)
        self.ring_host = RingBuffer(global_cfg.host_points)
        self.ssh = SshConnection(cfg.ssh, self.events, cfg.id)
        self.stats = HostStats(cfg.id)
        # Тип бекенда (design D1): явная конфигурация резолвится сразу;
        # "auto" — зонд /health + /v1/models в start(): definitive-ответ
        # кэшируется, сбой НЕ кэшируется (временный LlamaPoller + фоновый
        # повторный зонд).
        self._backend_type: Optional[str] = None
        if cfg.llama.backend in ("llamacpp", "basalt", "gufo"):
            self._backend_type = cfg.llama.backend
        self.events.backend_type = self._backend_type
        self.llama = self._make_poller()
        self.ssh_poller = SshPoller(cfg, self.ssh, self.diff, self.ring_host, self.events)
        self.log_poller = LogPoller(cfg, self.ssh, self.events, self.ring_llama)
        self._tasks: List[asyncio.Task] = []
        # Отдельные хендлы: текущий поллер (после hot-swap — новый) и
        # фоновый повторный зонд при нерезолвнутом auto-типе
        self._llama_task: Optional[asyncio.Task] = None
        self._reprobe_task: Optional[asyncio.Task] = None
        self._snapshot: Optional[Dict[str, Any]] = None
        self._stopped = False
        self._last_cmdline: Optional[str] = None
        self._flags: Dict[str, Any] = {}
        # Бегущие максимумы скоростей с момента старта монитора (design D-2)
        self._session_best_gen: float = 0.0
        self._session_best_prompt: float = 0.0

    def _make_poller(self):
        """Поллер API по резолвнутому типу бекенда (design D2).

        BasaltPoller получает ring_llama: он сам пушит ctx_used + mtp_acceptance
        (design D4); tick-loop для basalt пропускает свой ctx-пуш, чтобы не дублировать.
        LlamaPoller (llamacpp или gufo-диалект) тоже получает ring: gufo-диалект
        пушит mtp_acceptance из дельт /metrics-счётчиков (add-gufo-support D4);
        llamacpp-диалект ring не использует.
        """
        if self._backend_type == "basalt":
            return BasaltPoller(self.cfg, self.events, self.stats, self.ring_llama)
        dialect = "gufo" if self._backend_type == "gufo" else "llamacpp"
        return LlamaPoller(self.cfg, self.events, self.stats,
                           dialect=dialect, ring=self.ring_llama)

    async def _resolve_backend(self) -> None:
        """Резолв типа бекенда + выбор поллера (design D1).

        Явная конфигурация (llamacpp/basalt/gufo) — без зонда. auto — зонд
        GET /health + /v1/models (design D3): definitive-ответ (2xx JSON)
        кэшируется на время жизни поллера; сбой зонда НЕ кэшируется —
        временный LlamaPoller продолжает работать, фоновый цикл повторяет
        зонд до definitive-ответа.
        """
        if self._backend_type is not None:
            return  # кэш: явная конфигурация или предыдущая детекция
        result = await detect_backend_type(self.cfg)
        if result is None:
            # сбой зонда: тип не определён → временный поллер + повтор
            if self._reprobe_task is None:
                self._reprobe_task = asyncio.create_task(self._reprobe_loop())
            return
        self._apply_backend(result)
        self.llama = self._make_poller()

    def _apply_backend(self, backend_type: str) -> None:
        """Кэширует definitive-результат: тип + события + лог (design D1)."""
        self._backend_type = backend_type
        self.events.backend_type = backend_type
        log.info("[%s] тип бекенда: %s", self.cfg.id, backend_type)

    async def _reprobe_loop(self) -> None:
        """Повторный зонд /health + /v1/models до definitive-ответа (сбой
        не кэшируется).

        Период — cfg.llama.slow_interval. Definitive-ответ: кэш + события +
        лог; basalt → hot-swap временного LlamaPoller на BasaltPoller;
        gufo → НЕ swap: рабочий временный LlamaPoller переключается через
        set_dialect("gufo"), slot-diff state сохраняется (design D1).
        Повторный сбой: warning первый раз, далее не чаще чем каждый 10-й
        (анти-спам).
        """
        attempt = 0
        while not self._stopped:
            await asyncio.sleep(self.cfg.llama.slow_interval)
            if self._stopped:
                break
            attempt += 1
            result = await detect_backend_type(self.cfg)
            if self._stopped:
                break
            if result is None:
                if attempt == 1 or attempt % 10 == 0:
                    log.warning("[%s] повторный зонд /health+/v1/models без ответа (попытка %d)",
                                self.cfg.id, attempt)
                continue
            self._apply_backend(result)
            if result == "basalt":
                await self._swap_to_basalt()
            elif result == "gufo":
                # Поллер НЕ меняется: gufo — диалект внутри LlamaPoller
                # (design D1), slot-diff state (скорости, задачи) переживает
                # переключение.
                self.llama.set_dialect("gufo")
            return

    async def _swap_to_basalt(self) -> None:
        """Hot-swap временного LlamaPoller на BasaltPoller (definitive basalt).

        Временный поллер останавливается, его таск гасится и дожидается
        (return_exceptions=True — без утечек), таск нового поллера стартует
        сразу. Если поллер ещё не запущен таском (start() не вызывался),
        новый таск не создаётся — его стартует start().
        """
        old_task = self._llama_task
        self.llama.stop()
        self.llama = self._make_poller()
        if old_task is not None:
            self._llama_task = asyncio.create_task(self.llama.start())
            await asyncio.gather(old_task, return_exceptions=True)

    # ------------------------------------------------------------------
    async def start(self) -> None:
        log.info("[%s] HostMonitor 启动", self.cfg.id)
        await self._resolve_backend()
        # поллер-таск отдельно от _tasks: после hot-swap он заменяется,
        # а _tasks хранит старый (погашенный) — stop() гасит текущий по хендлу
        self._llama_task = asyncio.create_task(self.llama.start())
        self._tasks = [
            asyncio.create_task(self.ssh_poller.start()),
            asyncio.create_task(self.log_poller.start()),
            asyncio.create_task(self._tick_loop()),
        ]

    async def stop(self) -> None:
        self._stopped = True
        if self._reprobe_task is not None:
            # сначала гасим повторный зонд и ждём: он мог создать новый
            # поллер-таск — только после этого гасим текущий поллер
            self._reprobe_task.cancel()
            await asyncio.gather(self._reprobe_task, return_exceptions=True)
        self.llama.stop()
        self.ssh_poller.stop()
        self.log_poller.stop()
        for t in self._tasks:
            t.cancel()
        if self._llama_task is not None:
            self._llama_task.cancel()
        await self.ssh.close()
        pending = list(self._tasks)
        if self._llama_task is not None:
            pending.append(self._llama_task)
        await asyncio.gather(*pending, return_exceptions=True)
        self._tasks = []

    # ------------------------------------------------------------------
    async def _tick_loop(self) -> None:
        interval = self.global_cfg.push_interval
        while not self._stopped:
            await asyncio.sleep(interval)
            try:
                self._tick_once(time.time())
            except Exception:
                log.exception("[%s] tick 失败", self.cfg.id)

    def _tick_once(self, now: float) -> None:
        gen, prompt = self._speeds()
        # 离线时写 None（未知）而非 0，历史曲线出现断点而不是假零线
        online = bool(self.llama.state.get("online"))
        self.ring_llama.push("gen_speed", now, gen if online else None)
        self.ring_llama.push("prompt_speed", now, prompt if online else None)
        self._snapshot = self._build_snapshot(gen, prompt)
        # basalt online: ctx_used пушит сам poller (design D4), tick пропускает,
        # чтобы не дублировать точку за цикл; offline — пишем None (разрыв);
        # llamacpp пушит как прежде (API 实时值优先、日志兜底)
        if self._backend_type == "basalt" and online:
            return
        ctx_used = (self._snapshot["llama"]["log"].get("context") or {}).get("used")
        self.ring_llama.push("ctx_used", now, ctx_used if online else None)

    def _speeds(self):
        """速度来源优先级：日志 tg_3s / prompt 行 > /slots 差分。"""
        llama = self.llama.state
        gen = llama.get("gen_speed_tps") or 0.0
        prompt = llama.get("prompt_speed_tps") or 0.0
        logst = self.log_poller.state
        st = logst.get("state") or {}
        if logst.get("available"):
            if st.get("phase") == "decoding" and st.get("tg_3s_tps") is not None:
                gen = st["tg_3s_tps"]
            if st.get("phase") == "prompt_processing" and st.get("prompt_speed_tps") is not None:
                prompt = st["prompt_speed_tps"]
        return gen, prompt

    # ------------------------------------------------------------------
    def snapshot(self) -> Dict[str, Any]:
        if self._snapshot is None:
            gen, prompt = self._speeds()
            self._snapshot = self._build_snapshot(gen, prompt)
        return self._snapshot

    def resolved_thresholds(self) -> Dict[str, Dict[str, float]]:
        """Резолвнутые пороги этого хоста: копия cfg.thresholds
        (глобальный дефолт → глобальный оверрайд → per-host оверрайд,
        см. config.merge_thresholds), нормализованная к float.

        Additive-поле snapshot/portal_summary/GET /api/thresholds.
        """
        out: Dict[str, Dict[str, float]] = {}
        for metric, t in (self.cfg.thresholds or {}).items():
            if not isinstance(t, dict):
                continue
            entry: Dict[str, float] = {}
            for key in ("warn", "danger"):
                v = t.get(key)
                if v is not None:
                    entry[key] = float(v)
            if entry:
                out[metric] = entry
        return out

    def _build_snapshot(self, gen: float, prompt: float) -> Dict[str, Any]:
        now = time.time()
        llama = self.llama.state
        logst = self.log_poller.state
        hm = self.ssh_poller.metrics
        st = logst.get("state") or {}

        source = "log" if (logst.get("available") and (
            (st.get("phase") == "decoding" and st.get("tg_3s_tps") is not None) or
            (st.get("phase") == "prompt_processing" and st.get("prompt_speed_tps") is not None)
        )) else "api"

        # Session-best: максимумы скоростей с момента старта монитора,
        # только по онлайн-замерам (офлайн-значения не обновляют).
        online = bool(llama.get("online"))
        if online:
            if gen is not None and gen > self._session_best_gen:
                self._session_best_gen = float(gen)
            if prompt is not None and prompt > self._session_best_prompt:
                self._session_best_prompt = float(prompt)

        # 模型合并：/props + /v1/models + 命令行(mmproj) + ls -l(体积)
        model = dict(llama.get("model") or {})

        # flags из cmdline (нужен для process.flags)
        cmdline = (hm.get("process") or {}).get("cmdline", "") if isinstance(hm.get("process"), dict) else ""
        if cmdline != self._last_cmdline:
            self._last_cmdline = cmdline
            self._flags = parse_cmdline(cmdline)
        flags = self._flags

        # 从 _model_paths 和 _mmproj_paths 获取 per-pid 信息
        # _model_paths: {pid: model_path}
        # _mmproj_paths: {pid: mmproj_path}
        model_paths = hm.get("_model_paths") or {}  # pid -> model path
        mmproj_paths = hm.get("_mmproj_paths") or {}  # pid -> mmproj path
        model_path = model.get("path", "")

        # 通过 model.path 匹配 PID，然后取该 PID 的 mmproj
        if model_path:
            matched_pid = None
            model_path_lower = model_path.lower().rstrip("/")
            for pid, mp in model_paths.items():
                # 规范化比较：小写 + 去掉尾随斜杠
                if str(mp).lower().rstrip("/") == model_path_lower:
                    matched_pid = pid
                    break
            # Fallback: case-insensitive BASENAME comparison
            if not matched_pid:
                model_bname = os.path.basename(model_path_lower)
                for pid, mp in model_paths.items():
                    if os.path.basename(str(mp).lower().rstrip("/")) == model_bname:
                        matched_pid = pid
                        break
            if matched_pid and matched_pid in mmproj_paths:
                model["mmproj_path"] = mmproj_paths[matched_pid]
                log.debug("[%s] matched pid=%s mmproj=%s", self.cfg.id, matched_pid, mmproj_paths[matched_pid])
            elif matched_pid:
                # Отсутствие mmproj у процесса — норма для текстовых моделей
                log.debug("[%s] matched pid=%s but no mmproj", self.cfg.id, matched_pid)
            else:
                # Не спамить каждый snapshot: предупреждаем один раз на конкретный непроmatchенный путь
                if getattr(self, "_last_nomatch", None) != model_path:
                    self._last_nomatch = model_path
                    log.warning("[%s] model_path=%s not matched in model_paths=%s", self.cfg.id, model_path, list(model_paths.values()))

        sizes = hm.get("_model_sizes") or {}
        if model.get("path") and model.get("path") in sizes:
            model["file_size"] = sizes[model["path"]]

        host_metrics = {k: v for k, v in hm.items() if k != "_model_sizes"}
        if isinstance(host_metrics.get("process"), dict):
            host_metrics["process"] = dict(host_metrics["process"])
            host_metrics["process"]["flags"] = flags

        # Обогащаем process list model_path для каждого процесса (по pid)
        model_paths = hm.get("_model_paths") or {}
        mmproj_paths = hm.get("_mmproj_paths") or {}
        process_raw = hm.get("process")
        if isinstance(process_raw, dict):
            process_list = process_raw.get("list", [])
        elif isinstance(process_raw, list):
            process_list = process_raw
        else:
            process_list = []

        if process_list and model_paths:
            # Нормализуем ключи model_paths в str для надёжного сравнения
            model_paths_str = {str(k): v for k, v in model_paths.items()}
            mmproj_paths_str = {str(k): v for k, v in mmproj_paths.items()}
            enriched = 0
            for p in process_list:
                pid = p.get("pid")
                if pid:
                    spid = str(pid)
                    if spid in model_paths_str:
                        p["model_path"] = model_paths_str[spid]
                        enriched += 1
                    if spid in mmproj_paths_str:
                        p["mmproj_path"] = mmproj_paths_str[spid]
            log.debug("[%s] process enrichment: %d/%d processes enriched, model_paths keys=%s",
                      self.cfg.id, enriched, len(process_list), list(model_paths.keys()))

        # 上下文：API 实时值（slot）优先，日志（任务结束行）兜底。
        # 注意 logst 是 LogPoller 的活引用，合并结果必须放副本，不能改原 state。
        log_snap = dict(logst)
        ctx = dict(logst.get("context") or {})
        api_ctx = llama.get("ctx") or {}
        if api_ctx.get("total"):
            ctx["total"] = api_ctx["total"]
        if api_ctx.get("used") is not None:
            ctx["used"] = api_ctx["used"]
        if ctx.get("used") is not None and ctx.get("total"):
            ctx["pct"] = round(ctx["used"] / ctx["total"] * 100.0, 1)
            ctx["remaining"] = max(0, ctx["total"] - ctx["used"])
        log_snap["context"] = ctx

        # basalt/gufo: журнал llama-server отсутствует (у gufo на текущем
        # уровне детализации не распознаётся ни одна строка) → синтез
        # log-совместимого словаря из /slots (design D5/D13 basalt, D10 gufo),
        # карточка задачи рендерит API-данные. У gufo распознанные строки
        # журнала приоритетны (spec: log-priority) — синтез применяется, пока
        # у log-потока нет live-состояния.
        if self._backend_type == "basalt":
            log_snap = self._synthesize_api_log(log_snap, llama, "basalt")
        elif self._backend_type == "gufo":
            log_state = logst.get("state") or {}
            log_live = bool(logst.get("available")) and log_state.get("phase") in (
                "decoding", "prompt_processing")
            if not log_live:
                log_snap = self._synthesize_api_log(log_snap, llama, "gufo")

        snap = {
            "ts": now,
            "host": {"id": self.cfg.id, "name": self.cfg.name},
            "llama": {
                "online": bool(llama.get("online")),
                "model": model,
                "gen_speed_tps": round(gen, 2),
                "prompt_speed_tps": round(prompt, 2),
                "session_best_gen_tps": round(self._session_best_gen, 2),
                "session_best_prompt_tps": round(self._session_best_prompt, 2),
                "speed_source": source,
                "log": log_snap,
                "slots": llama.get("slots", []),
                "port": self.cfg.llama.port,
                # до резолва детекции рапортим временный "llamacpp" (payload не None)
                "backend_type": self._backend_type or "llamacpp",
                "status": llama.get("status") or {},
                "telemetry": llama.get("telemetry") or {},
            },
            "host_metrics": host_metrics,
            "events": self.events.list(50),
            "stats": self.stats.snapshot(),
            "push_interval": self.global_cfg.push_interval,
            # Additive (task 10.2): резолвнутые пороги хоста + инвертные метрики
            "thresholds": self.resolved_thresholds(),
            "inverted_metrics": INVERTED_METRICS_LIST,
        }
        snap["alerts"] = evaluate_alerts(self.cfg.thresholds, snap["llama"],
                                         host_metrics, log_snap)
        # 阈值穿越事件（级别变化：升级/恢复）
        self.events.check_alerts(snap["alerts"])
        return snap

    def _synthesize_api_log(self, log_snap: Dict[str, Any],
                            llama: Dict[str, Any],
                            dialect: str) -> Dict[str, Any]:
        """Синтез log-совместимого словаря из API-данных слотов.

        basalt (design D5/D13): у basalt нет журнала llama-server → LogPoller
        недоступен, а карточка задачи на фронтенде гейтится по log.available.
        Синтез: available=True + state (фаза/задача/скорости/прогресс из
        активного слота) + mtp (доля 0–1 из ring, D13). context уже слит из
        API выше. log_poller.state не мутируется (поверхностная копия —
        заменяем только ссылки).

        gufo (design D10): те же формы, но состояние берётся из gufo-полей
        слота: фаза — n_prompt_tokens_processed vs n_prompt_tokens (prompt-only),
        task_id — серверный id_task, decoded — нормализованный счётчик поллера,
        tg_tps — дифференциальная скорость поллера; добавляется additive-маркер
        "synthesized": True (фронтендовый dataSourceKind). У basalt маркера нет.
        """
        slots = llama.get("slots") or []
        active = None
        for s in slots:
            if isinstance(s, dict) and s.get("is_processing"):
                active = s
                break

        state: Dict[str, Any] = {
            "phase": "idle", "task_id": None, "n_decoded": 0,
            "tg_tps": None, "tg_3s_tps": None, "prompt_progress": None,
            "prompt_speed_tps": None, "prompt_total_tokens": None,
            "prompt_elapsed_s": None, "is_child": None, "started_at": None,
        }
        if dialect == "gufo":
            state = self._gufo_log_state(state, active, llama)
        elif active is not None:
            raw_state = active.get("state")
            if raw_state == "decoding":
                phase = "decoding"
            elif raw_state == "prefill":
                phase = "prompt_processing"
            else:
                # неизвестный state → фолбэк: prefill_done vs prompt_tokens
                pd = active.get("prefill_done") or 0
                pt = active.get("prompt_tokens") or 0
                phase = "prompt_processing" if pd < pt else "decoding"
            state["phase"] = phase
            task_id = active.get("id_task")
            state["task_id"] = task_id if task_id not in (None, -1) else None
            state["n_decoded"] = active.get("n_decoded") or 0
            state["started_at"] = active.get("started")
            state["is_child"] = active.get("is_child")
            if phase == "decoding":
                tok_s = active.get("tok_s")
                state["tg_tps"] = tok_s
                state["tg_3s_tps"] = tok_s
            else:
                prompt_tokens = active.get("n_prompt_tokens") or 0
                prefill_done = active.get("prefill_done") or 0
                state["prompt_progress"] = (min(1.0, prefill_done / prompt_tokens)
                                            if prompt_tokens > 0 else None)
                state["prompt_speed_tps"] = active.get("prompt_speed_tps")
                state["prompt_total_tokens"] = prompt_tokens or None
                prompt_ms = active.get("prompt_ms")
                state["prompt_elapsed_s"] = (prompt_ms / 1000.0
                                             if prompt_ms else None)

        # MTP: доля 0–1 из ring (D13) — poller пушит best_acc за цикл
        # (у gufo — дельту /metrics-счётчиков, add-gufo-support D4)
        last = self.ring_llama.last("mtp_acceptance")
        mtp = {"acceptance": last[1] if last else None,
               "accepted": None, "generated": None, "mean_len": None}

        out = dict(log_snap)
        out["available"] = True
        out["state"] = state
        out["mtp"] = mtp
        if dialect == "gufo":
            # Additive-маркер: состояние синтезировано из API (gufo);
            # фронтендовый dataSourceKind рапортит источник "api".
            out["synthesized"] = True
        return out

    @staticmethod
    def _gufo_log_state(state: Dict[str, Any],
                        active: Optional[Dict[str, Any]],
                        llama: Dict[str, Any]) -> Dict[str, Any]:
        """gufo live-state из нормализованного слота (design D10).

        Нет активного слота → idle-нули (без устаревших значений задачи).
        фаза: prompt_processing, пока n_prompt_tokens_processed <
        n_prompt_tokens (prompt-only у gufo), иначе decoding.
        """
        if active is None:
            return state
        prompt = active.get("n_prompt_tokens") or 0
        processed = active.get("n_prompt_tokens_processed") or 0
        # n_decoded нормализован поллером (_slot_decoded, фолбэк
        # next_token[0].n_decoded) — item["n_decoded"] несёт его дословно
        state["n_decoded"] = active.get("n_decoded") or 0
        task_id = active.get("id_task")
        state["task_id"] = task_id if task_id not in (None, -1) else None
        if processed < prompt:
            state["phase"] = "prompt_processing"
            state["prompt_progress"] = (min(1.0, processed / prompt)
                                        if prompt > 0 else None)
            state["prompt_speed_tps"] = active.get("prompt_speed_tps")
            state["prompt_total_tokens"] = prompt or None
            prompt_ms = active.get("prompt_ms")
            state["prompt_elapsed_s"] = (prompt_ms / 1000.0
                                         if prompt_ms else None)
        else:
            state["phase"] = "decoding"
            # дифференциальная скорость генерации поллера (state) с фолбэком
            # на скорость слота
            gen = llama.get("gen_speed_tps")
            if gen is None:
                gen = active.get("gen_speed_tps")
            state["tg_tps"] = gen
            state["tg_3s_tps"] = gen
        return state

    # ------------------------------------------------------------------
    def history(self, window_s: int) -> Dict[str, Any]:
        now = time.time()
        series: Dict[str, Any] = {}

        def add(ring: RingBuffer, name: str) -> None:
            pts = downsample(ring.window(name, window_s, now), 600)
            if pts:
                series[name] = {"ts": [t for t, _ in pts], "values": [v for _, v in pts]}

        for name in ("gen_speed", "prompt_speed", "ctx_used", "mtp_acceptance"):
            add(self.ring_llama, name)
        for name in HOST_SERIES:
            add(self.ring_host, name)
        for name in self.ring_host.names():
            if name.startswith(GPU_PREFIXES):
                add(self.ring_host, name)
        return {"window": window_s, "series": series}

    def events_list(self, limit: int = 50) -> List[Dict[str, Any]]:
        return self.events.list(limit)

    # ------------------------------------------------------------------
    def portal_summary(self) -> Dict[str, Any]:
        snap = self.snapshot()
        ll = snap["llama"]
        hm = snap["host_metrics"]
        model = ll.get("model") or {}
        mem = hm.get("mem") or {}
        gpus = []
        for g in hm.get("gpus") or []:
            gpus.append({
                "index": g.get("index", 0),
                "util_pct": g.get("util_pct"),
                "mem_pct": round(g["mem_used_mb"] / g["mem_total_mb"] * 100.0, 1)
                if g.get("mem_total_mb") else None,
            })
        spark = downsample(self.ring_llama.window("gen_speed", 60, time.time()), 30)
        alerts = snap.get("alerts", [])
        return {
            "id": self.cfg.id,
            "name": self.cfg.name,
            "online": ll.get("online", False),
            "ssh_ok": hm.get("reachable", False),
            "model_name": model.get("name", ""),
            "n_params": model.get("n_params"),
            "gen_speed_tps": ll.get("gen_speed_tps", 0.0),
            "prompt_speed_tps": ll.get("prompt_speed_tps", 0.0),
            "speed_source": ll.get("speed_source", "api"),
            "backend_type": ll.get("backend_type"),
            "gpus": gpus,
            "cpu_pct": (hm.get("cpu") or {}).get("usage_pct"),
            "mem_pct": round(mem["used_mb"] / mem["total_mb"] * 100.0, 1) if mem.get("total_mb") else None,
            "speed_spark": [[t, v] for t, v in spark],
            "alerts": alerts,
            "alerts_count": len([a for a in alerts if a["level"] == "danger"]),
            "stats": self.stats.snapshot(),
            # Additive (task 10.2): те же резолвнутые пороги, что в snapshot
            "thresholds": snap["thresholds"],
            "inverted_metrics": snap["inverted_metrics"],
        }

    def reset_stats(self, now: Optional[float] = None) -> Dict[str, Any]:
        """Сброс совокупной статистики этого бэкенда (кнопка в UI)."""
        self.stats.reset(now)
        return self.stats.snapshot()


class MonitorRegistry:
    STATS_FILENAME = "stats.json"
    PERSIST_INTERVAL_S = 10.0

    def __init__(self, app_cfg: AppConfig):
        self.app_cfg = app_cfg
        self.monitors: Dict[str, HostMonitor] = {}
        for h in app_cfg.hosts:
            self.monitors[h.id] = HostMonitor(h, app_cfg.global_cfg)
        # Персист совокупной статистики: грузим пережитое, дальше дельты сверху.
        self.stats_store = StatsStore(os.path.join(app_cfg.data_dir, self.STATS_FILENAME))
        self._persist_task: Optional[asyncio.Task] = None
        self._loaded_persist()

    def _loaded_persist(self) -> None:
        persisted = self.stats_store.load()
        for hid, data in persisted.items():
            m = self.monitors.get(hid)
            if m is not None:
                try:
                    m.stats.load_dict(data)
                except Exception:
                    log.exception("[%s] не удалось восстановить stats", hid)

    async def start(self) -> None:
        for m in self.monitors.values():
            await m.start()
        if self.monitors and self.stats_store.enabled:
            self._persist_task = asyncio.create_task(self._persist_loop())

    async def stop(self) -> None:
        if self._persist_task is not None:
            self._persist_task.cancel()
            self._persist_task = None
        for m in self.monitors.values():
            await m.stop()
        self._save_stats_now()  # финальный флеш совокупной статистики

    # ------------------------------------------------------------------
    async def _persist_loop(self) -> None:
        while True:
            await asyncio.sleep(self.PERSIST_INTERVAL_S)
            try:
                self._save_stats()
            except Exception:
                log.exception("stats: периодическое сохранение упало")

    def _collect_stats(self) -> Dict[str, Any]:
        return {mid: m.stats.to_dict() for mid, m in self.monitors.items()}

    def _save_stats(self) -> bool:
        """Сохраняем только если есть изменения (дёшево, без write на пустоте)."""
        changed = any(m.stats.pop_dirty() for m in self.monitors.values())
        if not changed:
            return False
        return self.stats_store.save(self._collect_stats())

    def _save_stats_now(self) -> bool:
        if not self.stats_store.enabled:
            return False
        for m in self.monitors.values():
            m.stats.pop_dirty()
        return self.stats_store.save(self._collect_stats())

    # ------------------------------------------------------------------
    def reset_host(self, host_id: str) -> Optional[Dict[str, Any]]:
        m = self.monitors.get(host_id)
        if m is None:
            return None
        snap = m.reset_stats()
        self._save_stats_now()
        return snap

    def reset_all(self) -> Dict[str, Any]:
        for m in self.monitors.values():
            m.stats.reset()
        self._save_stats_now()
        return self.stats_snapshot()

    def stats_snapshot(self) -> Dict[str, Any]:
        hosts = {mid: m.stats.snapshot() for mid, m in self.monitors.items()}
        return {"hosts": hosts, "total": aggregate(list(hosts.values()))}

    # ------------------------------------------------------------------
    def get(self, host_id: str) -> Optional[HostMonitor]:
        return self.monitors.get(host_id)

    def list(self) -> List[Dict[str, Any]]:
        return [m.portal_summary() for m in self.monitors.values()]
