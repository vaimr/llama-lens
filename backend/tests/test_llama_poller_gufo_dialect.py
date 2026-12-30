"""TDD для gufo-диалекта LlamaPoller (add-gufo-support, tasks 2.1-2.4, designs D1/D2).

Фикстуры — живые захваты gufo 0.45.0 (.gufo-probe/, captured 2026-12-29):
slots.json (idle), slots_decoding.json (декодирующий слот, синтезирован из
захваченной формы полей с живыми значениями prompt 67 / decoded 269),
props.json, v1_models.json, metrics.txt.

Покрытие:
- ctx-математика gufo: prompt-only + decoded (67 + 269 = 336, ctx_pct над
  n_ctx 262144); idle-слот → нули;
- llamacpp ctx-математика не тронута (dual-build эвристика);
- speculative: нет params → серверный булев флаг сохранён (gufo и llamacpp —
  D2 latent-fix); есть params → прежний вывод из types;
- draft-счётчики и гостевые поля проходят в снапшот дословно;
-畸形 /slots: gufo → упавший цикл (FAIL_OFFLINE), llamacpp → прежнее
  толерантное поведение;
- _parse_props: объектные modalities gufo (ранее инвертировались), list-форма;
- /v1/models extras: context_length → n_ctx (когда /props не сообщил),
  architecture.input_modalities → фолбэк modalities, owned_by сохранён;
- dialect flip: set_dialect("gufo") сохраняет _slot_states — скорости
  непрерывны, ctx-математика переключается;
- state["telemetry"] инициализируется {}; /metrics запрашивается только
  в gufo-диалекте.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_llama_poller_gufo_dialect.py -q
"""
import asyncio
import json
from pathlib import Path

import pytest

from backend.config import HostConfig, LlamaCfg, LogCfg, SshCfg
from backend.events import EventDetector
from backend.pollers.llama_api import LlamaPoller
from backend.store import RingBuffer

FIXTURES = Path(__file__).parent / "fixtures" / "gufo"


def _fixture(name):
    with open(FIXTURES / name, encoding="utf-8") as f:
        return json.load(f)


def _fixture_text(name):
    return (FIXTURES / name).read_text(encoding="utf-8")


class _Text:
    """Маркер route-значения: тело /metrics (текст, не JSON)."""

    def __init__(self, text):
        self.text = text


class _FakeResp:
    def __init__(self, payload=None, status=200, text=None):
        self._payload = payload
        self.status_code = status
        self.text = text

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP %d" % self.status_code)

    def json(self):
        return self._payload


class _FakeClient:
    def __init__(self, routes, calls=None):
        self.routes = dict(routes)
        self.calls = [] if calls is None else calls

    async def get(self, url):
        self.calls.append(url)
        r = self.routes.get(url)
        if isinstance(r, BaseException):
            raise r
        if r is None:
            raise RuntimeError("no fake route for %s" % url)
        if isinstance(r, _Text):
            return _FakeResp(text=r.text)
        return _FakeResp(r)

    async def aclose(self):
        pass


def _poller(dialect="gufo", ring=None):
    cfg = HostConfig(
        id="t", name="t",
        llama=LlamaCfg(host="127.0.0.1", port=8080),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )
    return LlamaPoller(cfg, EventDetector(), dialect=dialect, ring=ring)


def _cycle(p, slot, now):
    """Один fast-цикл с одним слотом."""
    p._client = _FakeClient({"/slots": [slot]})
    asyncio.run(p._poll_fast(now))


def _slow(p, routes):
    p._client = _FakeClient(routes)
    asyncio.run(p._poll_slow(1000.0))


def _gslot(sid=0, processing=False, **kw):
    """Минимальный gufo-слот (форма живого захвата)."""
    s = {
        "id": sid, "n_ctx": 262144, "speculative": False,
        "is_processing": processing,
        "id_task": 42 if processing else -1,
        "task_id": 42 if processing else -1,
        "state": 1 if processing else 0,
        "n_prompt_tokens": 0, "n_prompt_tokens_cache": 0,
        "n_prompt_tokens_processed": 0, "prompt_ms": 0, "predicted_ms": 0,
        "draft_rounds": 0, "draft_proposed": 0, "draft_accepted": 0,
        "prompt": "", "model": "qwen3.8-flash-next",
        "next_token": [{"has_next_token": False, "has_new_line": False,
                        "n_remain": -1, "n_decoded": 0}],
    }
    s.update(kw)
    return s


# ---------------------------------------------------------------------------
# ctx-математика gufo (task 2.1, spec: Decoding slot context includes generated)
# ---------------------------------------------------------------------------
def test_gufo_ctx_math_prompt_plus_decoded():
    """Живой сценарий: prompt 67 + next_token n_decoded 269 → ctx_used 336."""
    p = _poller(dialect="gufo")
    _cycle(p, _fixture("slots_decoding.json")[0], 1000.0)
    item = p.state["slots"][0]
    assert item["n_decoded"] == 269
    assert item["ctx_used"] == 336
    assert item["ctx_pct"] == round(336 / 262144 * 100.0, 2)  # 0.13
    assert p.state["ctx"] == {"used": 336, "total": 262144}


def test_gufo_idle_slot_normalized_zero():
    """Idle-слот (живой захват): нули decoded/ctx/скоростей, нет задачи."""
    p = _poller(dialect="gufo")
    _cycle(p, _fixture("slots.json")[0], 1000.0)
    item = p.state["slots"][0]
    assert item["n_decoded"] == 0
    assert item["ctx_used"] == 0
    assert item["ctx_pct"] == 0.0
    assert item["gen_speed_tps"] == 0.0
    assert item["prompt_speed_tps"] == 0.0
    assert item["id_task"] == -1  # pass-through: активной задачи нет


def test_llamacpp_ctx_math_unchanged():
    """llamacpp: dual-build эвристика не тронута (byte-identical)."""
    p = _poller(dialect="llamacpp")
    # upstream:顶层 n_decoded → prompt + decoded
    _cycle(p, {"id": 0, "is_processing": False, "n_ctx": 1000,
               "n_prompt_tokens": 100, "n_decoded": 50}, 1000.0)
    assert p.state["slots"][0]["ctx_used"] == 150
    # custom build: без顶层 n_decoded → prompt уже включает decoded
    _cycle(p, {"id": 0, "is_processing": False, "n_ctx": 1000,
               "n_prompt_tokens": 150}, 1001.0)
    assert p.state["slots"][0]["ctx_used"] == 150


# ---------------------------------------------------------------------------
# speculative (task 2.1, design D2)
# ---------------------------------------------------------------------------
def test_gufo_speculative_true_preserved_without_params():
    """gufo:顶层 speculative=true, нет params → флаг сохранён."""
    p = _poller(dialect="gufo")
    _cycle(p, _gslot(processing=True, speculative=True), 1000.0)
    assert p.state["slots"][0]["speculative"] is True


def test_gufo_speculative_false_without_params():
    p = _poller(dialect="gufo")
    _cycle(p, _gslot(processing=True, speculative=False), 1000.0)
    assert p.state["slots"][0]["speculative"] is False


def test_params_speculative_derivation_unchanged():
    """params присутствует → прежний вывод из types (оба диалекта)."""
    for dialect in ("gufo", "llamacpp"):
        p = _poller(dialect=dialect)
        s = _gslot(processing=True, speculative=True)
        s["params"] = {"speculative": {"types": ["draft"]}}
        _cycle(p, s, 1000.0)
        assert p.state["slots"][0]["speculative"] is True
        s2 = _gslot(processing=True, speculative=True)
        s2["params"] = {"speculative": {"types": []}}
        _cycle(p, s2, 1001.0)
        assert p.state["slots"][0]["speculative"] is False


def test_llamacpp_speculative_top_level_preserved_without_params():
    """D2 latent-fix: нет params → серверный булев флаг сохранён и у llamacpp
    (преждий код затирал его False)."""
    p = _poller(dialect="llamacpp")
    _cycle(p, {"id": 0, "is_processing": False, "n_ctx": 1000,
               "n_prompt_tokens": 0, "n_decoded": 0, "speculative": True},
           1000.0)
    assert p.state["slots"][0]["speculative"] is True


# ---------------------------------------------------------------------------
# гостевые поля slot (spec: Draft counters survive to snapshot)
# ---------------------------------------------------------------------------
def test_gufo_draft_counters_pass_through():
    p = _poller(dialect="gufo")
    _cycle(p, _fixture("slots_decoding.json")[0], 1000.0)
    item = p.state["slots"][0]
    assert item["draft_rounds"] == 3
    assert item["draft_proposed"] == 11
    assert item["draft_accepted"] == 11
    assert item["n_prompt_tokens_cache"] == 0
    assert item["n_prompt_tokens_processed"] == 67
    assert item["id_task"] == 42
    assert item["task_id"] == 42
    assert item["state"] == 1
    assert item["model"] == "qwen3.8-flash-next"


# ---------------------------------------------------------------------------
# 畸形 /slots (spec: Malformed slots response tolerated — gufo)
# ---------------------------------------------------------------------------
def test_gufo_malformed_slots_counts_as_failure():
    """gufo: тело не list/не {"slots"} → упавший цикл; 3 подряд → offline."""
    p = _poller(dialect="gufo")
    _cycle(p, _gslot(), 1000.0)
    assert p.state["online"] is True
    for t in (1001.0, 1002.0, 1003.0):
        p._client = _FakeClient({"/slots": "garbage"})
        asyncio.run(p._poll_fast(t))
    assert p.state["online"] is False
    assert "llama_down" in [e["type"] for e in p.events.list()]


def test_llamacpp_malformed_slots_legacy_tolerated():
    """llamacpp: прежнее толерантное поведение — пустой список, не сбой."""
    p = _poller(dialect="llamacpp")
    _cycle(p, {"id": 0, "is_processing": False, "n_ctx": 1000,
               "n_prompt_tokens": 100, "n_decoded": 0}, 1000.0)
    assert p.state["online"] is True
    p._client = _FakeClient({"/slots": "garbage"})
    asyncio.run(p._poll_fast(1001.0))
    assert p.state["online"] is True
    assert p.state["slots"] == []


# ---------------------------------------------------------------------------
# _parse_props: modalities (task 2.2)
# ---------------------------------------------------------------------------
def test_gufo_props_object_modalities():
    """Живой props: {"vision":true,"video":false,"audio":false} → vision True
    (преждий inline-list код рендерил инвертированно)."""
    p = _poller(dialect="gufo")
    model = p._parse_props(_fixture("props.json"))
    assert model["modalities"] == {"vision": True, "video": False, "audio": False}


def test_gufo_props_list_modalities():
    p = _poller(dialect="gufo")
    model = p._parse_props({"model_path": "/m.gguf",
                            "modalities": ["text", "image"]})
    assert model["modalities"]["vision"] is True
    assert model["modalities"]["video"] is False


def test_llamacpp_props_list_modalities_unchanged():
    p = _poller(dialect="llamacpp")
    model = p._parse_props({"model_path": "/m.gguf",
                            "modalities": ["text", "image", "audio"]})
    assert model["modalities"] == {"vision": True, "video": False, "audio": True}


# ---------------------------------------------------------------------------
# /v1/models extras (task 2.3, spec: Context length from model list)
# ---------------------------------------------------------------------------
def test_gufo_slow_cycle_v1_extras():
    """context_length 262144 → n_ctx (у gufo /props его нет); owned_by; modalities."""
    p = _poller(dialect="gufo")
    _slow(p, {"/props": _fixture("props.json"),
              "/v1/models": _fixture("v1_models.json"),
              "/metrics": _Text(_fixture_text("metrics.txt"))})
    model = p.state["model"]
    assert model["n_ctx"] == 262144
    assert model["owned_by"] == "gufo"
    assert model["modalities"] == {"vision": True, "video": False, "audio": False}
    assert model["name"] == "qwen3.8-flash-next"


def test_gufo_props_n_ctx_wins_over_context_length():
    p = _poller(dialect="gufo")
    props = _fixture("props.json")
    props["n_ctx"] = 4096
    _slow(p, {"/props": props,
              "/v1/models": _fixture("v1_models.json"),
              "/metrics": _Text(_fixture_text("metrics.txt"))})
    assert p.state["model"]["n_ctx"] == 4096


def test_gufo_input_modalities_fallback_when_props_fail():
    """/props упал → modalities из architecture.input_modalities (list-форма)."""
    p = _poller(dialect="gufo")
    _slow(p, {"/props": RuntimeError("down"),
              "/v1/models": _fixture("v1_models.json"),
              "/metrics": _Text(_fixture_text("metrics.txt"))})
    model = p.state["model"]
    assert model["modalities"] == {"vision": True, "video": False, "audio": False}
    assert model["n_ctx"] == 262144


# ---------------------------------------------------------------------------
# dialect flip (task 2.4): slot-diff state переживает переключение
# ---------------------------------------------------------------------------
def test_dialect_flip_preserves_slot_states_and_speeds():
    """Временные llamacpp-циклы → set_dialect("gufo") → gufo ctx-математика
    с непрерывными (несброшенными) скоростями."""
    p = _poller(dialect="llamacpp")
    t = 1000.0
    s1 = _gslot(processing=True, n_prompt_tokens=67)
    s1["next_token"][0]["n_decoded"] = 0
    _cycle(p, s1, t)
    t += 1.0
    s2 = _gslot(processing=True, n_prompt_tokens=67)
    s2["next_token"][0]["n_decoded"] = 100
    _cycle(p, s2, t)
    t += 1.0
    assert p.state["gen_speed_tps"] == 100.0  # (100-0)/1s
    # llamacpp-эвристика для gufo-формы: prompt-only (недо-репортинг interim)
    assert p.state["slots"][0]["ctx_used"] == 67

    # детекция заключила gufo: диалект переключается, состояние — нет
    p.set_dialect("gufo")
    s3 = _gslot(processing=True, n_prompt_tokens=67)
    s3["next_token"][0]["n_decoded"] = 150
    _cycle(p, s3, t)
    assert p.state["slots"][0]["ctx_used"] == 67 + 150  # gufo-математика
    assert p.state["gen_speed_tps"] == 50.0  # (150-100)/1s — непрерывно


def test_set_dialect_idempotent_and_validates():
    p = _poller(dialect="gufo")
    p.set_dialect("gufo")
    assert p.dialect == "gufo"
    with pytest.raises(ValueError):
        p.set_dialect("vllm")


def test_ctor_rejects_unknown_dialect():
    with pytest.raises(ValueError):
        _poller(dialect="vllm")


# ---------------------------------------------------------------------------
# state / ring plumbing
# ---------------------------------------------------------------------------
def test_state_telemetry_initialized_empty():
    p = _poller(dialect="llamacpp")
    assert p.state["telemetry"] == {}


def test_poller_receives_ring():
    ring = RingBuffer(10)
    p = _poller(dialect="gufo", ring=ring)
    assert p.ring is ring


def test_llamacpp_slow_cycle_never_requests_metrics():
    """llamacpp: /metrics не запрашивается, телеметрия остаётся {}."""
    p = _poller(dialect="llamacpp")
    calls = []
    p._client = _FakeClient({"/props": {}, "/v1/models": {"data": []}},
                            calls=calls)
    asyncio.run(p._poll_slow(1000.0))
    assert not any("/metrics" in u for u in calls)
    assert p.state["telemetry"] == {}


def test_gufo_slow_cycle_requests_metrics():
    p = _poller(dialect="gufo")
    calls = []
    p._client = _FakeClient({"/props": _fixture("props.json"),
                             "/v1/models": _fixture("v1_models.json"),
                             "/metrics": _Text(_fixture_text("metrics.txt"))},
                            calls=calls)
    asyncio.run(p._poll_slow(1000.0))
    assert "/metrics" in calls
    assert "gufo" in p.state["telemetry"]