"""TDD для выбора поллера по типу бекенда (backend/monitor.py, design D1;
двухстадийный зонд + gufo — design D3 add-gufo-support).

Покрытие (задача 1.2 + адаптивный авто-детект):
- auto, стадия 1: зонд GET {prefix}/health → "service":"basalt" выбирает
  BasaltPoller; сбой зонда (ошибка соединения / non-2xx / не-JSON) НЕ
  кэшируется: временный LlamaPoller продолжает работать, фоновый цикл
  повторяет зонд каждые slow_interval секунд до definitive-ответа;
- auto, стадия 2 (health OK без basalt-маркера): GET {prefix}/v1/models —
  data[0].owned_by=="gufo" → gufo (диалект LlamaPoller, БЕЗ swap поллера);
  успешный не-gufo ответ → llamacpp; сбой /v1/models → inconclusive
  (НЕ llamacpp): временный поллер + повтор; health-OK сам по себе ≠ llamacpp;
- definitive-результат кэшируется на время жизни поллера (повторного зонда нет);
- явный backend (llamacpp/basalt/gufo) — выбор напрямую, без зонда и без повторов;
- секции basalt:/gufo: в hosts.yaml — детерминированный выбор без зонда;
- префикс URL (cfg.llama.path) учитывается в зонде;
- пока детекция не резолвнута, снапшот рапортит временный "llamacpp" (не None);
- stop() при нерезолвнутом типе гасит фоновый повторный зонд без утечек.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_monitor_backend.py -q
"""
import asyncio

import pytest

from backend.config import (GlobalConfig, HostConfig, LlamaCfg, LogCfg,
                            SshCfg, load_config)
from backend.monitor import HostMonitor
from backend.pollers.basalt_api import BasaltPoller
from backend.pollers.llama_api import LlamaPoller


# ---------------------------------------------------------------------------
# Хелперы
# ---------------------------------------------------------------------------
def _cfg(backend="auto", path=""):
    return HostConfig(
        id="t", name="t",
        llama=LlamaCfg(host="127.0.0.1", port=8080, path=path, backend=backend),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )


def _monitor(backend="auto", path=""):
    return HostMonitor(_cfg(backend=backend, path=path), GlobalConfig())


class _FakeResp:
    def __init__(self, payload, status=200):
        self._payload = payload
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP %d" % self.status_code)

    def json(self):
        return self._payload


def _fake_httpx(probe):
    """Замена httpx в модуле monitor: двухстадийный зонд /health + /v1/models
    (design D3 add-gufo-support).

    probe = {"calls": [(base_url, url)],
             "response": payload /health, "status": int /health,
             "exc": Exception /health,
             "models": payload /v1/models (дефолт: маркер llamacpp),
             "models_status": int, "models_exc": Exception}
    """
    default_models = {"data": [{"owned_by": "llamacpp"}]}

    class _Client:
        def __init__(self, base_url=None, timeout=None):
            self.base_url = base_url
            self.timeout = timeout

        async def get(self, url):
            probe["calls"].append((self.base_url, url))
            if "/v1/models" in url:
                if probe.get("models_exc"):
                    raise probe["models_exc"]
                return _FakeResp(probe.get("models", default_models),
                                 probe.get("models_status", 200))
            if probe.get("exc"):
                raise probe["exc"]
            return _FakeResp(probe.get("response"), probe.get("status", 200))

        async def aclose(self):
            pass

    class _Mod:
        AsyncClient = _Client

    return _Mod


class _FakeClient:
    """Замена httpx.AsyncClient для поллеров: маршрут URL → тело или исключение."""

    def __init__(self, routes):
        self.routes = dict(routes)

    async def get(self, url):
        r = self.routes.get(url)
        if isinstance(r, BaseException):
            raise r
        if r is None:
            raise RuntimeError("no fake route for %s" % url)
        return _FakeResp(r)

    async def aclose(self):
        pass


def _fake_poller_httpx(routes):
    """Замена httpx в модулях поллеров: URL → тело (поллер-таски не ходят в сеть).

    routes = {"/slots": payload | Exception, "/props": ..., "/v1/models": ...};
    отсутствующий маршрут → RuntimeError (поллер глотает его в цикле).
    """
    class _Client:
        def __init__(self, base_url=None, timeout=None):
            self.base_url = base_url
            self.timeout = timeout

        async def get(self, url):
            r = routes.get(url)
            if isinstance(r, BaseException):
                raise r
            if r is None:
                raise RuntimeError("no fake route for %s" % url)
            return _FakeResp(r)

        async def aclose(self):
            pass

    class _Mod:
        AsyncClient = _Client

    return _Mod


def _llama_slot(sid=0):
    """Минимальный слот в форме llama.cpp /slots (для успешного цикла LlamaPoller)."""
    return {"id": sid, "is_processing": False, "n_ctx": 1000,
            "n_prompt_tokens": 100, "n_decoded": 0}


def _bslot(sid=0):
    """Минимальный слот в форме basalt /slots (для успешного цикла BasaltPoller)."""
    return {"id": sid, "n_ctx": 1000, "is_processing": False, "state": "idle",
            "ctx_used": 0, "generated": 0, "prompt_tokens": 0}


def _gslot(sid=0):
    """Минимальный слот в форме gufo /slots (живой захват 0.45.0, idle)."""
    return {"id": sid, "n_ctx": 262144, "speculative": False,
            "is_processing": False, "id_task": -1, "task_id": -1, "state": 0,
            "n_prompt_tokens": 0, "n_prompt_tokens_cache": 0,
            "n_prompt_tokens_processed": 0, "prompt_ms": 0, "predicted_ms": 0,
            "draft_rounds": 0, "draft_proposed": 0, "draft_accepted": 0,
            "prompt": "", "model": "qwen3.8-flash-next",
            "next_token": [{"has_next_token": False, "has_new_line": False,
                            "n_remain": -1, "n_decoded": 0}]}


def _poller_routes(slot):
    """Полные маршруты поллера: /slots со слотом + пустые /props и /v1/models."""
    return {"/slots": [slot], "/props": {}, "/v1/models": {"data": []}}


def _event_types(monitor):
    return [e["type"] for e in monitor.events.list()]


# ---------------------------------------------------------------------------
# D1: auto — детекция /health + /v1/models (design D3 add-gufo-support)
# ---------------------------------------------------------------------------
def test_basalt_marker_selects_basalt_poller(monkeypatch):
    """/health c "service":"basalt" → BasaltPoller, тип записан;
    второй стадии /v1/models не было (basalt-маркер definitive)."""
    probe = {"calls": [], "response": {"status": "ok", "service": "basalt",
                                       "loaded": True}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "basalt"
    assert isinstance(m.llama, BasaltPoller)
    assert probe["calls"] == [("http://127.0.0.1:8080", "/health")]


def test_health_ok_models_other_owner_selects_llamacpp(monkeypatch):
    """/health без basalt-маркера + /v1/models с иным owned_by → llamacpp.
    (Рework по новым правилам: health-OK сам по себе ≠ llamacpp.)"""
    probe = {"calls": [], "response": {"status": "ok"},
             "models": {"data": [{"owned_by": "llamacpp"}]}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "llamacpp"
    assert isinstance(m.llama, LlamaPoller)
    assert m.llama.dialect == "llamacpp"


def test_health_ok_models_empty_data_selects_llamacpp(monkeypatch):
    """/v1/models успешен с пустым data → llamacpp (маркер отсутствует)."""
    probe = {"calls": [], "response": {"status": "ok"},
             "models": {"data": []}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "llamacpp"


def test_non_dict_health_body_proceeds_to_models_stage(monkeypatch):
    """/health вернул не dict (мусор) → basalt-маркера нет → стадия /v1/models;
    успешный не-gufo ответ → llamacpp (rework по новым правилам: ранее
    не-dict /health сам по себе означал llamacpp)."""
    probe = {"calls": [], "response": ["unexpected", "list"],
             "models": {"data": [{"owned_by": "llama.cpp"}]}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "llamacpp"
    assert isinstance(m.llama, LlamaPoller)
    assert [u for _, u in probe["calls"]] == ["/health", "/v1/models"]


def test_gufo_marker_selects_gufo_dialect(monkeypatch):
    """/health без basalt-маркера + /v1/models data[0].owned_by=="gufo" →
    gufo: LlamaPoller (НЕ смена поллера), диалект gufo, тип записан."""
    probe = {"calls": [], "response": {"status": "ok"},
             "models": {"data": [{"owned_by": "gufo",
                                  "context_length": 262144}]}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "gufo"
    assert isinstance(m.llama, LlamaPoller)
    assert not isinstance(m.llama, BasaltPoller)
    assert m.llama.dialect == "gufo"
    assert m.events.backend_type == "gufo"


def test_health_ok_models_fail_is_inconclusive_not_cached(monkeypatch):
    """/health OK без маркера, но /v1/models упал → НЕ definitive: тип не
    кэшируется как llamacpp, временный LlamaPoller + повторный зонд;
    повтор с owned_by=="gufo" → диалект переключается на ТОМ ЖЕ поллере."""
    probe = {"calls": [], "response": {"status": "ok"},
             "models_exc": RuntimeError("connection reset")}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    m.cfg.llama.slow_interval = 0.01
    interim = m.llama

    async def run():
        await m._resolve_backend()
        assert m._backend_type is None  # inconclusive ≠ llamacpp
        assert isinstance(m.llama, LlamaPoller)
        assert m.llama.dialect == "llamacpp"  # временный диалект
        assert m._reprobe_task is not None and not m._reprobe_task.done()
        # повтор: сервер ответил маркером gufo
        probe["models_exc"] = None
        probe["models"] = {"data": [{"owned_by": "gufo"}]}
        await asyncio.wait_for(m._reprobe_task, timeout=2.0)
        assert m._backend_type == "gufo"
        assert m.llama is interim  # поллер НЕ менялся — только диалект
        assert m.llama.dialect == "gufo"
        assert m.events.backend_type == "gufo"
        assert m._reprobe_task.done()

    asyncio.run(run())


def test_non_2xx_health_is_probe_failure_not_cached(monkeypatch):
    """/health non-2xx (503) → сбой зонда (None), НЕ кэшируется как llamacpp;
    временный LlamaPoller + фоновый повторный зонд."""
    probe = {"calls": [], "response": {"status": "ok"}, "status": 503}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    m.cfg.llama.slow_interval = 0.01

    async def run():
        await m._resolve_backend()
        assert m._backend_type is None  # 503 — не definitive, не кэшируем
        assert isinstance(m.llama, LlamaPoller)  # временный поллер
        assert m._reprobe_task is not None and not m._reprobe_task.done()
        m._reprobe_task.cancel()
        await asyncio.gather(m._reprobe_task, return_exceptions=True)

    asyncio.run(run())


def test_probe_failure_keeps_interim_llamacpp_and_reprobes(monkeypatch):
    """Сбой зонда → тип НЕ кэшируется: временный LlamaPoller + фоновый повтор.
    Правило офлайна (3 сбоя /slots) у временного поллера не сломано."""
    probe = {"calls": [], "exc": RuntimeError("connection refused")}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    m.cfg.llama.slow_interval = 0.01

    async def run():
        await m._resolve_backend()
        assert m._backend_type is None  # сбой зонда не кэшируется
        assert isinstance(m.llama, LlamaPoller)  # временный поллер
        assert m._reprobe_task is not None and not m._reprobe_task.done()
        # правило офлайна у временного поллера intact: сначала online, затем 3 сбоя
        m.llama._client = _FakeClient({"/slots": [_llama_slot()]})
        await m.llama._poll_fast(10.0)
        assert m.llama.state["online"] is True
        m.llama._client = _FakeClient({"/slots": RuntimeError("down")})
        await m.llama._poll_fast(11.0)
        await m.llama._poll_fast(12.0)
        assert m.llama.state["online"] is True  # 2 сбоя < FAIL_OFFLINE
        await m.llama._poll_fast(13.0)
        assert m.llama.state["online"] is False  # 3-й сбой → offline
        assert "llama_down" in _event_types(m)
        # cleanup: гасим фоновый повтор, чтобы не оставалось висящих тасков
        m._reprobe_task.cancel()
        await asyncio.gather(m._reprobe_task, return_exceptions=True)

    asyncio.run(run())


# ---------------------------------------------------------------------------
# D1: адаптивный авто-детект — повторный зонд при сбое
# ---------------------------------------------------------------------------
def test_reprobe_resolves_basalt_hot_swaps_poller(monkeypatch):
    """Повторный зонд → basalt: кэш + hot-swap на BasaltPoller; временный
    поллер остановлен, его таск погашен (без утечек), зонд всего 2 раза."""
    probe = {"calls": [], "exc": RuntimeError("connection refused")}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    # поллер-таски не ходят в сеть: фейковый httpx в модулях поллеров
    monkeypatch.setattr("backend.pollers.llama_api.httpx",
                        _fake_poller_httpx(_poller_routes(_llama_slot())))
    monkeypatch.setattr("backend.pollers.basalt_api.httpx",
                        _fake_poller_httpx(_poller_routes(_bslot())))
    m = _monitor(backend="auto")
    m.cfg.llama.interval = 0.01
    m.cfg.llama.slow_interval = 0.01
    interim = m.llama

    async def run():
        await m._resolve_backend()  # начальный зонд упал → повторный таск
        assert m._backend_type is None
        # как в start(): временный поллер запущен таском
        m._llama_task = asyncio.create_task(m.llama.start())
        # сервер поднялся: повтор возвращает basalt
        probe["exc"] = None
        probe["response"] = {"status": "ok", "service": "basalt"}
        await asyncio.wait_for(m._reprobe_task, timeout=2.0)
        assert m._backend_type == "basalt"
        assert isinstance(m.llama, BasaltPoller)
        assert interim._stopped is True  # временный поллер остановлен
        assert m.events.backend_type == "basalt"
        assert len(probe["calls"]) == 2  # начальный + один повтор
        # cleanup: гасим таск нового поллера, созданного swap'ом
        m.llama.stop()
        await asyncio.gather(m._llama_task, return_exceptions=True)

    asyncio.run(run())


def test_reprobe_resolves_llamacpp_keeps_interim_poller(monkeypatch):
    """Повторный зонд → llamacpp (health OK + не-gufo /v1/models): кэш,
    поллер не меняется, повторный зонд остановлен."""
    probe = {"calls": [], "exc": RuntimeError("refused")}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    m.cfg.llama.slow_interval = 0.01
    interim = m.llama

    async def run():
        await m._resolve_backend()
        assert m._backend_type is None
        probe["exc"] = None
        probe["response"] = {"status": "ok"}  # health OK; /v1/models — дефолт
        await asyncio.wait_for(m._reprobe_task, timeout=2.0)
        assert m._backend_type == "llamacpp"
        assert m.llama is interim  # поллер не менялся
        assert m.events.backend_type == "llamacpp"
        assert m._reprobe_task.done()
        # 3 запроса: начальный health (сбой) + повтор health + повтор /v1/models
        assert [u for _, u in probe["calls"]] == ["/health", "/health",
                                                  "/v1/models"]

    asyncio.run(run())


def test_reprobe_resolves_gufo_flips_dialect_keeps_poller(monkeypatch):
    """Повторный зонд → gufo: кэш + set_dialect на РАБОЧЕМ временном
    LlamaPoller (без hot-swap: slot-diff state сохраняется, design D1)."""
    probe = {"calls": [], "exc": RuntimeError("connection refused")}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    monkeypatch.setattr("backend.pollers.llama_api.httpx",
                        _fake_poller_httpx(_poller_routes(_gslot())))
    m = _monitor(backend="auto")
    m.cfg.llama.interval = 0.01
    m.cfg.llama.slow_interval = 0.01
    interim = m.llama

    async def run():
        await m._resolve_backend()  # начальный зонд упал → повторный таск
        assert m._backend_type is None
        # как в start(): временный поллер запущен таском
        m._llama_task = asyncio.create_task(m.llama.start())
        # сервер поднялся: повтор возвращает маркер gufo
        probe["exc"] = None
        probe["response"] = {"status": "ok"}
        probe["models"] = {"data": [{"owned_by": "gufo"}]}
        await asyncio.wait_for(m._reprobe_task, timeout=2.0)
        assert m._backend_type == "gufo"
        assert m.llama is interim  # БЕЗ swap — тот же объект поллера
        assert interim._stopped is False  # временный поллер не останавливался
        assert interim.dialect == "gufo"
        assert m.events.backend_type == "gufo"
        # cleanup: гасим таск поллера
        m.llama.stop()
        await asyncio.gather(m._llama_task, return_exceptions=True)

    asyncio.run(run())


def test_definitive_first_probe_creates_no_reprobe_task(monkeypatch):
    """Definitive-ответ первого зонда → кэш навсегда, повторный таск не
    создаётся; повторный вызов _resolve_backend не зондирует снова."""
    probe = {"calls": [], "response": {"status": "ok", "service": "basalt"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")

    async def run():
        await m._resolve_backend()
        assert m._backend_type == "basalt"
        assert m._reprobe_task is None  # повторного зонда нет
        await m._resolve_backend()  # кэш, без нового зонда
        assert len(probe["calls"]) == 1

    asyncio.run(run())


def test_stop_while_unresolved_stops_reprobe_cleanly(monkeypatch):
    """stop() при нерезолвнутом типе: повторный таск погашен, утечек нет."""
    probe = {"calls": [], "exc": RuntimeError("refused")}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    m.cfg.llama.slow_interval = 0.01

    async def run():
        await m._resolve_backend()
        reprobe = m._reprobe_task
        assert reprobe is not None and not reprobe.done()
        await m.stop()
        assert reprobe.done()  # погашен stop()
        # gather чист: таск завершён, наружу не утекло живых тасков
        await asyncio.gather(reprobe, return_exceptions=True)

    asyncio.run(run())


def test_snapshot_reports_interim_llamacpp_while_unresolved():
    """Пока детекция не резолвнута, снапшот рапортит временный "llamacpp",
    а не None (бейдж фронтенда не остаётся без типа)."""
    m = _monitor(backend="auto")
    snap = m.snapshot()
    assert snap["llama"]["backend_type"] == "llamacpp"
    assert m.portal_summary()["backend_type"] == "llamacpp"


# ---------------------------------------------------------------------------
# D1: кэширование definitive-результата
# ---------------------------------------------------------------------------
def test_detection_cached_across_cycles(monkeypatch):
    """Результат детекции кэшируется: повторный вызов не зондирует снова."""
    probe = {"calls": [], "response": {"status": "ok", "service": "basalt"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "basalt"
    # второй вызов (и даже с другим "ответом" сервера) — без нового зонда
    probe["response"] = {"status": "ok"}
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "basalt"  # кэш, не перепроверка
    assert len(probe["calls"]) == 1


def test_probe_uses_configured_path_prefix(monkeypatch):
    """Зонд учитывает cfg.llama.path: URL = {prefix}/health."""
    probe = {"calls": [], "response": {"status": "ok", "service": "basalt"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto", path="v1/llama")
    asyncio.run(m._resolve_backend())
    assert probe["calls"] == [("http://127.0.0.1:8080", "/v1/llama/health")]
    assert m._backend_type == "basalt"


# ---------------------------------------------------------------------------
# D1: явный backend — без зонда
# ---------------------------------------------------------------------------
def test_explicit_basalt_selects_poller_without_probe(monkeypatch):
    """backend: basalt → BasaltPoller сразу, зонд /health не выполняется,
    повторный зонд не создаётся."""
    probe = {"calls": [], "response": {"status": "ok"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="basalt")
    assert m._backend_type == "basalt"
    assert isinstance(m.llama, BasaltPoller)
    asyncio.run(m._resolve_backend())  # идемпотентно
    assert probe["calls"] == []  # зонда не было
    assert m._reprobe_task is None  # и повторного тоже


def test_explicit_llamacpp_selects_poller_without_probe(monkeypatch):
    """backend: llamacpp → LlamaPoller сразу, зонд не выполняется."""
    probe = {"calls": [], "response": {"status": "ok", "service": "basalt"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="llamacpp")
    assert m._backend_type == "llamacpp"
    assert isinstance(m.llama, LlamaPoller)
    asyncio.run(m._resolve_backend())
    assert probe["calls"] == []
    assert m._reprobe_task is None


def test_explicit_gufo_selects_poller_without_probe(monkeypatch):
    """backend: gufo → LlamaPoller с диалектом gufo сразу, зонд не
    выполняется, тип записан (spec: Gufo config section / explicit backend)."""
    probe = {"calls": [], "response": {"status": "ok"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="gufo")
    assert m._backend_type == "gufo"
    assert isinstance(m.llama, LlamaPoller)
    assert m.llama.dialect == "gufo"
    asyncio.run(m._resolve_backend())  # идемпотентно: кэш
    assert probe["calls"] == []
    assert m._reprobe_task is None
    # снапшот/портал идентифицируют gufo (spec: Gufo host payloads)
    assert m.snapshot()["llama"]["backend_type"] == "gufo"
    assert m.portal_summary()["backend_type"] == "gufo"


def test_gufo_poller_gets_llama_ring(monkeypatch):
    """LlamaPoller gufo-диалекта создаётся с ring_llama: он пушит
    mtp_acceptance из /metrics-дельт (add-gufo-support D4)."""
    probe = {"calls": [], "response": {"status": "ok"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="gufo")
    assert m.llama.ring is m.ring_llama
    assert m.llama.stats is m.stats
    assert m.llama.events is m.events


def test_basalt_poller_gets_llama_ring(monkeypatch):
    """BasaltPoller создаётся с ring_llama: он пушит ctx_used/mtp_acceptance (D4)."""
    probe = {"calls": [], "response": {"status": "ok", "service": "basalt"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="basalt")
    assert m.llama.ring is m.ring_llama
    assert m.llama.stats is m.stats
    assert m.llama.events is m.events


def test_auto_unresolved_backend_type_is_none(monkeypatch):
    """До детекции (auto, start не вызывался) тип не известен → None."""
    m = _monitor(backend="auto")
    assert m._backend_type is None
    assert isinstance(m.llama, LlamaPoller)  # поллер по умолчанию до детекции


# ---------------------------------------------------------------------------
# D1: секция basalt: в hosts.yaml — детерминированный выбор без зонда
# ---------------------------------------------------------------------------
def test_basalt_config_section_selects_poller_without_probe(tmp_path,
                                                            monkeypatch):
    """hosts.yaml с секцией basalt: → _backend_type == "basalt" сразу после
    __init__; detect_backend_type НЕ вызывается; поллер — BasaltPoller."""
    hosts_file = tmp_path / "hosts.yaml"
    hosts_file.write_text(
        "hosts:\n"
        "  - id: b1\n"
        "    name: B1\n"
        "    basalt:\n"
        "      host: 127.0.0.1\n"
        "      port: 8080\n"
        "    ssh:\n"
        "      host: 127.0.0.1\n"
        "      password: secret\n",
        encoding="utf-8",
    )
    host_cfg = load_config(str(tmp_path), hosts_file=str(hosts_file)).hosts[0]
    assert host_cfg.llama.backend == "basalt"

    calls = []

    def _boom(cfg_):
        calls.append(cfg_)
        raise AssertionError("detect_backend_type не должен вызываться")

    monkeypatch.setattr("backend.monitor.detect_backend_type", _boom)
    m = HostMonitor(host_cfg, GlobalConfig())
    assert m._backend_type == "basalt"
    assert isinstance(m.llama, BasaltPoller)
    asyncio.run(m._resolve_backend())  # идемпотентно: кэш, без зонда
    assert calls == []


# ---------------------------------------------------------------------------
# D1: секция gufo: в hosts.yaml — детерминированный выбор без зонда
# ---------------------------------------------------------------------------
def test_gufo_config_section_selects_dialect_without_probe(tmp_path,
                                                           monkeypatch):
    """hosts.yaml с секцией gufo: → _backend_type == "gufo" сразу после
    __init__; detect_backend_type НЕ вызывается; поллер — LlamaPoller
    с диалектом gufo (spec: Gufo config section selects gufo dialect)."""
    hosts_file = tmp_path / "hosts.yaml"
    hosts_file.write_text(
        "hosts:\n"
        "  - id: g1\n"
        "    name: G1\n"
        "    gufo:\n"
        "      host: 127.0.0.1\n"
        "      port: 8080\n"
        "    ssh:\n"
        "      host: 127.0.0.1\n"
        "      password: secret\n",
        encoding="utf-8",
    )
    host_cfg = load_config(str(tmp_path), hosts_file=str(hosts_file)).hosts[0]
    assert host_cfg.llama.backend == "gufo"

    calls = []

    def _boom(cfg_):
        calls.append(cfg_)
        raise AssertionError("detect_backend_type не должен вызываться")

    monkeypatch.setattr("backend.monitor.detect_backend_type", _boom)
    m = HostMonitor(host_cfg, GlobalConfig())
    assert m._backend_type == "gufo"
    assert isinstance(m.llama, LlamaPoller)
    assert m.llama.dialect == "gufo"
    asyncio.run(m._resolve_backend())  # идемпотентно: кэш, без зонда
    assert calls == []