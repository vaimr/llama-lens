"""TDD для выбора поллера по типу бекенда (backend/monitor.py, design D1).

Покрытие (задача 3.1):
- auto: one-shot зонд GET {prefix}/health → "service":"basalt" выбирает BasaltPoller;
  любой другой успешный ответ — LlamaPoller; сбой зонда — откат на LlamaPoller
  с сохранением правила офлайна (FAIL_OFFLINE=3);
- результат детекции кэшируется на время жизни поллера (повторного зонда нет);
- явный backend (llamacpp/basalt) — выбор напрямую, без зонда;
- префикс URL (cfg.llama.path) учитывается в зонде.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_monitor_backend.py -q
"""
import asyncio

import pytest

from backend.config import (GlobalConfig, HostConfig, LlamaCfg, LogCfg,
                            SshCfg)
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
    """Замена httpx в модуле monitor: зонд /health пишется в probe.

    probe = {"calls": [(base_url, url)], "response": payload | None,
             "exc": Exception | None, "status": int}
    """
    class _Client:
        def __init__(self, base_url=None, timeout=None):
            self.base_url = base_url
            self.timeout = timeout

        async def get(self, url):
            probe["calls"].append((self.base_url, url))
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


def _llama_slot(sid=0):
    """Минимальный слот в форме llama.cpp /slots (для успешного цикла LlamaPoller)."""
    return {"id": sid, "is_processing": False, "n_ctx": 1000,
            "n_prompt_tokens": 100, "n_decoded": 0}


def _event_types(monitor):
    return [e["type"] for e in monitor.events.list()]


# ---------------------------------------------------------------------------
# D1: auto — детекция по /health
# ---------------------------------------------------------------------------
def test_basalt_marker_selects_basalt_poller(monkeypatch):
    """/health c "service":"basalt" → BasaltPoller, тип записан."""
    probe = {"calls": [], "response": {"status": "ok", "service": "basalt",
                                       "loaded": True}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "basalt"
    assert isinstance(m.llama, BasaltPoller)
    assert probe["calls"] == [("http://127.0.0.1:8080", "/health")]


def test_response_without_service_selects_llamacpp(monkeypatch):
    """/health без поля service (успешный ответ) → LlamaPoller."""
    probe = {"calls": [], "response": {"status": "ok"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "llamacpp"
    assert isinstance(m.llama, LlamaPoller)


def test_non_json_or_non_dict_response_selects_llamacpp(monkeypatch):
    """/health вернул не dict (мусор) → llamacpp (только явный маркер = basalt)."""
    probe = {"calls": [], "response": ["unexpected", "list"]}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "llamacpp"
    assert isinstance(m.llama, LlamaPoller)


def test_http_error_response_selects_llamacpp(monkeypatch):
    """/health вернул non-2xx → откат на llamacpp (сбой зонда)."""
    probe = {"calls": [], "response": {"status": "ok"}, "status": 503}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "llamacpp"
    assert isinstance(m.llama, LlamaPoller)


def test_probe_failure_falls_back_to_llamacpp_with_offline_rule(monkeypatch):
    """Сбой зонда → LlamaPoller; правило офлайна (3 сбоя /slots) не сломано."""
    probe = {"calls": [], "exc": RuntimeError("connection refused")}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="auto")
    asyncio.run(m._resolve_backend())
    assert m._backend_type == "llamacpp"
    assert isinstance(m.llama, LlamaPoller)
    # правило офлайна у откатного поллера intact: сначала online, затем 3 сбоя
    m.llama._client = _FakeClient({"/slots": [_llama_slot()]})
    asyncio.run(m.llama._poll_fast(10.0))
    assert m.llama.state["online"] is True
    m.llama._client = _FakeClient({"/slots": RuntimeError("down")})
    asyncio.run(m.llama._poll_fast(11.0))
    asyncio.run(m.llama._poll_fast(12.0))
    assert m.llama.state["online"] is True  # 2 сбоя < FAIL_OFFLINE
    asyncio.run(m.llama._poll_fast(13.0))
    assert m.llama.state["online"] is False  # 3-й сбой → offline
    assert "llama_down" in _event_types(m)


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
    """backend: basalt → BasaltPoller сразу, зонд /health не выполняется."""
    probe = {"calls": [], "response": {"status": "ok"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="basalt")
    assert m._backend_type == "basalt"
    assert isinstance(m.llama, BasaltPoller)
    asyncio.run(m._resolve_backend())  # идемпотентно
    assert probe["calls"] == []  # зонда не было


def test_explicit_llamacpp_selects_poller_without_probe(monkeypatch):
    """backend: llamacpp → LlamaPoller сразу, зонд не выполняется."""
    probe = {"calls": [], "response": {"status": "ok", "service": "basalt"}}
    monkeypatch.setattr("backend.monitor.httpx", _fake_httpx(probe))
    m = _monitor(backend="llamacpp")
    assert m._backend_type == "llamacpp"
    assert isinstance(m.llama, LlamaPoller)
    asyncio.run(m._resolve_backend())
    assert probe["calls"] == []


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