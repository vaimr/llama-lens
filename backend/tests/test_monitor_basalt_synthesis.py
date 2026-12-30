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

gufo (add-gufo-support, design D10): тот же синтез из gufo-слотов —
phase prompt_processing/decoding/idle, id_task, нормализованный decoded,
дифференциальная tg_tps, prompt-прогресс; additive-маркер "synthesized";
приоритет распознанных строк журнала; tick пушит ctx_used (gate — basalt);
mtp fire/recover через alerts.py на синтезированном значении из ring.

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
    def __init__(self, payload, status=200, text=None):
        self._payload = payload
        self.status_code = status
        self.text = text

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP %d" % self.status_code)

    def json(self):
        return self._payload


class _Text:
    """Маркер route-значения: текстовое тело (gufo /metrics)."""

    def __init__(self, text):
        self.text = text


class _FakeClient:
    def __init__(self, routes):
        self.routes = dict(routes)

    async def get(self, url):
        r = self.routes.get(url)
        if isinstance(r, BaseException):
            raise r
        if r is None:
            raise RuntimeError("no fake route for %s" % url)
        if isinstance(r, _Text):
            return _FakeResp(None, text=r.text)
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


# ---------------------------------------------------------------------------
# gufo: синтез live-state из API (add-gufo-support, design D10, task 4.1)
# ---------------------------------------------------------------------------
def _gslot(sid=0, processing=True, decoded=100, prompt=200, processed=200,
           prompt_ms=0.0, task_id=42, n_ctx=1000, **kw):
    """Синтетический слот в форме gufo /slots (живой захват 0.45.0)."""
    s = {
        "id": sid, "n_ctx": n_ctx, "speculative": False,
        "is_processing": processing,
        "id_task": task_id if processing else -1,
        "task_id": task_id if processing else -1,
        "state": 1 if processing else 0,
        "n_prompt_tokens": prompt, "n_prompt_tokens_cache": 0,
        "n_prompt_tokens_processed": processed, "prompt_ms": prompt_ms,
        "predicted_ms": 0, "draft_rounds": 0, "draft_proposed": 0,
        "draft_accepted": 0, "prompt": "", "model": "qwen3.8-flash-next",
        "next_token": [{"has_next_token": False, "has_new_line": False,
                        "n_remain": -1, "n_decoded": decoded}],
    }
    s.update(kw)
    return s


def _metrics_body(proposed, accepted):
    return ("llamacpp:spec_decode_num_draft_tokens_total %d\n"
            "llamacpp:spec_decode_num_accepted_tokens_total %d\n"
            % (proposed, accepted))


def _slow(m, metrics_text, now=1000.0):
    """Один gufo slow-цикл: /props + /v1/models пусты, /metrics — тело."""
    m.llama._client = _FakeClient({"/props": {}, "/v1/models": {"data": []},
                                   "/metrics": _Text(metrics_text)})
    asyncio.run(m.llama._poll_slow(now))


def test_gufo_log_available_and_synthesized_marker():
    """gufo без распознанных строк журнала: available=True + additive
    маркер synthesized=True (dataSourceKind фронтенда)."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot()], now=1000.0)
    log = _log(m)
    assert log["available"] is True
    assert log["synthesized"] is True


def test_gufo_state_decoding():
    """Декодирующий слот: phase=decoding, n_decoded из нормализованного
    счётчика, tg_tps — дифференциальная скорость поллера, task_id — id_task."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot(decoded=100)], now=1000.0)
    _poll(m, [_gslot(decoded=150)], now=1001.0)
    st = _log(m)["state"]
    assert st["phase"] == "decoding"
    assert st["n_decoded"] == 150
    assert st["tg_tps"] == 50.0   # (150-100)/1s — скорость поллера
    assert st["tg_3s_tps"] == 50.0
    assert st["task_id"] == 42    # серверный id_task


def test_gufo_state_prompt_processing():
    """processed < prompt → prompt_processing: прогресс/скорость/итого/elapsed."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot(prompt=200, processed=100, prompt_ms=2500.0)],
          now=1000.0)
    st = _log(m)["state"]
    assert st["phase"] == "prompt_processing"
    assert st["prompt_progress"] == 0.5
    assert st["prompt_total_tokens"] == 200
    assert st["prompt_elapsed_s"] == 2.5  # prompt_ms / 1000
    assert st["task_id"] == 42


def test_gufo_state_idle_zeros_no_stale_values():
    """Нет активного слота → idle-нули, без устаревших значений задачи."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot(processing=True, decoded=100)], now=1000.0)
    _poll(m, [_gslot(processing=False, decoded=0, prompt=0, processed=0)],
          now=1001.0)
    st = _log(m)["state"]
    assert st["phase"] == "idle"
    assert st["task_id"] is None
    assert st["n_decoded"] == 0
    assert st["tg_tps"] is None
    assert st["tg_3s_tps"] is None


def test_gufo_log_priority_when_lines_recognized():
    """Распознанные строки журнала приоритетны: live log-state → синтез
    НЕ применяется (spec: Recognized lines take over)."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot()], now=1000.0)
    m.log_poller.state["available"] = True
    m.log_poller.state["state"]["phase"] = "decoding"
    m.log_poller.state["state"]["tg_3s_tps"] = 12.0
    log = _log(m)
    assert "synthesized" not in log  # источник — журнал, не синтез
    assert log["state"]["phase"] == "decoding"
    assert log["state"]["tg_3s_tps"] == 12.0  # значение журнала, не API


def test_gufo_speed_source_api_when_synthesized():
    """Честная маркировка источника: без распознанных строк — "api"."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot(decoded=100)], now=1000.0)
    _poll(m, [_gslot(decoded=150)], now=1001.0)
    snap = m.snapshot()
    assert snap["llama"]["speed_source"] == "api"
    assert snap["llama"]["log"]["synthesized"] is True


def test_gufo_synthesis_does_not_mutate_log_poller_state():
    m = _monitor(backend="gufo")
    _poll(m, [_gslot()], now=1000.0)
    m.snapshot()
    raw = m.log_poller.state
    assert raw["available"] is False
    assert raw["state"]["phase"] == "idle"
    assert "synthesized" not in raw


def test_gufo_mtp_acceptance_from_ring():
    """mtp-блок синтезированного log: доля 0–1 из ring (пуш поллера из
    /metrics-дельт), accepted/generated/mean_len = None."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot()], now=1000.0)
    _slow(m, _metrics_body(100, 70), now=1000.0)   # база
    _slow(m, _metrics_body(200, 140), now=1030.0)  # дельта 70/100 = 0.7
    mtp = _log(m)["mtp"]
    assert mtp["acceptance"] == 0.7
    assert mtp["accepted"] is None
    assert mtp["generated"] is None
    assert mtp["mean_len"] is None


def test_gufo_alerts_mtp_fire_and_recover():
    """Инвертная проверка mtp (alerts.py не тронут) на синтезированном
    значении: 70% → warn; 90% → восстановление."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot()], now=1000.0)
    _slow(m, _metrics_body(100, 70), now=1000.0)
    _slow(m, _metrics_body(200, 140), now=1030.0)  # acceptance 0.70
    m._tick_once(1031.0)  # продакшн-цикл: снапшот пересобирается каждый tick
    alerts = {a["metric"]: a for a in m.snapshot()["alerts"]}
    assert alerts["mtp"]["level"] == "warn"  # 70% <= 80 (inverted), >= 65
    assert alerts["mtp"]["value"] == 70.0
    # восстановление: дельта 90/100 = 0.90 → 90% > 80 → алерта нет
    _slow(m, _metrics_body(300, 230), now=1060.0)
    m._tick_once(1061.0)
    alerts = {a["metric"]: a for a in m.snapshot()["alerts"]}
    assert "mtp" not in alerts


def test_gufo_tick_pushes_ctx():
    """gufo: tick пушит ctx_used как llamacpp (gate — только basalt)."""
    m = _monitor(backend="gufo")
    _poll(m, [_gslot(prompt=300, processed=300, decoded=200)], now=1000.0)
    m._tick_once(1001.0)
    # ctx_used gufo-математики: 300 prompt + 200 decoded = 500
    assert m.ring_llama.get("ctx_used") == [(1001.0, 500)]