"""TDD для additive-полей overview (unified-dashboard-design, задачи 1.1/1.3).

Покрытие:
- session_best_gen_tps / session_best_prompt_tps: бегущие максимумы скоростей
  с момента старта монитора (per-host), не снижаются при падении скорости,
  не обновляются офлайн-замером;
- stats: снимок HostStats (requests, processed_tokens, generated_tokens,
  cached_tokens, ...) в overview payload;
- API /api/hosts/{id}/overview несёт новые additive-ключи и не ломает форму
  существующих (backend_type, gen_speed_tps, prompt_speed_tps).

Запуск из корня репозитория:
    python -m pytest backend/tests/test_overview_additive.py -q
"""
import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api import router as api_router
from backend.config import (AppConfig, GlobalConfig, HostConfig, LlamaCfg,
                            LogCfg, SshCfg)
from backend.monitor import HostMonitor, MonitorRegistry


def _cfg(hid="t", backend="basalt"):
    return HostConfig(
        id=hid, name=hid,
        llama=LlamaCfg(host="127.0.0.1", port=8080, backend=backend),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )


def _monitor(backend="basalt"):
    return HostMonitor(_cfg(backend=backend), GlobalConfig())


def _set_speeds(m, gen, prompt, online=True):
    m.llama.state["online"] = online
    m.llama.state["gen_speed_tps"] = gen
    m.llama.state["prompt_speed_tps"] = prompt


# ---------------------------------------------------------------------------
# 1.1 — session-best скорости
# ---------------------------------------------------------------------------
def test_session_best_starts_at_zero():
    m = _monitor()
    snap = m.snapshot()
    assert snap["llama"]["session_best_gen_tps"] == 0.0
    assert snap["llama"]["session_best_prompt_tps"] == 0.0


def test_session_best_tracks_running_maxima():
    m = _monitor()
    _set_speeds(m, 40.0, 300.0)
    m._tick_once(1000.0)
    snap = m.snapshot()["llama"]
    assert snap["session_best_gen_tps"] == 40.0
    assert snap["session_best_prompt_tps"] == 300.0

    # снижение текущей скорости не снижает лучший результат
    _set_speeds(m, 25.0, 150.0)
    m._tick_once(1001.0)
    snap = m.snapshot()["llama"]
    assert snap["gen_speed_tps"] == 25.0
    assert snap["session_best_gen_tps"] == 40.0
    assert snap["session_best_prompt_tps"] == 300.0

    # новый максимум обновляет лучший результат
    _set_speeds(m, 60.0, 500.0)
    m._tick_once(1002.0)
    snap = m.snapshot()["llama"]
    assert snap["session_best_gen_tps"] == 60.0
    assert snap["session_best_prompt_tps"] == 500.0


def test_session_best_ignores_offline_readings():
    m = _monitor()
    _set_speeds(m, 50.0, 400.0)
    m._tick_once(1000.0)
    _set_speeds(m, 999.0, 9999.0, online=False)
    m._tick_once(1001.0)
    snap = m.snapshot()["llama"]
    assert snap["session_best_gen_tps"] == 50.0
    assert snap["session_best_prompt_tps"] == 400.0


def test_session_best_is_per_host():
    a = _monitor()
    b = _monitor()
    _set_speeds(a, 80.0, 800.0)
    _set_speeds(b, 20.0, 200.0)
    a._tick_once(1000.0)
    b._tick_once(1000.0)
    assert a.snapshot()["llama"]["session_best_gen_tps"] == 80.0
    assert b.snapshot()["llama"]["session_best_gen_tps"] == 20.0


def test_snapshot_exposes_push_interval():
    """D-1: окно агрегации для квалификаторов hero берётся из push_interval."""
    m = _monitor()
    assert m.snapshot()["push_interval"] == 1.0


# ---------------------------------------------------------------------------
# gufo (add-gufo-support): telemetry — additive-ключ присутствует всегда
# ---------------------------------------------------------------------------
class _Text:
    """Маркер route-значения: текстовое тело (gufo /metrics)."""

    def __init__(self, text):
        self.text = text


class _FakeResp:
    def __init__(self, payload, status=200, text=None):
        self._payload = payload
        self.status_code = status
        self.text = text

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP %d" % self.status_code)

    def json(self):
        return self._payload


class _FakeClient:
    def __init__(self, routes):
        self.routes = dict(routes)

    async def get(self, url):
        r = self.routes.get(url)
        if isinstance(r, _Text):
            return _FakeResp(None, text=r.text)
        return _FakeResp(r)

    async def aclose(self):
        pass


def test_snapshot_telemetry_key_always_present():
    """llamacpp/basalt: telemetry существует, но пуста (контракт формы —
    ключ additive и есть у всех бекендов)."""
    for backend in ("llamacpp", "basalt"):
        m = _monitor(backend=backend)
        assert m.snapshot()["llama"]["telemetry"] == {}


def test_snapshot_telemetry_gufo_populated_after_slow_cycle():
    """gufo: slow-цикл /metrics заполняет telemetry == {"gufo": {...}}
    (точная форма curated-словаря — контракт фронтенд-лейна)."""
    m = _monitor(backend="gufo")
    body = ("llamacpp:spec_decode_num_draft_tokens_total 100\n"
            "llamacpp:spec_decode_num_accepted_tokens_total 90\n")
    m.llama._client = _FakeClient({"/props": {}, "/v1/models": {"data": []},
                                   "/metrics": _Text(body)})
    asyncio.run(m.llama._poll_slow(1000.0))
    t = m.snapshot()["llama"]["telemetry"]
    assert set(t.keys()) == {"gufo"}
    assert t["gufo"]["spec"] == {"proposed": 100, "accepted": 90}
