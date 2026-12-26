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
- **Unified dashboard presentation layer** (`openspec/changes/unified-dashboard-design`) — ten data-driven elements ported from the basalt dashboard catalog and shared across both backends:
  - Hero speed qualifier chips (aggregation window + slot scope) and theme-token heat coloring of the live speed figures, normalized against per-host session-best speeds now exposed in the overview as additive `session_best_gen_tps` / `session_best_prompt_tps` keys.
  - Hand-rolled 60s SVG micro-charts under the hero speed figures with a hover readout (sample value + age), memoized per sample timestamp so 1Hz snapshots do not re-render unchanged points.
  - Slot context composition stacked bar (cached / freshly-read / generated) with unknown segments hidden — never zero-filled; baseline exposed `n_prompt_tokens_cache` normalized from basalt `reused` (absent when `reused` is null).
  - Presence-gated speculative-decoding detail in the slot table: acceptance-position histogram (`accept_pos`), acceptance history (`accept_hist`) and tokens-per-step (`1 + draft_len × acceptance`); llama.cpp aggregate MTP gauge unchanged.
  - Host detail footer strip with a newest-event ticker (click focuses the event stream) and session totals from additive `stats` overview keys (`requests`, `processed_tokens`, `generated_tokens`); additive `push_interval` exposes the aggregation window.
  - Detail-view keyboard layer: `j`/`k` navigates event-stream lines; hints chip shown; shortcuts ignored while an input/textarea/contenteditable has focus.
  - Clipboard copy controls for model path, request/task id, with `navigator.clipboard.writeText` → hidden textarea + `execCommand('copy')` fallback and localized copied feedback.
  - Locale-parity check (`npm run check:locales`) and vitest/jsdom frontend test setup (`npm test`).

- **Basalt telemetry enrichment** (`openspec/changes/basalt-telemetry-enrichment`) — the basalt slow polling cycle now also reads `/v1/status` and `/metrics` JSON (independently, failures isolated) and curates compact dashboard subsets: engine/uptime/load progress, context ceilings, concurrency, vision/structured-output/dialects, authoritative session totals/best records, live KV and queue, recent requests (capped), decode pause causes, and conversation-cache stats. Bulky or SSH-duplicating sections (`hardware`, `history`, `experts_map`, `engine`, `machine`, `vram`, `models`, `last_timings`) are stripped before storage. `/v1/models` parsing now enriches the model descriptor with status, asleep, source, reasoning efforts, KV metadata and basalt slot/GPU info. These appear additively in the overview as `llama.status` and `llama.telemetry` (empty objects for llama.cpp — existing payload shape unchanged) and render in a new host-detail `Engine & Telemetry` section with hide-when-absent blocks, plus new capability rows on the model card (all strings localized in en/ru/zh).

- **Host-detail design borrowings** (`openspec/changes/detail-design-borrowings`) — eight presentation borrowings from the live basalt dashboard are now shared across llama.cpp and basalt hosts without backend payload changes: dominant tabular hero figures with thinner labels and reduced token-derived glow; sticky section tabs with thin active underlines, horizontal mobile scrolling, data-driven counters and numbered keyboard navigation; a compact last-request summary under the hero values (telemetry request first, llama.cpp log-prefill fallback, hidden when absent); a request master-detail explorer with search, `All / Active / Errors` filters and field-gated metadata for timings, prompt/cache/read values, decode rate, TTFT and draft stats; an expanded footer keyboard legend plus a help overlay (`j`/`k`, numbered tabs, `c` copy, `?` help, `Esc` close); restrained accent/hairline tokens and reduced secondary glow while preserving the 9-theme cascade; responsive hero/tab/request/footer/top-bar layout that collapses and wraps cleanly on narrow screens (top bar hides secondary badges below 720px; slot and task grids shrink past their old fixed minimums); and explicit queue-empty messaging only when the API reports queue state, with absent queue data still hidden rather than fabricated.

### Fixed

- **AMD GPU telemetry crashed the GPU panel** — on hosts where `amd-smi` reports power as `{"value": 115, "unit": "W"}` (vendor-shaped dict), `ssh_host.py` passed the dict through untouched and `GpuPanel`'s `power_w.toFixed()` threw, blanking the whole GPU card (top-bar chip showed `NaNW`). The poller now coerces `power_w` through `_safe_num` (which unwraps `{value, unit}`), and the frontend defensively normalizes it: a shared `asNum()` helper in `utils.js` is used by `GpuPanel`, `TopBar` and the host-detail stats, so any future vendor-shaped field renders as a value or `—` instead of crashing the subtree.
- **Hero sparkline hover "jumped" and flickered** — the hover readout was an extra row inserted between the sparkline and the footer, growing the card and sliding the sparkline out from under the pointer (oscillating hover on/off). The card now keeps one fixed-height readout line whose text simply switches between the 60s stats and the hovered sample.
- **GPU section header rendered with no GPUs** — the section is now fully hidden when the host reports no GPU (previously it showed a lone header/placeholder when SSH was down or the machine has no GPU).
- **Generation-speed bar reddened at high values** — the green→amber→red threshold ramp is for "higher is worse" metrics; speed got the wrong semantics (and a fixed 0–500 scale read as danger at 470 t/s). Speed bars now use a single accent color (`bar-tone="solid"`), and the scale max stays dynamic: it is derived from the 60s window peak (`niceMax(peak × 1.1)`) so the boundary moves with each host's real speed range.

- **Basalt prefill speed is now live and stable** — `prompt_speed_tps` on basalt hosts is derived from the chunked `/slots` `prefill_done` counter: dt accumulates between chunk changes and the rate is held between chunks (basalt advances `prefill_done` in ~47k-token jumps every ~2.4s, not smoothly, and leaves it null during the ~1.3s warmup). This eliminates the 0.0-during-prefill artifact (`prompt_ms` is null until prefill completes), the millions-on-cache-hit artifact of the old `prompt_tokens / (prompt_ms / 1000)` formula, and the 0 ↔ 47k oscillation of a naive per-poll diff. Speed is 0 when the slot is not processing or the prefill phase is over; the baseline resets on task boundary.
- **Data-source badge no longer unconditionally says "Log Live"** — `LlamaStateCard` now derives the label from log availability, backend type and source: log stream → "Log Live", basalt API-synthesized → "API", llama.cpp slot-diff fallback → "Fallback" (fixes finding D16).
- **Basalt cached-token count no longer reads as zero when `reused` is unavailable** — the new `n_prompt_tokens_cache` slot field is `None` when `reused` is null/absent (segment hidden) instead of reporting a fabricated cached count; `n_prompt_tokens_processed` falls back to the full `prompt_tokens`.
- **Backend auto-detection no longer sticks on a failed `/health` probe** — a transient failure at startup (server loading or briefly unreachable) used to cache the `llamacpp` fallback forever, leaving a basalt host parsed by the llama.cpp poller: model, context size and slot count visible, but all slot numbers (decoded, prompt tokens, speeds, MTP) empty. Detection now re-probes until a definitive answer and hot-swaps the poller at runtime; while detection is unresolved, `backend_type` in payloads reports the interim `"llamacpp"` instead of `null`.

### Notes

- Basalt hosts may need a per-host `thresholds.mtp` override: observed draft acceptance runs ~55–75%, while the default inverted `mtp` thresholds (warn 80 / danger 65) would false-alert. Defaults are unchanged; llama.cpp hosts keep current behavior.
- Existing `hosts.yaml` files work unchanged — `llama.backend` defaults to `auto`.
- No breaking changes: llama.cpp hosts behave exactly as before; the snapshot `llama` key and `llama_up` / `llama_down` event names are preserved.

### Prior release

- v1.2.0 (2026-09-17) — trilingual README refresh (badges, why-star, comparison table, localized portal screenshots); no code changes.