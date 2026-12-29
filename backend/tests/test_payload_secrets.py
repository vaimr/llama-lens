"""TDD: browser-facing payload'ы не утечают SSH-креды (task 8.1, backend).

Стратегия: HostConfig конструируется напрямую (без load_config-валидации) с
дистинктивными секретами — ssh password и key_path. Затем реальные
payload'ы (snapshot, portal_summary, REST-эндпоинты, WS-сообщения) рекурсивно
проходятся: запрещённые ключи (password/passwd/secret/key_path/private_key/
ssh_password/ssh_command), подстроки секретов, PEM-блоки PRIVATE KEY.

Легитимные ключи НЕ запрещаются: ssh_ok, типы событий ssh_up/ssh_down,
cmdline процесса llama-server (если в нём нет секретов).

Запуск из корня репозитория:
    python -m pytest backend/tests/test_payload_secrets.py -q
"""
import re

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api import router as api_router
from backend.config import (AppConfig, GlobalConfig, HostConfig, LlamaCfg,
                            LogCfg, SshCfg, merge_thresholds)
from backend.monitor import MonitorRegistry
from backend.ws import router as ws_router

# Дистинктивные "секреты": должны отсутствовать во всех payload'ах
PASSWORD = "SUP3R-s3cr3t-ssh-p4ssw0rd-do-not-leak-9x7z"
KEY_PATH = "/home/vault/keys/id_ed25519-llamalens-topsecret"

FORBIDDEN_KEYS = {"password", "passwd", "secret", "key_path",
                  "private_key", "ssh_password", "ssh_command"}
PEM_RE = re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")


def _host_cfg(hid="t"):
    return HostConfig(
        id=hid, name=hid,
        llama=LlamaCfg(host="127.0.0.1", port=8080),
        ssh=SshCfg(host="10.0.0.53", port=22, user="root",
                   password=PASSWORD, key_path=KEY_PATH),
        log=LogCfg(),
        thresholds=merge_thresholds({"cpu": {"warn": 75}}, {}),
    )


def _registry(tmp_path):
    cfg = AppConfig(global_cfg=GlobalConfig(), hosts=[_host_cfg("t")],
                    data_dir=str(tmp_path))
    return MonitorRegistry(cfg)


def _populate(m):
    """Реалистичное состояние монитора: события + метрики + process."""
    m.llama.state["online"] = True
    m.llama.state["model"] = {"name": "Qwen3-30B-A3B",
                              "path": "/models/qwen3-30b-a3b.gguf"}
    m.ssh_poller.metrics["reachable"] = True
    m.ssh_poller.metrics["cpu"] = {"usage_pct": 42.0}
    m.ssh_poller.metrics["process"] = {
        "found": True,
        "cmdline": "/usr/local/bin/llama-server -m /models/qwen3-30b-a3b.gguf"
                   " --port 8080 -ngl 99",
        "list": [{"pid": 4242,
                  "cmdline": "/usr/local/bin/llama-server -m"
                             " /models/qwen3-30b-a3b.gguf --port 8080"}],
    }
    # событийный набор: up + alert (baseline→danger эмитится без cooldown)
    m.events.set_llama_online(1000.0, True, "Qwen3-30B-A3B")
    m.events.set_ssh_connected(1001.0, True)   # baseline (тихо)
    m.events.set_ssh_connected(1002.0, False)  # ssh_down
    m.events.set_model(1003.0, "/models/qwen3-30b-a3b.gguf")
    m.events.check_alerts([{"metric": "cpu", "level": "warn",
                            "value": 85.0, "threshold": 80.0}])
    m.events.check_alerts([{"metric": "cpu", "level": "danger",
                            "value": 95.0, "threshold": 90.0}])


# ---------------------------------------------------------------------------
# Рекурсивный обход payload'а
# ---------------------------------------------------------------------------
def _assert_no_secrets(obj, path="$"):
    if isinstance(obj, dict):
        for k, v in obj.items():
            assert str(k) not in FORBIDDEN_KEYS, (
                "forbidden key %r at %s.%s" % (k, path, k))
            _assert_no_secrets(v, "%s.%s" % (path, k))
    elif isinstance(obj, (list, tuple)):
        for i, v in enumerate(obj):
            _assert_no_secrets(v, "%s[%d]" % (path, i))
    elif isinstance(obj, str):
        assert PASSWORD not in obj, "ssh password leaked at %s" % path
        assert KEY_PATH not in obj, "ssh key path leaked at %s" % path
        assert not PEM_RE.search(obj), "PEM private-key block at %s" % path


# sanity самой проверки: секреты детектируются, легитимные ключи — нет
def test_walker_catches_secrets_and_allows_legit_keys():
    _assert_no_secrets({"ssh_ok": True, "type": "ssh_down",
                        "cmdline": "/usr/local/bin/llama-server --port 8080"})
    try:
        _assert_no_secrets({"ssh": {"password": PASSWORD}})
        raise AssertionError("password key must be rejected")
    except AssertionError as e:
        assert "forbidden key" in str(e)
    try:
        _assert_no_secrets({"msg": "key at %s" % KEY_PATH})
        raise AssertionError("key_path value must be rejected")
    except AssertionError as e:
        assert "key path leaked" in str(e)
    try:
        _assert_no_secrets({"pem": "-----BEGIN OPENSSH PRIVATE KEY-----\nxx"})
        raise AssertionError("PEM block must be rejected")
    except AssertionError as e:
        assert "PEM" in str(e)


# ---------------------------------------------------------------------------
# Snapshot / portal summary (именно их пушат WS-каналы)
# ---------------------------------------------------------------------------
def test_snapshot_payload_has_no_secrets(tmp_path):
    reg = _registry(tmp_path)
    m = reg.monitors["t"]
    _populate(m)
    _assert_no_secrets(m.snapshot())


def test_portal_summary_payload_has_no_secrets(tmp_path):
    reg = _registry(tmp_path)
    m = reg.monitors["t"]
    _populate(m)
    _assert_no_secrets(m.portal_summary())


# ---------------------------------------------------------------------------
# REST-эндпоинты
# ---------------------------------------------------------------------------
def _client(tmp_path):
    reg = _registry(tmp_path)
    _populate(reg.monitors["t"])
    app = FastAPI()
    app.state.registry = reg
    app.include_router(api_router)
    app.include_router(ws_router)
    return TestClient(app)


def test_rest_endpoints_have_no_secrets(tmp_path):
    client = _client(tmp_path)
    urls = ("/api/health", "/api/hosts",
            "/api/hosts/t/overview", "/api/hosts/t/events",
            "/api/stats", "/api/thresholds")
    for url in urls:
        r = client.get(url)
        assert r.status_code == 200, url
        # сырой текст + разобранный JSON: ни подстрок секретов, ни ключей
        assert PASSWORD not in r.text, url
        assert KEY_PATH not in r.text, url
        _assert_no_secrets(r.json(), url)


# ---------------------------------------------------------------------------
# WebSocket: /ws/hosts/{id} и /ws/portal пушат snapshot / portal_summary
# ---------------------------------------------------------------------------
def test_ws_payloads_have_no_secrets(tmp_path):
    client = _client(tmp_path)
    # WS-каналы пушат ровно snapshot() / portal_summary() — сообщения
    # проверяются тем же обходчиком, что и REST-payload'ы.
    with client:
        with client.websocket_connect("/ws/hosts/t") as ws:
            msg = ws.receive_json()
        _assert_no_secrets(msg, "/ws/hosts/t")
        with client.websocket_connect("/ws/portal") as ws:
            msg = ws.receive_json()
        _assert_no_secrets(msg, "/ws/portal")