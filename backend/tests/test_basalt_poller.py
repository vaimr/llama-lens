"""TDD для BasaltPoller (backend/pollers/basalt_api.py).

Покрытие: нормализация слотов (design D3), prompt_speed — chunk-дифф
prefill_done с HOLD между чанками (design D24), контракт состояния и
жизненный цикл online/offline (D2), толерантность к форме ответа, медленный цикл
(/props + /v1/models), кольцевые серии (ctx_used / mtp_acceptance) и
проводка совокупной статистики (HostStats).

Фикстуры записаны с живого инстанса basalt 0.10.0 (http://rtx:8080/):
backend/tests/fixtures/basalt/{slots,health,props,v1_models}.json

Запуск из корня репозитория:
    python -m pytest backend/tests/test_basalt_poller.py -q
"""
import asyncio
import json
from pathlib import Path

import pytest

from backend.config import HostConfig, LlamaCfg, LogCfg, SshCfg
from backend.events import EventDetector
from backend.pollers.basalt_api import BasaltPoller
from backend.stats import HostStats
from backend.store import RingBuffer

FIXTURES = Path(__file__).parent / "fixtures" / "basalt"


# ---------------------------------------------------------------------------
# Хелперы
# ---------------------------------------------------------------------------
def _fixture(name):
    with open(FIXTURES / name, encoding="utf-8") as f:
        return json.load(f)


def _cfg():
    return HostConfig(
        id="t", name="t",
        llama=LlamaCfg(host="127.0.0.1", port=8080),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )


def _poller(stats=None, ring=None):
    return BasaltPoller(_cfg(), EventDetector(), stats, ring)


def _bslot(sid=0, processing=False, **kw):
    """Срез одного слота в форме basalt /slots (по живой фикстуре)."""
    s = {
        "id": sid,
        "n_ctx": 262144,
        "is_processing": processing,
        "state": "decoding" if processing else "idle",
        "api": "openai" if processing else None,
        "model": "m" if processing else None,
        "tok_s": 100.0 if processing else 0.0,
        "generated": 0,
        "max_tokens": 32000 if processing else None,
        "prompt_tokens": 0,
        "prefill_done": 0,
        "reused": None,
        "ttft_s": None,
        "draft_len": None,
        "ctx_used": 0,
        "drafts_offered": 0,
        "drafts_accepted": 0,
        "started": None,
        "path": None,
        "prompt_ms": None,
        "accept_pos": [],
        "accept_hist": [],
        "hit": {"vram": 0.0, "peer": 0.0, "cpu": 0.0,
                "lookups_s": 0, "peer_s": 0, "ram_s": 0},
    }
    s.update(kw)
    return s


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
    """Замена httpx.AsyncClient: маршрут URL → тело ответа или исключение."""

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


def _event_types(poller):
    return [e["type"] for e in poller.events.list()]


# ---------------------------------------------------------------------------
# 2.1 — Нормализация слотов (design D3)
# ---------------------------------------------------------------------------
def test_idle_slot_ctx_pct_from_ctx_used_and_n_ctx():
    """Idle-слот: ctx_pct считается из ctx_used/n_ctx, скорость генерации нулевая."""
    p = _poller()
    slot = _bslot(0, processing=False, ctx_used=96156, n_ctx=262144)
    p._process_slots([slot], 10.0)
    item = p.state["slots"][0]
    assert item["ctx_used"] == 96156
    assert item["ctx_pct"] == round(96156 / 262144 * 100.0, 2)
    assert item["gen_speed_tps"] == 0.0


def test_processing_slot_gen_speed_from_tok_s():
    """Processing-слот: gen_speed_tps берётся из server-reported tok_s."""
    p = _poller()
    p._process_slots([_bslot(0, processing=False)], 10.0)
    p._process_slots([_bslot(0, processing=True, tok_s=101.4)], 11.0)
    item = p.state["slots"][0]
    assert item["gen_speed_tps"] == 101.4
    assert p.state["gen_speed_tps"] == 101.4  # агрегат по processing-слотам


def test_idle_to_processing_synthesizes_incrementing_id_task():
    """Переход idle→processing синтезирует растущий per-slot id_task."""
    p = _poller()
    idle = _bslot(0, processing=False)
    proc = _bslot(0, processing=True, tok_s=50.0)
    p._process_slots([idle], 10.0)
    assert p.state["slots"][0]["id_task"] == -1  # idle → нет задачи
    p._process_slots([proc], 11.0)
    first = p.state["slots"][0]["id_task"]
    assert isinstance(first, int) and first >= 0  # синтезированный id задачи
    p._process_slots([idle], 12.0)
    assert p.state["slots"][0]["id_task"] == -1
    p._process_slots([proc], 13.0)
    second = p.state["slots"][0]["id_task"]
    assert second > first  # инкремент на каждом idle→processing


def test_malformed_slots_body_is_failed_poll_cycle():
    """Тело /slots не список и не {slots:[]}/ {default:{}} → сбойный цикл, без краша."""
    p = _poller()
    p._client = _FakeClient({"/slots": [_bslot(0)]})
    asyncio.run(p._poll_fast(10.0))
    assert p.state["online"] is True
    #畸形 тело → цикл считается упавшим (не пустым успешным)
    p._client = _FakeClient({"/slots": "not-a-slots-body"})
    asyncio.run(p._poll_fast(11.0))
    asyncio.run(p._poll_fast(12.0))
    assert p.state["online"] is True  # 2 сбоя < FAIL_OFFLINE
    asyncio.run(p._poll_fast(13.0))
    assert p.state["online"] is False  # 3-й сбой → правило офлайна
    assert "llama_down" in _event_types(p)


def test_native_extras_pass_through_unchanged():
    """basalt-нативные поля (hit, drafts_*, ttft_s, state) проходят без изменений."""
    p = _poller()
    hit = {"vram": 0.546, "peer": 0.0, "cpu": 0.454,
           "lookups_s": 89584, "peer_s": 0, "ram_s": 48639}
    slot = _bslot(0, processing=True, state="decoding", hit=hit,
                  drafts_offered=643, drafts_accepted=413, ttft_s=29.8)
    p._process_slots([slot], 10.0)
    item = p.state["slots"][0]
    assert item["hit"] == hit
    assert item["drafts_offered"] == 643
    assert item["drafts_accepted"] == 413
    assert item["ttft_s"] == 29.8
    assert item["state"] == "decoding"


def test_live_fixture_slots_normalize():
    """Smoke: живая фикстура /slots нормализуется (алиасы + нативные extras)."""
    raw = _fixture("slots.json")
    p = _poller()
    p._process_slots(raw, 10.0)
    out = p.state["slots"]
    assert len(out) == len(raw)
    for src, item in zip(raw, out):
        # алиасы нормализации
        assert item["n_decoded"] == src["generated"]
        assert item["n_prompt_tokens"] == src["prompt_tokens"]
        # нативный ctx_used сохранён, ctx_pct вычислен
        assert item["ctx_used"] == src["ctx_used"]
        if src["n_ctx"]:
            assert item["ctx_pct"] == round(src["ctx_used"] / src["n_ctx"] * 100.0, 2)
        # синтезированный id_task для processing-слотов
        if src["is_processing"]:
            assert isinstance(item["id_task"], int) and item["id_task"] >= 0
        # нативные extras без изменений
        for k in ("hit", "drafts_offered", "drafts_accepted", "ttft_s", "state"):
            assert item[k] == src[k]


# ---------------------------------------------------------------------------
# 2.1b — prompt_speed: chunk-дифф prefill_done с HOLD между чанками (design D24)
# ---------------------------------------------------------------------------
def test_prompt_speed_live_chunk_replay():
    """Реплей живого паттерна basalt 0.10.0 (raw_prefill.jsonl): prefill_done
    растёт чанками ~47616 за ~2.4s; скорость HOLD-ится в статичных окнах
    между чанками и не падает в 0."""
    p = _poller()
    # warmup ~1.3s после старта задачи: pd=null → скорость 0
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=None)], 10.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=None)], 11.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    # чанк 1: 16384 за dt≈1.3s от старта задачи (включает warmup) → ~12-13k
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=16384)], 11.3)
    r1 = p.state["slots"][0]["prompt_speed_tps"]
    assert r1 > 0.0
    # статичное окно между чанками → HOLD (ключевое отличие от v1: не 0)
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=16384)], 12.3)
    assert p.state["slots"][0]["prompt_speed_tps"] == r1
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=16384)], 13.3)
    assert p.state["slots"][0]["prompt_speed_tps"] == r1
    # чанк 2: Δ47616 за dt≈2.4s → ~19-20k (диапазон [15000, 25000])
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=64000)], 13.7)
    r2 = p.state["slots"][0]["prompt_speed_tps"]
    assert 15000.0 <= r2 <= 25000.0
    assert p.state["prompt_speed_tps"] == r2  # агрегат = max по processing-слотам
    # статичное окно → HOLD
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=64000)], 14.7)
    assert p.state["slots"][0]["prompt_speed_tps"] == r2
    # чанки 3-4: те же Δ47616 за dt≈2.4s → тот же порядок
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=111616)], 16.1)
    r3 = p.state["slots"][0]["prompt_speed_tps"]
    assert 15000.0 <= r3 <= 25000.0
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=206733, prefill_done=159232)], 18.5)
    r4 = p.state["slots"][0]["prompt_speed_tps"]
    assert 15000.0 <= r4 <= 25000.0
    # state ушёл из prefill (decode) → фаза префилла завершена → 0
    p._process_slots([_bslot(0, processing=True, state="decoding",
                             prompt_tokens=206733, prefill_done=206729)], 19.5)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    # idle → 0
    p._process_slots([_bslot(0, processing=False)], 20.5)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0


def test_prompt_speed_single_chunk_short_prefill():
    """pd уже int на первом proc-полле: база на границе, 0 до следующего роста;
    статичный счётчик не делит на dt=0."""
    p = _poller()
    # граница задачи: pd=16384 уже int → база (16384, t), скорость 0
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=20000, prefill_done=16384)], 10.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    # статичный счётчик при том же timestamp → HOLD 0, без ZeroDivisionError
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=20000, prefill_done=16384)], 10.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    # рост чанка → скорость от базы границы: (20000-16384)/2.0 = 1808.0
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=20000, prefill_done=20000)], 12.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 1808.0
    # статичное окно после роста → HOLD (не 0)
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=20000, prefill_done=20000)], 13.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 1808.0


def test_prompt_speed_zero_when_not_processing():
    """Слот не в обработке → 0 t/s (старая формула давала миллионы на кэшированных промптах)."""
    p = _poller()
    # prompt_ms=10ms + prompt_tokens=100000 → старая формула: 10 000 000 t/s
    slot = _bslot(0, processing=False, prompt_tokens=100000,
                  prompt_ms=10.0, prefill_done=100000)
    p._process_slots([slot], 10.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    assert p.state["prompt_speed_tps"] == 0.0


def test_prompt_speed_reset_on_prefill_done_decrease():
    """Уменьшение prefill_done (граница задачи) → ре-база, скорость цикла = 0."""
    p = _poller()
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=8000, prefill_done=1000)], 10.0)
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=8000, prefill_done=4000)], 11.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 3000.0
    # сброс счётчика (новая задача на том же слоте) → ре-база, скорость 0
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=8000, prefill_done=500)], 12.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    # следующий цикл — скорость от новой базы
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=8000, prefill_done=2500)], 13.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 2000.0


def test_prompt_speed_second_task_uses_own_baseline():
    """Две задачи подряд на одном слоте: вторая берёт свою базу границы,
    состояние last_change первой задачи её не загрязняет."""
    p = _poller()
    # задача 1: warmup + рост чанка
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=8000, prefill_done=None)], 10.0)
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=8000, prefill_done=4000)], 12.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 2000.0  # 4000/2.0
    p._process_slots([_bslot(0, processing=False)], 13.0)  # idle → 0
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    # задача 2: граница сбрасывает базу (pd=null → 0), старая база не используется
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=8000, prefill_done=None)], 14.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=8000, prefill_done=2000)], 15.0)
    # 2000 за 1.0s от базы задачи 2 (0, 14.0) → 2000.0
    assert p.state["slots"][0]["prompt_speed_tps"] == 2000.0


def test_prompt_speed_dt_guard_no_division_by_zero():
    """dt<=0 (одинаковый timestamp) → скорость не вычисляется, без ZeroDivisionError."""
    p = _poller()
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=1000, prefill_done=0)], 10.0)
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=1000, prefill_done=500)], 10.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0


def test_prompt_speed_ignores_prompt_ms_formula():
    """prompt_ms не участвует в расчёте: огромные prompt_tokens не дают миллионов,
    decode-фаза (state != prefill) → 0."""
    p = _poller()
    # prefill-фаза: prompt_ms=200ms + prompt_tokens=100000 → старая формула: 500 000 t/s
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=100000, prompt_ms=200.0,
                             prefill_done=None)], 10.0)
    p._process_slots([_bslot(0, processing=True, state="prefill",
                             prompt_tokens=100000, prompt_ms=200.0,
                             prefill_done=50000)], 11.0)
    r = p.state["slots"][0]["prompt_speed_tps"]
    assert 0.0 < r < 100000.0  # 50000 t/s от диффа чанка, не 500 000 от prompt_ms
    # decode-фаза: prompt_ms виден, но state != prefill → 0 (старая формула мертва)
    p._process_slots([_bslot(0, processing=True, state="decoding",
                             prompt_tokens=100000, prompt_ms=200.0,
                             prefill_done=100000)], 12.0)
    assert p.state["slots"][0]["prompt_speed_tps"] == 0.0


# ---------------------------------------------------------------------------
# 2.2 — Контракт состояния, жизненный цикл, толерантность к форме
# ---------------------------------------------------------------------------
def test_state_contract_keys():
    """Эмитируемое состояние = {online, model, slots, ctx, gen_speed_tps, prompt_speed_tps}."""
    p = _poller()
    p._process_slots([_bslot(0)], 10.0)
    assert set(p.state.keys()) == {"online", "model", "slots", "ctx",
                                   "gen_speed_tps", "prompt_speed_tps",
                                   "status", "telemetry"}
    assert set(p.state["ctx"].keys()) == {"used", "total"}
    assert p.state["status"] == {}
    assert p.state["telemetry"] == {}


def test_online_event_on_first_success():
    p = _poller()
    p._client = _FakeClient({"/slots": [_bslot(0)]})
    asyncio.run(p._poll_fast(10.0))
    assert p.state["online"] is True
    assert "llama_up" in _event_types(p)


def test_three_consecutive_failures_go_offline():
    """FAIL_OFFLINE=3 последовательных сбоев → offline + llama_down, скорости обнулены."""
    p = _poller()
    p._client = _FakeClient({"/slots": [_bslot(0, processing=True, tok_s=50.0)]})
    asyncio.run(p._poll_fast(10.0))
    assert p.state["online"] is True
    p._client = _FakeClient({"/slots": RuntimeError("connection refused")})
    asyncio.run(p._poll_fast(11.0))
    asyncio.run(p._poll_fast(12.0))
    assert p.state["online"] is True  # 2 сбоя < FAIL_OFFLINE
    asyncio.run(p._poll_fast(13.0))
    assert p.state["online"] is False
    assert p.state["gen_speed_tps"] == 0.0
    assert p.state["prompt_speed_tps"] == 0.0
    assert "llama_down" in _event_types(p)


def test_fail_count_resets_on_success():
    """Успешный цикл сбрасывает счётчик сбоя (иначе ложный offline)."""
    p = _poller()
    p._client = _FakeClient({"/slots": [_bslot(0)]})
    asyncio.run(p._poll_fast(10.0))  # online
    p._client = _FakeClient({"/slots": RuntimeError("x")})
    asyncio.run(p._poll_fast(11.0))  # сбой 1
    asyncio.run(p._poll_fast(12.0))  # сбой 2
    p._client = _FakeClient({"/slots": [_bslot(0)]})
    asyncio.run(p._poll_fast(13.0))  # успех → сброс счётчика
    p._client = _FakeClient({"/slots": RuntimeError("x")})
    asyncio.run(p._poll_fast(14.0))  # сбой 1 после сброса
    assert p.state["online"] is True
    assert "llama_down" not in _event_types(p)


def test_shape_tolerance_bare_list():
    p = _poller()
    p._client = _FakeClient({"/slots": [_bslot(0), _bslot(1)]})
    asyncio.run(p._poll_fast(10.0))
    assert len(p.state["slots"]) == 2


def test_shape_tolerance_slots_key():
    p = _poller()
    p._client = _FakeClient({"/slots": {"slots": [_bslot(0)]}})
    asyncio.run(p._poll_fast(10.0))
    assert len(p.state["slots"]) == 1


def test_shape_tolerance_default_key():
    p = _poller()
    p._client = _FakeClient({"/slots": {"default": _bslot(0)}})
    asyncio.run(p._poll_fast(10.0))
    assert len(p.state["slots"]) == 1


def test_aggregate_ctx_and_speeds():
    """ctx.used/total = max по слотам; gen_speed = max по processing-слотам."""
    p = _poller()
    slots = [
        _bslot(0, processing=True, tok_s=100.0, ctx_used=500, n_ctx=1000),
        _bslot(1, processing=False, ctx_used=300, n_ctx=2000),
    ]
    p._process_slots(slots, 10.0)
    assert p.state["ctx"]["used"] == 500
    assert p.state["ctx"]["total"] == 2000
    assert p.state["gen_speed_tps"] == 100.0


# ---------------------------------------------------------------------------
# 2.3 — Медленный цикл: /props + /v1/models → модель + model_change
# ---------------------------------------------------------------------------
def test_parse_props_populates_model_descriptor():
    props = _fixture("props.json")
    p = _poller()
    model = p._parse_props(props)
    assert model["name"] == props["model_alias"]
    assert model["path"] == props["model_path"]
    assert model["total_slots"] == props["total_slots"]
    assert model["build_info"] == props["build_info"]
    assert model["capabilities"] == props["basalt"]["capabilities"]
    # props.modalities — dict {"vision": true, "video": true} → нормализованный вид
    assert model["modalities"] == {"vision": True, "video": True, "audio": False}


def test_parse_v1_model_n_ctx_from_meta():
    p = _poller()
    m = {"meta": {"n_ctx": 4096}, "context_length": 8192, "owned_by": "basalt"}
    model = p._parse_v1_model(m)
    assert model["n_ctx"] == 4096  # meta.n_ctx приоритетнее context_length
    assert model["owned_by"] == "basalt"


def test_parse_v1_model_n_ctx_fallback_context_length():
    p = _poller()
    m = {"context_length": 8192, "owned_by": "basalt"}
    model = p._parse_v1_model(m)
    assert model["n_ctx"] == 8192


def test_parse_v1_model_modalities_from_architecture():
    p = _poller()
    m = {"architecture": {"input_modalities": ["text", "image", "video"]}}
    model = p._parse_v1_model(m)
    assert model["modalities"] == {"vision": True, "video": True, "audio": False}


def test_slow_cycle_merges_props_and_v1():
    p = _poller()
    p._client = _FakeClient({
        "/props": {"model_path": "/models/a.gguf", "model_alias": "a",
                   "modalities": {"vision": True}, "basalt": {"capabilities": ["c1"]}},
        "/v1/models": {"data": [{"meta": {"n_ctx": 2048}, "owned_by": "basalt"}]},
    })
    asyncio.run(p._poll_slow(10.0))
    model = p.state["model"]
    assert model["name"] == "a"
    assert model["path"] == "/models/a.gguf"
    assert model["n_ctx"] == 2048
    assert model["capabilities"] == ["c1"]
    assert model["owned_by"] == "basalt"


def test_model_change_event_on_path_change():
    p = _poller()
    p._client = _FakeClient({
        "/props": {"model_path": "/models/a.gguf", "model_alias": "a"},
        "/v1/models": {"data": []},
    })
    asyncio.run(p._poll_slow(10.0))
    assert "model_change" not in _event_types(p)  # первый путь → базовая линия
    p._client = _FakeClient({
        "/props": {"model_path": "/models/b.gguf", "model_alias": "b"},
        "/v1/models": {"data": []},
    })
    asyncio.run(p._poll_slow(11.0))
    assert "model_change" in _event_types(p)


def test_slow_cycle_tolerates_endpoint_failure():
    p = _poller()
    p._client = _FakeClient({
        "/props": RuntimeError("boom"),
        "/v1/models": {"data": [{"meta": {"n_ctx": 4096}, "owned_by": "basalt"}]},
    })
    asyncio.run(p._poll_slow(10.0))
    model = p.state["model"]
    assert model["n_ctx"] == 4096
    assert model["owned_by"] == "basalt"


def test_slow_cycle_parses_live_fixtures():
    props = _fixture("props.json")
    v1 = _fixture("v1_models.json")
    p = _poller()
    p._client = _FakeClient({"/props": props, "/v1/models": v1})
    asyncio.run(p._poll_slow(10.0))
    model = p.state["model"]
    assert model["name"] == props["model_alias"]
    assert model["path"] == props["model_path"]
    assert model["n_ctx"] == v1["data"][0]["meta"]["n_ctx"]
    assert model["capabilities"] == props["basalt"]["capabilities"]
    assert model["modalities"]["vision"] is True


# ---------------------------------------------------------------------------
# 2.4 — Кольцевые серии: ctx_used + mtp_acceptance (design D4)
# ---------------------------------------------------------------------------
def test_ctx_used_pushed_each_cycle():
    ring = RingBuffer(100)
    p = _poller(ring=ring)
    p._process_slots([_bslot(0, ctx_used=1000, n_ctx=2048)], 10.0)
    p._process_slots([_bslot(0, ctx_used=2000, n_ctx=2048)], 11.0)
    assert [v for _, v in ring.get("ctx_used")] == [1000, 2000]


def test_mtp_acceptance_max_over_processing_slots():
    ring = RingBuffer(100)
    p = _poller(ring=ring)
    slots = [
        _bslot(0, processing=True, drafts_offered=100, drafts_accepted=50),
        _bslot(1, processing=True, drafts_offered=100, drafts_accepted=80),
    ]
    p._process_slots(slots, 10.0)
    pts = ring.get("mtp_acceptance")
    assert len(pts) == 1
    assert pts[0][1] == pytest.approx(0.8)


def test_no_mtp_push_when_no_drafts_offered():
    ring = RingBuffer(100)
    p = _poller(ring=ring)
    p._process_slots([_bslot(0, processing=True, drafts_offered=0, drafts_accepted=0)], 10.0)
    assert ring.get("mtp_acceptance") == []


def test_mtp_acceptance_is_fraction_not_percent():
    # Кольцевая серия хранит долю (0-1): фронтенд (HostDetailView.vue *100),
    # alerts.py (*100) и events.py (*100) переводят в проценты при отображении.
    ring = RingBuffer(100)
    p = _poller(ring=ring)
    p._process_slots([_bslot(0, processing=True, drafts_offered=200, drafts_accepted=150)], 10.0)
    pts = ring.get("mtp_acceptance")
    assert pts[0][1] == pytest.approx(0.75)
    assert pts[0][1] < 1.0


def test_mtp_ignores_idle_slot_drafts():
    ring = RingBuffer(100)
    p = _poller(ring=ring)
    slots = [
        _bslot(0, processing=True, drafts_offered=100, drafts_accepted=60),
        _bslot(1, processing=False, drafts_offered=1000, drafts_accepted=999),
    ]
    p._process_slots(slots, 10.0)
    pts = ring.get("mtp_acceptance")
    assert pts[0][1] == pytest.approx(0.6)


# ---------------------------------------------------------------------------
# 2.5 — Проводка совокупной статистики (HostStats через синтезированный id_task)
# ---------------------------------------------------------------------------
def test_request_counted_on_idle_processing_idle():
    stats = HostStats("t")
    p = _poller(stats=stats)
    p._process_slots([_bslot(0, processing=False, prompt_tokens=0, generated=0, ctx_used=100)], 10.0)
    assert stats.requests == 0
    p._process_slots([_bslot(0, processing=True, prompt_tokens=200, generated=0,
                             reused=50, tok_s=100.0, ctx_used=250)], 11.0)
    assert stats.requests == 1
    p._process_slots([_bslot(0, processing=True, prompt_tokens=200, generated=30,
                             reused=50, tok_s=100.0, ctx_used=280)], 12.0)
    p._process_slots([_bslot(0, processing=False, prompt_tokens=0, generated=0, ctx_used=280)], 13.0)
    assert stats.requests == 1
    assert stats.generated_tokens == 30
    # processed = prompt - reused (пересчёт); cached = reused (из KV-кэша)
    assert stats.processed_tokens == 150
    assert stats.cached_tokens == 50


def test_generated_tokens_accumulate_by_delta():
    stats = HostStats("t")
    p = _poller(stats=stats)
    p._process_slots([_bslot(0, processing=True, prompt_tokens=100, generated=10,
                             reused=None, tok_s=50.0)], 10.0)
    assert stats.generated_tokens == 10
    p._process_slots([_bslot(0, processing=True, prompt_tokens=100, generated=25,
                             reused=None, tok_s=50.0)], 11.0)
    assert stats.generated_tokens == 25


def test_cached_zero_when_reused_unavailable():
    stats = HostStats("t")
    p = _poller(stats=stats)
    p._process_slots([_bslot(0, processing=True, prompt_tokens=200, generated=10,
                             reused=None, tok_s=100.0)], 10.0)
    p._process_slots([_bslot(0, processing=False, prompt_tokens=0, generated=0)], 11.0)
    assert stats.processed_tokens == 200
    assert stats.cached_tokens == 0


def test_two_sequential_requests_counted():
    stats = HostStats("t")
    p = _poller(stats=stats)
    p._process_slots([_bslot(0, processing=True, prompt_tokens=100, generated=5,
                             reused=None, tok_s=50.0)], 10.0)
    p._process_slots([_bslot(0, processing=False, prompt_tokens=0, generated=0)], 11.0)
    p._process_slots([_bslot(0, processing=True, prompt_tokens=200, generated=7,
                             reused=None, tok_s=50.0)], 12.0)
    p._process_slots([_bslot(0, processing=False, prompt_tokens=0, generated=0)], 13.0)
    assert stats.requests == 2
    assert stats.generated_tokens == 12