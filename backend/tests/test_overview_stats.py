"""TDD для additive-ключей overview: session totals из HostStats (задача 1.3).

Запуск из корня репозитория:
    python -m pytest backend/tests/test_overview_stats.py -q
"""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api import router as api_router
from backend.config import (AppConfig, GlobalConfig, HostConfig, LlamaCfg,
                            LogCfg, SshCfg)
from backend.monitor import HostMonitor, MonitorRegistry


def _cfg(hid="a", backend="basalt"):
    return HostConfig(
        id=hid, name=hid,
        llama=LlamaCfg(host="127.0.0.1", port=8080, backend=backend),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )


def _monitor(backend="basalt"):
    return HostMonitor(_cfg(backend=backend), GlobalConfig())


def test_overview_includes_stats_snapshot():
    m = _monitor()
    snap = m.snapshot()
    assert "stats" in snap
    for key in ("requests", "processed_tokens", "generated_tokens",
                "cached_tokens", "window_started", "last_reset",
                "last_activity"):
        assert key in snap["stats"]


def test_overview_stats_reflect_host_stats():
    m = _monitor()
    m.stats.requests = 3
    m.stats.processed_tokens = 120
    m.stats.generated_tokens = 45
    m.stats.cached_tokens = 30
    m._tick_once(1000.0)
    stats = m.snapshot()["stats"]
    assert stats["requests"] == 3
    assert stats["processed_tokens"] == 120
    assert stats["generated_tokens"] == 45
    assert stats["cached_tokens"] == 30


def test_api_overview_exposes_session_best_and_stats(tmp_path):
    cfg = AppConfig(global_cfg=GlobalConfig(), hosts=[_cfg("a")],
                    data_dir=str(tmp_path))
    reg = MonitorRegistry(cfg)
    m = reg.monitors["a"]
    m.llama.state["online"] = True
    m.llama.state["gen_speed_tps"] = 55.0
    m.llama.state["prompt_speed_tps"] = 700.0
    m._tick_once(1000.0)
    app = FastAPI()
    app.state.registry = reg
    app.include_router(api_router)
    client = TestClient(app)

    r = client.get("/api/hosts/a/overview")
    assert r.status_code == 200
    body = r.json()
    assert body["llama"]["backend_type"] == "basalt"
    assert body["llama"]["session_best_gen_tps"] == 55.0
    assert body["llama"]["session_best_prompt_tps"] == 700.0
    assert "stats" in body
    assert body["stats"]["requests"] == 0
