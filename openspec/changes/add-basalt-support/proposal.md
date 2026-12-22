# Proposal

## Why

llama-lens monitors inference servers, but today it only understands llama.cpp: the HTTP poller, log parsing, stats accounting, and UI are all built around llama-server's `/slots` field names and log format. The team now also runs **basalt** (a separate inference engine, live instance at `http://rtx:8080/`, basalt 0.10.0), which serves a llama.cpp-like HTTP API but with different slot fields (`ctx_used`, `tok_s`, `generated`, `hit`, `drafts_*`, `ttft_s` instead of `n_decoded`/`n_prompt_tokens`/`id_task`) and no matching log format — so basalt hosts cannot be monitored properly today.

## What Changes

- Add a per-host inference-backend type: config field `llama.backend` (`auto` | `llamacpp` | `basalt`, default `auto`), with auto-detection probing `/health` once per connection (`"service": "basalt"` marker; llama.cpp's `/health` has no such field).
- Add a `BasaltPoller` producing the same per-host state contract as `LlamaPoller` (`online`, `model`, `slots`, `ctx`, `gen_speed_tps`, `prompt_speed_tps`), normalizing basalt slot fields and passing basalt-native extras through unchanged.
- Push `ctx_used` and `mtp_acceptance` (draft acceptance %) history series from the basalt API, so existing charts and the inverted-threshold MTP alert work for basalt hosts without log parsing.
- Expose the resolved backend type in `/api/health`, the host overview/WS snapshot, and the portal host summary; synthesize a log-state-compatible live-task view for basalt hosts (log poller stays llama-server-only).
- Render basalt-specific slot metrics (draft acceptance, cache-hit breakdown, TTFT) in the slot view when the fields are present; backend badge in portal card and host detail.
- New i18n keys in all 3 locales (en/ru/zh).
- No breaking changes: llama.cpp hosts behave exactly as before; snapshot `llama` key and `llama_up`/`llama_down` event type names are preserved.

## Capabilities

### New Capabilities
- `inference-backend-detection`: How the dashboard determines which inference backend a host runs (llama.cpp vs basalt) via config and auto-detection, and how that type is exposed in API payloads.
- `basalt-metrics-polling`: The basalt polling contract — endpoints read, slot normalization into the state contract, derived history series and request statistics, and live-task state synthesis without server logs.
- `basalt-dashboard-display`: User-visible rendering of backend type and basalt-specific metrics in the dashboard UI, including locale coverage.

### Modified Capabilities

(none — the project has no existing specs; `openspec list --specs` returns empty)

## Impact

- Backend: `backend/config.py` (new `backend` field on the inference-server config section), new `backend/pollers/basalt_api.py`, `backend/monitor.py` (poller selection by backend type; ctx/mtp synthesis for log-unavailable hosts; `backend_type` in snapshot), `backend/stats.py` (request accounting without `id_task`), `backend/api.py` (`/api/health` payload), `backend/alerts.py` (unchanged — consumes synthesized log-state shape).
- Frontend: `HostDetailView.vue`, `SlotTable.vue`, `TopBar.vue`, `HostCard.vue`, `i18n.js`, `locales/{en,ru,zh}.js`.
- External: reads basalt HTTP API (`/health`, `/slots`, `/props`, `/v1/models`) — read-only; no new dependencies. `/metrics` is deliberately NOT polled (large payload, overlaps SSH host metrics).
- Config: existing `hosts.yaml` files keep working (`backend` defaults to `auto`); basalt hosts may need per-host `mtp` threshold overrides (observed live acceptance ~55–75% vs default inverted thresholds 80/65).