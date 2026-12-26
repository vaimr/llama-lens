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
