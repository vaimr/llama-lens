"""TDD для обогащения телеметрии basalt (/v1/status + /metrics, slow interval).

Покрытие:
- Разбор /v1/status: концизный curated-снимок (engine, uptime, context,
  concurrency, vision, structured_output, dialects, activity, load/loading);
- Разбор /metrics: curated totals/best/live/requests/gaps/conversation
  (без hardware/history/experts_map — они не нужны дашборду);
- Slow-цикл опрашивает /props, /v1/models, /v1/status, /metrics независимо:
  отказ одного эндпоинта не ломает остальные;
- Snapshot отдаёт аддитивные ключи llama.status / llama.telemetry ({} когда
  бекенд их не предоставляет — llama.cpp остаётся без изменений);
- /v1/models обогащает дескриптор модели полями status/asleep/source/reasoning/kv/basalt.

Фикстуры — живые ответы basalt 0.10.0 (http://rtx:8080/).

Запуск из корня репозитория:
    python -m pytest backend/tests/test_basalt_telemetry.py -q
"""
import asyncio
import json
from pathlib import Path

from backend.config import GlobalConfig, HostConfig, LlamaCfg, LogCfg, SshCfg
from backend.events import EventDetector
from backend.monitor import HostMonitor
from backend.pollers.basalt_api import BasaltPoller

FIXTURES = Path(__file__).parent / "fixtures" / "basalt"


def _fixture(name):
    with open(FIXTURES / name, encoding="utf-8") as f:
        return json.load(f)


def _cfg(backend="basalt"):
    return HostConfig(
        id="t", name="t",
        llama=LlamaCfg(host="127.0.0.1", port=8080, backend=backend),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )


def _poller():
    return BasaltPoller(_cfg(), EventDetector())


class _FakeResp:
    def __init__(self, payload, status=200):
        self._payload = payload
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP %d" % self.status_code)

    def json(self):
        return self._payload


class _FakeClient:
    def __init__(self, routes):
        self.routes = dict(routes)
        self.calls = []

    async def get(self, url):
        self.calls.append(url)
        r = self.routes.get(url)
        if isinstance(r, BaseException):
            raise r
        if r is None:
            raise RuntimeError("no fake route for %s" % url)
        return _FakeResp(r)

    async def aclose(self):
        pass


# ---------------------------------------------------------------------------
# /v1/status
# ---------------------------------------------------------------------------
def test_parse_status_live_fixture():
    raw = _fixture("v1_status.json")
    status = BasaltPoller._parse_status(raw)
    assert status["loaded"] is True
    assert status["loading"] is False
    assert status["asleep"] is False
    assert status["engine"] == "0.10.0"
    assert status["uptime_s"] == raw["uptime_s"]
    assert status["context"] == {
        "native": 262144,
        "max_positions": 262144,
        "elastic_kv_ceiling": 524288,
    }
    assert status["concurrency"]["serving"] == 2
    assert status["vision"]["available"] is True
    assert status["structured_output"]["formats"] == ["json_object", "json_schema"]
    assert status["dialects"] == [
        "/v1/chat/completions", "/v1/messages", "/v1/responses",
    ]
    assert status["activity"]["requests"] == raw["activity"]["requests"]
    # hardware-duplicating / bulky sections are not copied into the snapshot
    for k in ("machine", "models", "vram", "last_timings"):
        assert k not in status


def test_parse_status_tolerates_malformed_and_load_progress():
    assert BasaltPoller._parse_status(None) == {}
    assert BasaltPoller._parse_status([]) == {}
    status = BasaltPoller._parse_status({
        "service": "basalt", "loading": True, "loaded": False,
        "load": {"percent": 42.5, "gib": 8.2, "extra": "drop"},
        "concurrency": {"running": 0}, "context": {"native": 4096},
    })
    assert status["loading"] is True
    assert status["load"] == {"percent": 42.5, "gib": 8.2}
    assert status["concurrency"] == {"running": 0}


# ---------------------------------------------------------------------------
# /metrics
# ---------------------------------------------------------------------------
def test_parse_metrics_live_fixture():
    raw = _fixture("metrics.json")
    tm = BasaltPoller._parse_metrics(raw)
    assert tm["totals"]["requests"] == raw["totals"]["requests"]
    assert tm["totals"]["prompt"] == raw["totals"]["prompt"]
    assert tm["totals"]["reused"] == raw["totals"]["reused"]
    assert "cost_input_per_million" not in tm["totals"]
    assert tm["best"]["decode"]["tok_s"] == raw["best"]["decode"]["tok_s"]
    assert tm["best"]["decode"]["id"] == raw["best"]["decode"]["id"]
    assert tm["best"]["prefill"]["tok_s"] == raw["best"]["prefill"]["tok_s"]
    assert tm["live"]["kv"] == {
        "used_tokens": raw["live"]["kv"]["used_tokens"],
        "capacity_tokens": raw["live"]["kv"]["capacity_tokens"],
    }
    assert tm["live"]["slots"] == raw["live"]["slots"]
    assert tm["live"]["queued"] == raw["live"]["queued"]
    assert len(tm["requests"]) > 0
    r0 = tm["requests"][0]
    for k in ("id", "path", "slot", "time", "duration_s", "prompt_tokens",
              "reused", "output_tokens", "decode_tok_s", "hit_rate", "ttft_s"):
        assert k in r0
    assert "pcie_share" not in r0
    assert "ssd_share" not in r0
    assert "gaps" in tm and "counts" in tm["gaps"]
    assert "conversation" in tm
    # bulky/non-dashboard sections are dropped
    for k in ("hardware", "hardware_static", "history", "experts_map", "engine"):
        assert k not in tm


def test_parse_metrics_tolerates_malformed_and_caps_requests():
    assert BasaltPoller._parse_metrics(None) == {}
    assert BasaltPoller._parse_metrics("nope") == {}
    many = [{"id": "r_%d" % i, "prompt_tokens": i} for i in range(50)]
    tm = BasaltPoller._parse_metrics({"requests": many})
    assert len(tm["requests"]) == 20
    assert tm["requests"][0]["id"] == "r_0"


# ---------------------------------------------------------------------------
# Slow cycle
# ---------------------------------------------------------------------------
def test_slow_cycle_populates_status_and_telemetry():
    p = _poller()
    p._client = _FakeClient({
        "/props": _fixture("props.json"),
        "/v1/models": _fixture("v1_models.json"),
        "/v1/status": _fixture("v1_status.json"),
        "/metrics": _fixture("metrics.json"),
    })
    asyncio.run(p._poll_slow(10.0))
    assert p.state["status"]["engine"] == "0.10.0"
    assert p.state["status"]["concurrency"]["serving"] == 2
    assert p.state["telemetry"]["totals"]["requests"] > 0
    assert p.state["telemetry"]["best"]["decode"]["tok_s"] > 0
    assert len(p.state["telemetry"]["requests"]) > 0
    assert p.state["model"]["name"]
    assert "/v1/status" in p._client.calls
    assert "/metrics" in p._client.calls


def test_slow_cycle_telemetry_failures_are_isolated():
    p = _poller()
    p._client = _FakeClient({
        "/props": _fixture("props.json"),
        "/v1/models": _fixture("v1_models.json"),
        "/v1/status": RuntimeError("boom"),
        "/metrics": _fixture("metrics.json"),
    })
    asyncio.run(p._poll_slow(10.0))
    assert p.state["status"] == {}
    assert p.state["telemetry"]["totals"]["requests"] > 0
    assert p.state["model"]["name"]

    p2 = _poller()
    p2._client = _FakeClient({
        "/props": RuntimeError("boom"),
        "/v1/models": RuntimeError("boom"),
        "/v1/status": _fixture("v1_status.json"),
        "/metrics": RuntimeError("boom"),
    })
    asyncio.run(p2._poll_slow(10.0))
    assert p2.state["status"]["engine"] == "0.10.0"
    assert p2.state["telemetry"] == {}


# ---------------------------------------------------------------------------
# /v1/models enrichment
# ---------------------------------------------------------------------------
def test_parse_v1_model_enriches_status_capabilities():
    raw = _fixture("v1_models.json")["data"][0]
    model = BasaltPoller._parse_v1_model(raw)
    assert model["status"] == "loaded"
    assert model["asleep"] is False
    assert model["source"] == "preset"
    assert model["reasoning"]["default_effort"] == "high"
    assert "int8" in model["kv"]["supported"]
    assert model["basalt"]["slots"] == 2
    assert model["basalt"]["kv"] == "int8"


# ---------------------------------------------------------------------------
# Snapshot additive keys
# ---------------------------------------------------------------------------
def test_snapshot_exposes_status_and_telemetry_additively():
    m = HostMonitor(_cfg("basalt"), GlobalConfig())
    m.llama.state["online"] = True
    m.llama.state["status"] = {"engine": "0.10.0", "concurrency": {"serving": 2}}
    m.llama.state["telemetry"] = {"totals": {"requests": 5}}
    m._tick_once(1000.0)
    ll = m.snapshot()["llama"]
    assert ll["status"]["engine"] == "0.10.0"
    assert ll["telemetry"]["totals"]["requests"] == 5
    # existing keys unaffected
    assert ll["backend_type"] == "basalt"


def test_snapshot_status_and_telemetry_empty_for_llamacpp():
    m = HostMonitor(_cfg("llamacpp"), GlobalConfig())
    m._tick_once(1000.0)
    ll = m.snapshot()["llama"]
    assert ll["status"] == {}
    assert ll["telemetry"] == {}
    assert ll["backend_type"] == "llamacpp"
