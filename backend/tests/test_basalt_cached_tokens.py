"""TDD для нормализации cached-токенов basalt (unified-dashboard-design, 1.2).

Basalt отдаёт `reused` (токены промпта из KV-кэша). Контракт:
- n_prompt_tokens_cache ← reused (если поле присутствует);
- n_prompt_tokens_processed ← prompt_tokens - reused (не меньше 0);
- reused отсутствует/null → кэш неизвестен (None), processed = prompt_tokens.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_basalt_cached_tokens.py -q
"""
from backend.config import HostConfig, LlamaCfg, LogCfg, SshCfg
from backend.events import EventDetector
from backend.pollers.basalt_api import BasaltPoller


def _cfg():
    return HostConfig(
        id="t", name="t",
        llama=LlamaCfg(host="127.0.0.1", port=8080),
        ssh=SshCfg(host="127.0.0.1"),
        log=LogCfg(),
    )


def _slot(**kw):
    s = {
        "id": 0, "n_ctx": 4096, "is_processing": True, "state": "decoding",
        "tok_s": 50.0, "generated": 10, "prompt_tokens": 0, "reused": None,
        "prefill_done": 0, "ctx_used": 0,
    }
    s.update(kw)
    return s


def test_cached_prefix_reported_from_reused():
    p = BasaltPoller(_cfg(), EventDetector())
    p._process_slots([_slot(prompt_tokens=1000, reused=400)], 10.0)
    slot = p.state["slots"][0]
    assert slot["n_prompt_tokens_cache"] == 400
    assert slot["n_prompt_tokens_processed"] == 600


def test_reused_unavailable_reports_unknown_cache_and_full_processed():
    p = BasaltPoller(_cfg(), EventDetector())
    p._process_slots([_slot(prompt_tokens=800, reused=None)], 10.0)
    slot = p.state["slots"][0]
    assert slot["n_prompt_tokens_cache"] is None
    assert slot["n_prompt_tokens_processed"] == 800


def test_reused_zero_is_known_zero_cache_not_unknown():
    p = BasaltPoller(_cfg(), EventDetector())
    p._process_slots([_slot(prompt_tokens=500, reused=0)], 10.0)
    slot = p.state["slots"][0]
    assert slot["n_prompt_tokens_cache"] == 0
    assert slot["n_prompt_tokens_processed"] == 500


def test_reused_above_prompt_clamps_cache():
    p = BasaltPoller(_cfg(), EventDetector())
    p._process_slots([_slot(prompt_tokens=300, reused=500)], 10.0)
    slot = p.state["slots"][0]
    assert slot["n_prompt_tokens_cache"] == 300
    assert slot["n_prompt_tokens_processed"] == 0
