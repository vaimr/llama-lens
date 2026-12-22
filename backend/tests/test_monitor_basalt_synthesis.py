"""TDD для синтеза log-снапшота из API-данных basalt (задача 3.3, design D5/D13).

basalt не ведёт журнал llama-server → LogPoller недоступен, а карточка задачи
на фронтенде гейтится по log.available. Монитор синтезирует log-совместимый
словарь из /slots, чтобы карточка показывала фазу/прогресс из API.

Покрытие:
- available=True для basalt (карточка рендерит API-данные);
- state: phase (decoding/prompt_processing/idle), task_id, n_decoded,
  tg_tps/tg_3s_tps ← tok_s, prompt_progress/prompt_speed/prompt_total/elapsed,
  started_at; фолбэк по неизвестному state (prefill_done vs prompt_tokens);
- mtp.acceptance — доля 0–1 из ring (D13), accepted/generated/mean_len = None;
- alerts: ctx (pct) и mtp (inverted) срабатывают, alerts.py не тронут;
- ctx_used пушится один раз за цикл (D4): poller пушит, tick пропускает для
  basalt online; offline tick пишет None (разрыв); llamacpp не тронут;
- синтез не мутирует log_poller.state.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_monitor_basalt_synthesis.py -q
"""
import asyncio

from backend.config import (GlobalConfig, HostConfig, LlamaCfg, LogCfg,
                            SshCfg, merge_thresholds)
from backend.monitor import HostMonitor


# ---------------------------------------------------------------------------
# Хелперы
# ---------------------------------------------------------------------------
def _cfg(backend="basalt"):
    return HostConfig(
        id="t", name="t",
        llama=LlamaCfg(host="127.0.0.1", port=8080, backend=backend),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
        thresholds=merge_thresholds(None, None),  # дефолты ctx/mtp
    )


def _monitor(backend="basalt"):
    return HostMonitor(_cfg(backend=backend), GlobalConfig())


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


def _bslot(sid=0, state="decoding", processing=True, **kw):
    """Синтетический слот basalt (нативные поля + то, что читает синтез)."""
    s = {
        "id": sid, "n_ctx": 1000, "is_processing": processing, "state": state,
        "tok_s": 50.0, "generated": 100, "prompt_tokens": 200,
        "prefill_done": 200, "ctx_used": 300, "drafts_offered": 100,
        "drafts_accepted": 70, "started": 900.0, "prompt_ms": 2000.0,
        "reused": None,
    }
    s.update(kw)
    return s


def _poll(m, slots, now=1000.0):
    """Один цикл fast-poll с заданными слотами."""
    m.llama._client = _FakeClient({"/slots": slots})
    asyncio.run(m.llama._poll_fast(now))


def _log(m):
    return m.snapshot()["llama"]["log"]


# ---------------------------------------------------------------------------
# available + фаза decoding
# ---------------------------------------------------------------------------
def test_basalt_log_available_true():
    """basalt: синтез ставит available=True — карточка рендерит API-данные."""
    m = _monitor()
    _poll(m, [_bslot(state="decoding")])
    assert _log(m)["available"] is True


def test_basalt_state_decoding():
    m = _monitor()
    _poll(m, [_bslot(state="decoding", generated=812, tok_s=74.0)])
    st = _log(m)["state"]
    assert st["phase"] == "decoding"
    assert st["n_decoded"] == 812
    assert st["tg_tps"] == 74.0
    assert st["tg_3s_tps"] == 74.0
    assert st["task_id"] is not None and st["task_id"] > 0  # синтезированный id_task
    assert st["started_at"] == 900.0


def test_basalt_state_idle():
    """Все слоты idle → phase=idle, скорости/задача обнулены."""
    m = _monitor()
    _poll(m, [_bslot(state="idle", processing=False)])
    st = _log(m)["state"]
    assert st["phase"] == "idle"
    assert st["task_id"] is None
    assert st["tg_tps"] is None
    assert st["tg_3s_tps"] is None
    assert st["n_decoded"] == 0


# ---------------------------------------------------------------------------
# фаза prompt_processing
# ---------------------------------------------------------------------------
def test_basalt_state_prompt_processing():
    m = _monitor()
    _poll(m, [_bslot(state="prefill", prompt_ms=None, prefill_done=100,
                     prompt_tokens=200)])
    st = _log(m)["state"]
    assert st["phase"] == "prompt_processing"
    assert st["prompt_total_tokens"] == 200
    assert st["prompt_progress"] == 0.5  # prefill_done / prompt_tokens
    assert st["prompt_elapsed_s"] is None  # prompt_ms отсутствует


def test_basalt_prompt_elapsed_from_prompt_ms():
    m = _monitor()
    _poll(m, [_bslot(state="prefill", prompt_ms=2500.0)])
    st = _log(m)["state"]
    assert st["prompt_elapsed_s"] == 2.5  # prompt_ms / 1000


# ---------------------------------------------------------------------------
# фолбэк по неизвестному state (prefill_done vs prompt_tokens)
# ---------------------------------------------------------------------------
def test_basalt_unknown_state_falls_back_to_prompt_processing():
    m = _monitor()
    _poll(m, [_bslot(state="weird", prefill_done=100, prompt_tokens=200)])
    assert _log(m)["state"]["phase"] == "prompt_processing"


def test_basalt_unknown_state_falls_back_to_decoding():
    m = _monitor()
    _poll(m, [_bslot(state="weird", prefill_done=300, prompt_tokens=200)])
    assert _log(m)["state"]["phase"] == "decoding"


# ---------------------------------------------------------------------------
# MTP: доля 0–1 из ring (D13)
# ---------------------------------------------------------------------------
def test_basalt_mtp_acceptance_is_fraction():
    m = _monitor()
    _poll(m, [_bslot(state="decoding", drafts_offered=100, drafts_accepted=55)])
    mtp = _log(m)["mtp"]
    assert mtp["acceptance"] == 0.55  # доля, не проценты (D13)
    assert mtp["accepted"] is None
    assert mtp["generated"] is None
    assert mtp["mean_len"] is None


def test_basalt_mtp_none_without_drafts():
    """Нет draft-данных → acceptance None (карточка не рисует gauge)."""
    m = _monitor()
    _poll(m, [_bslot(state="decoding", drafts_offered=None, drafts_accepted=None)])
    assert _log(m)["mtp"]["acceptance"] is None


# ---------------------------------------------------------------------------
# alerts: ctx + mtp срабатывают из синтезированных данных (alerts.py не тронут)
# ---------------------------------------------------------------------------
def test_basalt_alerts_ctx_and_mtp_fire():
    m = _monitor()
    _poll(m, [_bslot(state="decoding", ctx_used=850, n_ctx=1000,
                     drafts_offered=100, drafts_accepted=70)])
    alerts = {a["metric"]: a for a in m.snapshot()["alerts"]}
    assert alerts["ctx"]["level"] == "warn"  # 85% >= 80, < 90
    assert alerts["ctx"]["value"] == 85.0
    assert alerts["mtp"]["level"] == "warn"  # 70% < 80 (inverted), >= 65
    assert alerts["mtp"]["value"] == 70.0


def test_basalt_ctx_pct_and_remaining_from_api():
    """Контекст: pct/remaining считаются из API (существующий merge не сломан)."""
    m = _monitor()
    _poll(m, [_bslot(state="decoding", ctx_used=300, n_ctx=1000)])
    ctx = _log(m)["context"]
    assert ctx["used"] == 300
    assert ctx["total"] == 1000
    assert ctx["pct"] == 30.0
    assert ctx["remaining"] == 700


# ---------------------------------------------------------------------------
# синтез не мутирует log_poller.state
# ---------------------------------------------------------------------------
def test_basalt_synthesis_does_not_mutate_log_poller_state():
    m = _monitor()
    _poll(m, [_bslot(state="decoding", drafts_offered=100, drafts_accepted=55)])
    m.snapshot()
    raw = m.log_poller.state
    assert raw["available"] is False
    assert raw["state"]["phase"] == "idle"
    assert raw["mtp"]["acceptance"] is None


def test_llamacpp_log_untouched():
    """llamacpp: синтез не применяется — log остаётся сырым LogPoller."""
    m = _monitor(backend="llamacpp")
    log = _log(m)
    assert log["available"] is False
    assert log["state"]["phase"] == "idle"


# ---------------------------------------------------------------------------
# ctx_used: один пуш за цикл (D4) — poller пушит, tick пропускает (basalt online)
# ---------------------------------------------------------------------------
def test_basalt_online_ctx_single_push():
    m = _monitor()
    _poll(m, [_bslot(state="decoding", ctx_used=850)], now=1000.0)
    m._tick_once(1001.0)  # tick НЕ должен пушить ctx_used для basalt online
    pts = m.ring_llama.get("ctx_used")
    assert len(pts) == 1  # только от poller
    assert pts[0][1] == 850


def test_basalt_tick_still_pushes_speeds():
    """tick пропускает только ctx; gen/prompt speed пушит как обычно."""
    m = _monitor()
    _poll(m, [_bslot(state="decoding", tok_s=74.0)], now=1000.0)
    m._tick_once(1001.0)
    assert m.ring_llama.get("gen_speed")  # есть точки
    assert m.ring_llama.get("prompt_speed")


def test_basalt_offline_tick_pushes_none_gap():
    """basalt offline: tick пишет None в ctx_used (разрыв на графике)."""
    m = _monitor()
    # не поллим → online=False
    m._tick_once(1000.0)
    pts = m.ring_llama.get("ctx_used")
    assert pts == [(1000.0, None)]


def test_llamacpp_tick_pushes_ctx():
    """llamacpp: tick пушит ctx_used как прежде (поведение не тронуто)."""
    m = _monitor(backend="llamacpp")
    m.llama.state["online"] = True
    m.llama.state["ctx"] = {"used": 500, "total": 1000}
    m._tick_once(1000.0)
    assert m.ring_llama.get("ctx_used") == [(1000.0, 500)]