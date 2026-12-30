# Proposal

## Why

llama-lens understands two inference backends today (llama.cpp and basalt). The team now runs **gufo** (live instance at `http://faex:8080/`, build 0.45.0, serving `qwen3.8-flash-next` with MTP speculative decoding), and the dashboard cannot monitor it correctly: gufo speaks a llama.cpp *dialect* whose context math, capability shapes and engine markers differ from both supported backends, and auto-detection would silently misclassify it as plain llama.cpp (its `/health` is the generic `{"status":"ok"}`).

Live-probed facts that make the current behavior wrong for gufo hosts:

- `/slots` has no top-level `n_decoded` (it lives in `next_token[0].n_decoded`) **and** `n_prompt_tokens` is prompt-only (observed: prompt stayed 67 while decoded grew to 269). The existing custom-build fallback in `LlamaPoller` assumes `n_prompt_tokens` already includes decoded for this field shape → context usage is under-reported (67 instead of 336).
- `/props` returns `modalities` as an object (`{"vision":true,...}`) while `LlamaPoller._parse_props` only understands the list form → vision capability renders false.
- `/v1/models` carries `owned_by:"gufo"` (the only definitive engine marker; `/health` and `/props` have none) plus `context_length`, neither of which is parsed.
- The slot-level `speculative` flag stays `false` even while MTP is active, and per-slot `draft_*` counters only populate during active tasks (0 on many requests; 3/11/11 observed on another) — while cumulative `/metrics` counters move reliably (`llamacpp:spec_decode_*`, ≈ 94 % acceptance observed) → cumulative `/metrics` is the sound source for the acceptance history series; slot counters serve display.
- `/metrics` is Prometheus text (unlike basalt's JSON) with useful `gufo_*` families: prefix-cache hit/query, KV cache usage, requests processing/deferred, e2e/TTFT/ITL latency histograms, device-lost, preemptions.
- gufo writes server logs to a file (now wired into the runtime dashboard config as `log.source: file`, `/var/log/gufo/qwen38-xl.log`); live verification during active generation shows no lines matching the existing log grammars — so gufo data comes from the HTTP endpoints, and log-format adaptation stays a deferred fallback, per user direction. SSH host metrics for faex are already collected correctly and stay unchanged.
- Current live status: the deployed dashboard (old code) already points `faex-qwen3.8-flash` at gufo `:8080`, so online/speed/request stats work through the interim llama.cpp path — while mislabeling the engine as llama.cpp, inverting capabilities (`modalities` parsed as `vision:false, video:true, audio:true` from the object-form `/props`), and under-reporting context by the decoded tokens (observed `ctx_used` 116 751 while `n_decoded` 437 was excluded; on short prompts the relative error is severe, e.g. 67 vs 336).

## What Changes

- Extend the backend model with a third type `gufo`: config `backend: gufo`, plus a normalized `gufo:` config section alias (same field schema, mirroring `basalt:`); `llama:`/`basalt:`/`gufo:` are mutually exclusive.
- Extend auto-detection: probe `/health` for the basalt marker as today, then `/v1/models` `data[0].owned_by == "gufo"` → gufo; a successful `/v1/models` probe without the marker → llama.cpp. A failed `/v1/models` probe is inconclusive (gufo and llama.cpp share the generic `/health`) and keeps the interim poller and is retried on `slow_interval`, following the existing non-caching rule.
- Poll gufo with `LlamaPoller` in an explicit **gufo dialect** (no separate poller class): context = `n_prompt_tokens + n_decoded(next_token fallback)`, top-level `speculative` preserved instead of clobbered, `/props` object-form `modalities` normalized, `/v1/models` `context_length`/`input_modalities`/`owned_by` parsed into the model descriptor.
- Add slow-cycle `/metrics` (Prometheus text) polling for gufo hosts with a small built-in parser (no new dependencies); expose a curated subset additively in `llama.telemetry` and feed the `mtp_acceptance` history series from the cumulative spec-decode counter deltas so the inverted-MTP alert works for gufo.
- UI: `gufo` backend badge (portal card + detail header), gufo slot extras (draft rounds, proposed/accepted → acceptance rate) in the slot view, engine telemetry blocks for gufo data — all data-gated per the established no-fabrication rules, with en/ru/zh locales.
- Verification: local dashboard instance against live gufo (activity sampling only via background tasks — the endpoint serves this very session), then a final pass on the deployed dashboard at `http://faex:8000/`, where the runtime config already points `faex-qwen3.8-flash` at gufo `:8080` and SSH host metrics already work.
- No breaking changes: llama.cpp and basalt hosts behave exactly as before; all payload additions are additive.

## Capabilities

### New Capabilities
- `gufo-metrics-polling`: The gufo polling contract — gufo-dialect slot/model normalization into the existing state contract, slow-cycle Prometheus `/metrics` curation, acceptance-history derivation, and journal/log-stream handling for gufo hosts.
- `gufo-dashboard-display`: What users see for gufo hosts — backend badge, gufo slot extras rendering, engine telemetry blocks for gufo data, locale coverage.

### Modified Capabilities
- `inference-backend-detection`: `backend` gains the `gufo` value and a `gufo:` config section; auto-detection adds the `/v1/models` `owned_by` marker with an explicit inconclusive-retry rule; the resolved type `gufo` is exposed in API payloads.

## Impact

- Backend: `backend/config.py` (gufo backend value + `gufo:` alias), `backend/monitor.py` (detection probe order, dialect selection, telemetry/series wiring), `backend/pollers/llama_api.py` (dialect-aware ctx/speculative, props/v1-models parsing), new small Prometheus-text parse helper (in `backend/pollers/`), `backend/api.py`/`backend/ws.py` (pass-through of `backend_type: gufo` — additive), `backend/events.py` (already carries `backend_type`).
- Frontend: `HostCard.vue`, `TopBar.vue`, `SlotTable.vue`, `EngineTelemetryPanel.vue`, `HostDetailView.vue` (trend label), `locales/{en,ru,zh}.js`.
- Config: existing `hosts.yaml` files keep working; the runtime config already points `faex-qwen3.8-flash` at gufo `:8080` (file log, SSH working) — a `gufo:` section is recommended afterward for deterministic detection.
- External: read-only HTTP against the gufo server (`/slots`, `/props`, `/v1/models`, `/metrics`); no new Python/npm dependencies.
- Out of scope: CLI (Go TUI) gufo support; gufo process-flag parsing (`llama_flags.py` stays llama-server-only); write/admin operations against gufo.
