# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Basalt inference backend support** — llama-lens now monitors [basalt](https://github.com/jesdga95/basalt) servers alongside llama.cpp.
- Config field `llama.backend` (`auto` | `llamacpp` | `basalt`, default `auto`): with `auto`, the backend type is detected by probing `/health` for the `"service": "basalt"` marker (llama.cpp's `/health` has no such field). A failed probe is not cached: the interim llama.cpp poller keeps running and the monitor re-probes every `llama.slow_interval` until a definitive answer, then hot-swaps to the basalt poller at runtime.
- Config section `basalt:` — a normalized alias of `llama:` for basalt servers: same fields, `backend` fixed to `basalt`, so no `/health` probe or auto-detection is needed. Mutually exclusive with `llama:` (both present → config error); a `backend` key inside `basalt:` is rejected. `llama.backend` remains available as the explicit/legacy override.
- New `BasaltPoller` (`backend/pollers/basalt_api.py`) that reads basalt's `/slots`, `/props`, and `/v1/models` endpoints and normalizes basalt slot fields into the existing per-host state contract. `/metrics` is deliberately not polled (large payload, overlaps SSH host metrics).
- Additive payload key `backend_type` in `/api/health` host entries, the host overview snapshot `llama` dict, and portal `/api/hosts` entries.
- Backend badge in the UI showing the resolved inference backend on the portal host card and the host detail view.
- New slot metrics rendered when present in basalt `/slots` data: draft-acceptance rate (speculative decoding), cache-hit breakdown (vram / peer / cpu), and TTFT (time to first token).
- History series `ctx_used` and `mtp_acceptance` are now sourced from the basalt API for basalt hosts, so existing trend charts and the inverted-threshold MTP alert work without server logs.

### Fixed

- **Basalt prefill speed is now live and stable** — `prompt_speed_tps` on basalt hosts is derived from the chunked `/slots` `prefill_done` counter: dt accumulates between chunk changes and the rate is held between chunks (basalt advances `prefill_done` in ~47k-token jumps every ~2.4s, not smoothly, and leaves it null during the ~1.3s warmup). This eliminates the 0.0-during-prefill artifact (`prompt_ms` is null until prefill completes), the millions-on-cache-hit artifact of the old `prompt_tokens / (prompt_ms / 1000)` formula, and the 0 ↔ 47k oscillation of a naive per-poll diff. Speed is 0 when the slot is not processing or the prefill phase is over; the baseline resets on task boundary.
- **Backend auto-detection no longer sticks on a failed `/health` probe** — a transient failure at startup (server loading or briefly unreachable) used to cache the `llamacpp` fallback forever, leaving a basalt host parsed by the llama.cpp poller: model, context size and slot count visible, but all slot numbers (decoded, prompt tokens, speeds, MTP) empty. Detection now re-probes until a definitive answer and hot-swaps the poller at runtime; while detection is unresolved, `backend_type` in payloads reports the interim `"llamacpp"` instead of `null`.

### Notes

- Basalt hosts may need a per-host `thresholds.mtp` override: observed draft acceptance runs ~55–75%, while the default inverted `mtp` thresholds (warn 80 / danger 65) would false-alert. Defaults are unchanged; llama.cpp hosts keep current behavior.
- Existing `hosts.yaml` files work unchanged — `llama.backend` defaults to `auto`.
- No breaking changes: llama.cpp hosts behave exactly as before; the snapshot `llama` key and `llama_up` / `llama_down` event names are preserved.

### Prior release

- v1.2.0 (2026-09-17) — trilingual README refresh (badges, why-star, comparison table, localized portal screenshots); no code changes.