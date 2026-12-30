"""TDD для additive-полей backend_type в payload'ах (задача 3.2, design D6).

Покрытие:
- снапшот: snap["llama"]["backend_type"] ("llamacpp" | "basalt"); имя ключа
  "llama" и типы событий llama_up/llama_down сохранены (переименований нет);
- portal_summary: каждая запись несут backend_type;
- /api/health: каждая запись хоста несут backend_type рядом с llama_online;
- auto до резолва: backend_type = временный "llamacpp" (payload не несёт None);
- события несут backend_type в info-payload (data), имена типов не меняются.

Стиль — как в test_api_stats.py (реальный registry + TestClient).
Запуск из корня репозитория:
    python -m pytest backend/tests/test_api_backend_type.py -q
"""
import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api import router as api_router
from backend.config import (AppConfig, GlobalConfig, HostConfig, LlamaCfg,
                            LogCfg, SshCfg)
from backend.monitor import HostMonitor, MonitorRegistry


def _host_cfg(hid, backend="auto"):
    return HostConfig(
        id=hid, name=hid,
        llama=LlamaCfg(host="127.0.0.1", port=8080, backend=backend),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )


def _monitor(backend="auto"):
    return HostMonitor(_host_cfg("a", backend=backend), GlobalConfig())


def _registry(tmp_path, hosts):
    cfg = AppConfig(global_cfg=GlobalConfig(), hosts=hosts,
                    data_dir=str(tmp_path))
    return MonitorRegistry(cfg)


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

    async def get(self, url):
        r = self.routes.get(url)
        if isinstance(r, BaseException):
            raise r
        if r is None:
            raise RuntimeError("no fake route for %s" % url)
        return _FakeResp(r)

    async def aclose(self):
        pass


def _bslot(sid=0):
    return {"id": sid, "n_ctx": 1000, "is_processing": False, "state": "idle",
            "ctx_used": 0, "generated": 0, "prompt_tokens": 0}


# ---------------------------------------------------------------------------
# Снапшот: backend_type в llama-словаре, имя ключа сохранено (D6)
# ---------------------------------------------------------------------------
def test_snapshot_llama_dict_has_backend_type_basalt():
    m = _monitor(backend="basalt")
    snap = m.snapshot()
    assert snap["llama"]["backend_type"] == "basalt"


def test_snapshot_llama_dict_has_backend_type_llamacpp():
    m = _monitor(backend="llamacpp")
    snap = m.snapshot()
    assert snap["llama"]["backend_type"] == "llamacpp"


def test_snapshot_llama_key_name_preserved():
    """D6: ключ "llama" не переименован (обратная совместимость фронтенда)."""
    m = _monitor(backend="basalt")
    snap = m.snapshot()
    assert "llama" in snap
    assert "backend" not in snap  # переименования нет


def test_auto_unresolved_backend_type_reports_interim_llamacpp():
    """auto до резолва: payload рапортит временный "llamacpp" (не None —
    бейдж фронтенда всегда с типом; кэшированный резолв подменит значение)."""
    m = _monitor(backend="auto")
    snap = m.snapshot()
    assert snap["llama"]["backend_type"] == "llamacpp"


# ---------------------------------------------------------------------------
# portal_summary: backend_type в каждой записи
# ---------------------------------------------------------------------------
def test_portal_summary_has_backend_type(tmp_path):
    reg = _registry(tmp_path, [_host_cfg("a", backend="basalt"),
                               _host_cfg("b", backend="llamacpp")])
    entries = {e["id"]: e for e in reg.list()}
    assert entries["a"]["backend_type"] == "basalt"
    assert entries["b"]["backend_type"] == "llamacpp"


# ---------------------------------------------------------------------------
# /api/health: backend_type рядом с llama_online (D6: llama_online сохранён)
# ---------------------------------------------------------------------------
def test_api_health_has_backend_type_per_host(tmp_path):
    reg = _registry(tmp_path, [_host_cfg("a", backend="basalt"),
                               _host_cfg("b", backend="llamacpp")])
    app = FastAPI()
    app.state.registry = reg
    app.include_router(api_router)
    client = TestClient(app)
    r = client.get("/api/health")
    assert r.status_code == 200
    hosts = r.json()["hosts"]
    assert hosts["a"]["backend_type"] == "basalt"
    assert hosts["b"]["backend_type"] == "llamacpp"
    # D6: существующие ключи не тронуты
    assert hosts["a"]["llama_online"] is False
    assert "ssh_ok" in hosts["a"]


# ---------------------------------------------------------------------------
# События: backend_type в info-payload, имена типов llama_up/llama_down (D6)
# ---------------------------------------------------------------------------
def test_llama_up_event_carries_backend_type():
    m = _monitor(backend="basalt")
    m.events.set_llama_online(10.0, True, "model-x")
    ev = m.events.list()[-1]
    assert ev["type"] == "llama_up"  # D6: имя типа не переименовано
    assert ev["data"].get("backend_type") == "basalt"


def test_llama_down_event_carries_backend_type():
    m = _monitor(backend="llamacpp")
    m.events.set_llama_online(10.0, True, "")
    m.events.set_llama_online(11.0, False)
    ev = m.events.list()[-1]
    assert ev["type"] == "llama_down"  # D6: имя типа не переименовано
    assert ev["data"].get("backend_type") == "llamacpp"


def test_basalt_poller_online_event_carries_backend_type():
    """Интеграция: поллер basalt при первом успехе эмитит llama_up с backend_type."""
    m = _monitor(backend="basalt")
    m.llama._client = _FakeClient({"/slots": [_bslot()]})
    asyncio.run(m.llama._poll_fast(10.0))
    ups = [e for e in m.events.list() if e["type"] == "llama_up"]
    assert ups and ups[-1]["data"].get("backend_type") == "basalt"


# ---------------------------------------------------------------------------
# gufo (add-gufo-support): backend_type "gufo" во всех payload'ах (D6-паритет)
# ---------------------------------------------------------------------------
def test_snapshot_backend_type_gufo():
    m = _monitor(backend="gufo")
    snap = m.snapshot()
    assert snap["llama"]["backend_type"] == "gufo"


def test_portal_summary_has_backend_type_gufo(tmp_path):
    reg = _registry(tmp_path, [_host_cfg("g", backend="gufo"),
                               _host_cfg("l", backend="llamacpp")])
    entries = {e["id"]: e for e in reg.list()}
    assert entries["g"]["backend_type"] == "gufo"
    assert entries["l"]["backend_type"] == "llamacpp"


def test_api_health_has_backend_type_gufo(tmp_path):
    reg = _registry(tmp_path, [_host_cfg("g", backend="gufo")])
    app = FastAPI()
    app.state.registry = reg
    app.include_router(api_router)
    client = TestClient(app)
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["hosts"]["g"]["backend_type"] == "gufo"


def test_gufo_online_event_carries_backend_type():
    m = _monitor(backend="gufo")
    m.events.set_llama_online(10.0, True, "model-x")
    ev = m.events.list()[-1]
    assert ev["type"] == "llama_up"
    assert ev["data"].get("backend_type") == "gufo"