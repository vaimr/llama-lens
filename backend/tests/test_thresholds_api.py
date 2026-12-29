"""TDD: резолвнутые пороги наружу (OpenSpec task 10.2) + parity-фикстура.

Покрытие:
- snapshot / portal_summary / GET /api/thresholds несут additive-ключи
  `thresholds` (per-host merged: глобальный дефолт → глобальный оверрайд →
  per-host оверрайд, float-нормализация) и `inverted_metrics`;
- mtp — инвертная метрика: присутствует в inverted_metrics, её пороги
  выживают мерж и продолжают работать в evaluate_alerts;
- существующая оценка алертов не изменилась (snapshot.alerts считается
  по merged-порогам хоста);
- thresholds_parity.json (общий фикстура с Go CLI): каждый кейс
  классифицируется backend.alerts.evaluate_alerts ровно как expected.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_thresholds_api.py -q
"""
import json
import os

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.alerts import evaluate_alerts
from backend.api import router as api_router
from backend.config import (DEFAULT_THRESHOLDS, INVERTED_METRICS, AppConfig,
                            GlobalConfig, HostConfig, LlamaCfg, LogCfg,
                            SshCfg, merge_thresholds)
from backend.monitor import HostMonitor, MonitorRegistry

FIXTURE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                            "fixtures", "thresholds_parity.json")

# Оверрайды для проверки трёхуровневого мержа
GLOBAL_OVERRIDE = {"cpu": {"warn": 75}, "disk": {"warn": 82, "danger": 92}}
HOST_OVERRIDE = {"cpu": {"warn": 70, "danger": 80}, "mtp": {"warn": 60, "danger": 45}}


def _cfg(hid="t", thresholds=None):
    return HostConfig(
        id=hid, name=hid,
        llama=LlamaCfg(host="127.0.0.1", port=8080),
        ssh=SshCfg(host="127.0.0.1", key_path="/nonexistent/id_ed25519"),
        log=LogCfg(),
        thresholds=(thresholds if thresholds is not None
                    else merge_thresholds(GLOBAL_OVERRIDE, HOST_OVERRIDE)),
    )


def _monitor(thresholds=None):
    return HostMonitor(_cfg(thresholds=thresholds), GlobalConfig())


def _client_for(reg):
    app = FastAPI()
    app.state.registry = reg
    app.include_router(api_router)
    return TestClient(app)


# ---------------------------------------------------------------------------
# Snapshot / portal summary
# ---------------------------------------------------------------------------
def test_snapshot_exposes_merged_thresholds_per_host():
    m = _monitor()
    snap = m.snapshot()
    th = snap["thresholds"]
    # host-оверрайд cpu перебивает глобальный (75) и дефолт (80/90)
    assert th["cpu"] == {"warn": 70.0, "danger": 80.0}
    # глобальный оверрайд disk перебивает дефолт (80/90)
    assert th["disk"] == {"warn": 82.0, "danger": 92.0}
    # метрика без оверрайдов — чистый дефолт
    assert th["gpu_util"] == {"warn": 80.0, "danger": 90.0}
    # все метрики дефолтной таблицы присутствуют, значения — float
    assert set(th.keys()) == set(DEFAULT_THRESHOLDS.keys())
    for entry in th.values():
        assert set(entry.keys()) == {"warn", "danger"}
        assert isinstance(entry["warn"], float)
        assert isinstance(entry["danger"], float)
    # additive: существующие ключи snapshot не тронуты
    for key in ("ts", "host", "llama", "host_metrics", "events", "stats",
                "push_interval", "alerts"):
        assert key in snap


def test_snapshot_exposes_inverted_metrics():
    m = _monitor()
    snap = m.snapshot()
    assert snap["inverted_metrics"] == sorted(INVERTED_METRICS)
    assert "mtp" in snap["inverted_metrics"]


def test_portal_summary_exposes_thresholds_and_inverted():
    m = _monitor()
    ps = m.portal_summary()
    assert ps["thresholds"] == m.snapshot()["thresholds"]
    assert ps["thresholds"]["cpu"] == {"warn": 70.0, "danger": 80.0}
    assert ps["inverted_metrics"] == sorted(INVERTED_METRICS)
    assert ps["inverted_metrics"] == ["mtp"]


def test_thresholds_are_per_host(tmp_path):
    a = _cfg("a")  # cpu host-оверрайд 70/80
    b = _cfg("b", thresholds=merge_thresholds(
        GLOBAL_OVERRIDE, {"cpu": {"warn": 50, "danger": 60}}))
    reg = MonitorRegistry(AppConfig(global_cfg=GlobalConfig(),
                                    hosts=[a, b], data_dir=str(tmp_path)))
    client = _client_for(reg)
    data = client.get("/api/thresholds").json()
    assert data["hosts"]["a"]["thresholds"]["cpu"] == {"warn": 70.0, "danger": 80.0}
    assert data["hosts"]["b"]["thresholds"]["cpu"] == {"warn": 50.0, "danger": 60.0}


# ---------------------------------------------------------------------------
# GET /api/thresholds
# ---------------------------------------------------------------------------
def test_api_thresholds_endpoint(tmp_path):
    cfg = AppConfig(global_cfg=GlobalConfig(),
                    hosts=[_cfg("a"), _cfg("b")], data_dir=str(tmp_path))
    reg = MonitorRegistry(cfg)
    client = _client_for(reg)
    r = client.get("/api/thresholds")
    assert r.status_code == 200
    data = r.json()
    assert set(data.keys()) == {"hosts"}
    assert set(data["hosts"].keys()) == {"a", "b"}
    for hid in ("a", "b"):
        entry = data["hosts"][hid]
        assert set(entry.keys()) == {"thresholds", "inverted_metrics"}
        assert entry["thresholds"]["cpu"] == {"warn": 70.0, "danger": 80.0}
        assert entry["thresholds"]["mtp"] == {"warn": 60.0, "danger": 45.0}
        assert entry["inverted_metrics"] == ["mtp"]
    # значения совпадают с snapshot/portal_summary того же монитора
    m = reg.monitors["a"]
    assert data["hosts"]["a"]["thresholds"] == m.snapshot()["thresholds"]
    assert data["hosts"]["a"]["thresholds"] == m.portal_summary()["thresholds"]


def test_api_thresholds_no_hosts(tmp_path):
    reg = MonitorRegistry(AppConfig(global_cfg=GlobalConfig(), hosts=[],
                                    data_dir=str(tmp_path)))
    r = _client_for(reg).get("/api/thresholds")
    assert r.status_code == 200
    assert r.json() == {"hosts": {}}


# ---------------------------------------------------------------------------
# MTP: инвертная логика + пороги выживают мерж
# ---------------------------------------------------------------------------
def test_mtp_inverted_thresholds_survive_merge_and_alert():
    m = _monitor()
    # состояние выставляем ДО первого снапшота (snapshot кэшируется)
    m.llama.state["online"] = True
    m.log_poller.state = {"available": False, "mtp": {"acceptance": 0.5}}
    m.ssh_poller.metrics["reachable"] = True
    snap = m.snapshot()
    # mtp в инвертных метриках, оверрайд 60/45 перебил дефолт 80/65
    assert snap["inverted_metrics"] == ["mtp"]
    assert snap["thresholds"]["mtp"] == {"warn": 60.0, "danger": 45.0}
    # оценка алертов по merged-порогам: acceptance 0.5 → 50% < warn 60 → warn
    alerts = {a["metric"]: a for a in snap["alerts"]}
    assert "mtp" in alerts
    assert alerts["mtp"]["level"] == "warn"
    assert alerts["mtp"]["threshold"] == 60.0


# ---------------------------------------------------------------------------
# Существующая оценка алертов не изменилась
# ---------------------------------------------------------------------------
def test_existing_alert_evaluation_unchanged_with_defaults():
    thresholds = {k: dict(v) for k, v in DEFAULT_THRESHOLDS.items()}
    llama = {"online": True}
    host_metrics = {"reachable": True, "cpu": {"usage_pct": 85.0}}
    alerts = evaluate_alerts(thresholds, llama, host_metrics, None)
    by_metric = {a["metric"]: a for a in alerts}
    assert by_metric["cpu"]["level"] == "warn"  # 85 >= 80, < 90
    assert set(by_metric.keys()) == {"cpu"}  # никаких посторонних алертов


def test_snapshot_alerts_use_merged_host_thresholds():
    m = _monitor()
    m.llama.state["online"] = True
    m.ssh_poller.metrics["reachable"] = True
    m.ssh_poller.metrics["cpu"] = {"usage_pct": 85.0}
    snap = m.snapshot()
    by_metric = {a["metric"]: a for a in snap["alerts"]}
    # дефолтный danger — 90 (85 не алерт), merged host danger — 80 → danger
    assert by_metric["cpu"]["level"] == "danger"
    assert by_metric["cpu"]["threshold"] == 80.0


# ---------------------------------------------------------------------------
# Parity-фикстура (общая с Go CLI): backend.alerts.evaluate_alerts
# ---------------------------------------------------------------------------
def test_thresholds_parity_fixture():
    with open(FIXTURE_PATH, "r", encoding="utf-8") as f:
        fixture = json.load(f)
    thresholds = fixture["thresholds"]
    # инвертные метрики фикстуры совпадают с конфигурацией
    assert sorted(fixture["inverted_metrics"]) == sorted(INVERTED_METRICS)

    for case in fixture["cases"]:
        kind, value, expected = case["kind"], case["value"], case["expected"]
        # минимальный вход по kind; llama online + reachable — чтобы
        # unrelated-алерты (llama/ssh) не смешивались с проверяемым
        llama = {"online": True}
        host_metrics = {"reachable": True}
        log_state = None
        if kind == "cpu":
            host_metrics["cpu"] = {"usage_pct": value}
            metric = "cpu"
        elif kind == "gpu_util":
            host_metrics["gpus"] = [{"index": 0, "util_pct": value}]
            metric = "gpu0.util"
        elif kind == "mtp_pct":
            log_state = {"mtp": {"acceptance": value / 100.0}}
            metric = "mtp"
        else:
            raise AssertionError("unknown fixture kind: %r" % kind)

        alerts = evaluate_alerts(thresholds, llama, host_metrics, log_state)
        levels = {a["metric"]: a["level"] for a in alerts}
        assert levels.get(metric) == expected, (
            "case %r: value=%s expected=%r got=%r" %
            (case["name"], value, expected, levels.get(metric)))