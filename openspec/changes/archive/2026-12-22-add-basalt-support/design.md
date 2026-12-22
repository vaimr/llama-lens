# Design

## Context

See proposal.md — Why for motivation. Current-state map (from codebase exploration):

- **Polling**: `backend/pollers/llama_api.py` (328 lines) polls `GET {prefix}/slots` every `interval` (1s) and `/props` + `/v1/models` every `slow_interval` (30s); it never calls `/health`. It reads llama.cpp slot fields (`id`, `n_ctx`, `n_decoded`, `n_prompt_tokens`, `n_prompt_tokens_processed`, `id_task`, `is_processing`, `params.speculative.types`), passes the original slot dict through verbatim, and adds computed fields (`n_decoded`, `gen_speed_tps`, `prompt_speed_tps`, `ctx_used`, `ctx_pct`, `speculative`). Emitted state contract (llama_api.py:82–89): `{online, model, slots, ctx:{used,total}, gen_speed_tps, prompt_speed_tps}`. Offline after `FAIL_OFFLINE=3` consecutive failures → `llama_down` event.
- **Monitor**: `backend/monitor.py` builds the snapshot with a hardcoded `"llama"` key; speed priority log > API; ctx merge API > log; ring series `gen_speed`, `prompt_speed`, `ctx_used`, `mtp_acceptance` (llama ring @1s). `mtp_acceptance` is currently written ONLY by `log_poller.py` from llama-server log lines.
- **Alerts**: `backend/alerts.py` reads ctx from the (API-merged) log snapshot and `mtp.acceptance * 100` from log state; `INVERTED_METRICS={"mtp"}` (low acceptance = alert; defaults warn 80 / danger 65).
- **Stats**: `backend/stats.py` counts requests/tokens from `/slots` deltas keyed on `id_task`.
- **Frontend**: no pinia — `stream.js` stores the WS/REST payload raw; `HostDetailView.vue` reads `snap.llama.*` and defines all chart series; `SlotTable.vue` reads llama.cpp slot field names; i18n is a custom `t()` with `locales/{en,ru,zh}.js`; `"llama"` literals in the trend-group header, process highlighting, event types, and locale strings.
- **Basalt contract** (live-probed at `http://rtx:8080/`, basalt 0.10.0 — the source of truth; no public docs):
  - `/health` → `{"status":"ok","service":"basalt","model":...,"max_context":...,"loaded":true,"loading":false,...}` — the `service` field is the detection marker (llama.cpp's `/health` has no such field).
  - `/slots` → bare list; per slot: `id`, `n_ctx`, `is_processing`, `state` ("idle"/…), `tok_s`, `generated`, `max_tokens`, `prompt_tokens`, `prefill_done`, `reused`, `ttft_s`, `ctx_used`, `drafts_offered`, `drafts_accepted`, `accept_pos[]`, `accept_hist[]`, `hit{vram,peer,cpu,lookups_s,peer_s,ram_s}`, `started`, `path`, `prompt_ms`, `api`, `model`. No `n_decoded`, `n_prompt_tokens`, `n_prompt_tokens_processed`, `id_task`, or `params`.
  - `/props` → `total_slots`, `model_alias`, `model_path`, `build_info`, `modalities`, `chat_template_caps`, `basalt.capabilities[]`.
  - `/v1/models` → `data[0]` with `owned_by:"basalt"`, `meta.n_ctx`, `context_length`, `architecture.input_modalities`, `basalt{gpus,kv,slots}`.
  - `/metrics` → large payload (engine, live, requests log, `experts_map` arrays of 10k+ elements, hardware telemetry duplicating the SSH poller, history) — deliberately not polled.

Constraints: Python 3.9 compat (`Optional[...]`, no `match`), async logging only, 3 locales for every user-visible string, `frontend/dist` gitignored, backend tests exist under `backend/tests/` (pytest 9.2 available), new files ≤500 lines, no breaking changes for llama.cpp hosts.

## Goals / Non-Goals

**Goals:**
- Basalt hosts get full parity on core metrics: online/offline events, model info, slot cards, context usage, generation speed, history charts, ctx/mtp alerts, request stats.
- Basalt-unique data visible: draft-acceptance rate (reusing the existing `mtp_acceptance` series + inverted alert), per-slot cache-hit breakdown, TTFT.
- Zero-config legacy behavior: existing hosts.yaml files keep working; llama.cpp hosts are byte-for-byte unaffected except additive payload keys.

**Non-Goals:**
- No CLI (Go TUI, `cli/`) basalt support — separate surface, future change.
- No `/metrics` polling (payload size, overlap with SSH host metrics).
- No basalt log-format parsing — the API already provides equivalent signals (acceptance, ctx, live state).
- No basalt-specific process-card flag parsing (`llama_flags.py` stays llama-server-only; the process card keeps working via configured `process.name`).
- No rename of the snapshot `"llama"` key or `llama_up`/`llama_down` event types (breaking for frontend and any API consumers).

## Decisions

### D1. Detection: config field + one-shot `/health` probe
Add `backend: auto|llamacpp|basalt` (default `auto`) to the inference-server config section (`LlamaCfg`). When `auto`, probe `GET /health` once per connection cycle; `"service": "basalt"` → basalt, anything else → llamacpp; probe failure → llamacpp fallback with the existing offline rule. Result cached per host.
*Alternatives*: sniff `/props.build_info` (heavier, only available on the 30s slow cycle); config-only (worse UX, every basalt host must declare); `/slots` field sniffing (no reliable marker). `/health` is cheap, has an explicit marker, and is probed once.

### D2. Separate `BasaltPoller` class, same state contract
New `backend/pollers/basalt_api.py` implementing the same emitted-state contract as `LlamaPoller`; `monitor.py` instantiates the poller by resolved backend type. Basalt slot dicts pass through verbatim (like llama_api.py:195) plus normalized aliases.
*Alternative*: if/else branches inside `llama_api.py` — violates open/closed, mixes two field vocabularies in one 328-line file, and doubles the failure surface for working llama.cpp hosts.

### D3. Normalization via aliases + synthesized `id_task`
Per-slot mapping into the existing contract:
- `n_decoded` ← `generated`; `n_prompt_tokens` ← `prompt_tokens` (aliases so `stats.py`/`EventDetector` logic is reused).
- `ctx_used` ← native `ctx_used`; `ctx_pct` = `ctx_used / n_ctx * 100`.
- `gen_speed_tps` ← server-reported `tok_s` when `is_processing` (fallback: diff of `generated`, mirroring the llama poller).
- `prompt_speed_tps` ← `prompt_tokens / (prompt_ms / 1000)` when `prompt_ms > 0`, else 0 (basalt has no `n_prompt_tokens_processed` counter; degraded prompt-speed resolution is an accepted trade-off).
- `id_task`: synthesized per-slot request sequence number, incremented on each idle→processing transition, so `EventDetector` (task_start/task_end) and `HostStats` (request counting on `id_task` change) work unchanged.
- `speculative`: `drafts_offered > 0 || draft_len present` (basalt always uses MTP-style drafting when `metrics.engine.spec > 0`).
*Alternative*: backend-aware stats/event code paths — duplicated transition logic for no gain.

### D4. `mtp_acceptance` series from the API; alerts.py untouched
The basalt poller pushes `ctx_used` and `mtp_acceptance` (= `drafts_accepted / drafts_offered * 100`, max over processing slots) into the existing `ring_llama` series. When no drafts were offered in the interval, push nothing (ring gap, not a false zero). `monitor.py` injects the acceptance into the log-snapshot `mtp` shape when log polling is unavailable, so `alerts.py`'s inverted-threshold rule fires unchanged.
*Alternatives*: new series name (breaks existing chart + alert wiring); new alert path (duplicates threshold logic).

### D5. Live-task view synthesized from slot state
For basalt hosts (log poller unavailable), `monitor.py` synthesizes the `log.state`-compatible dict the existing live-task card reads: phase (`prompt_processing`/`decoding`/idle from `state`/`is_processing`/`prefill_done`), `tg_tps` ← `tok_s`, `n_decoded` ← `generated`, prompt progress ← `prompt_tokens`. The UI's existing "logs unavailable, using API data" degraded mode (README §4.7) already covers the messaging.
*Alternative*: a new basalt-specific live card component — more UI work and a second rendering path for the same information.

### D6. Additive payload naming
Snapshot keeps the `"llama"` key and gains `"backend_type"`; portal summary entries gain `backend_type`; `/api/health` keeps `llama_online` and adds `backend_type` per host. Event type names stay `llama_up`/`llama_down`; events carry the backend type in their info payload for future UI refinement (event-feed wording stays llama-generic in this change).
*Alternative*: rename to `"backend"` — breaking for the frontend and any external API consumer; not worth it for an internal key name.

### D7. No `/metrics` polling
The payload is hundreds of KB per call (including `experts_map` arrays) and its hardware section duplicates the SSH poller. `/slots` + `/props` + `/v1/models` + `/health` cover everything in scope. Revisit engine-level telemetry (expert/conversation cache) as a future change.

### D8. MTP threshold guidance, not silent defaults
Observed live basalt acceptance runs ~55–75%, while the default inverted `mtp` thresholds (warn 80 / danger 65) flag danger below 65%. Basalt hosts should set a per-host `thresholds.mtp` override (e.g. tuned to their draft configuration). Documented in `hosts.example.yaml` and `AGENTS.md`; default thresholds are NOT changed (llama.cpp hosts keep current behavior).

### D9. Fix the adjacent `SlotTable.vue` defect while in the file
Exploration found `ctxText`/`ctxClass`/`paramRows` all read `props.slots[0]` regardless of which slot card renders them. Since basalt work touches this component, fix it to read the card's own slot (repo rule: fix defects in code being changed).

## Risks / Trade-offs

- [Undocumented in-house API may drift] → Strict-but-tolerant parsing: every basalt-native field is optional; shape tolerance mirrors the llama poller (bare list / `{slots:[]}` / `{default:{}}`); fixtures recorded from the live `rtx:8080` instance; live verification task against it.
- [`tok_s` is an instantaneous server-reported value, not a windowed average] → Used directly for parity with the existing "api" speed source; diff-of-`generated` fallback available; chart smoothing already exists client-side.
- [Prompt speed resolution degraded for basalt (no processed-token counter)] → Derived from `prompt_tokens`/`prompt_ms` when available; accepted trade-off, documented in the model/slot card via existing fields.
- [Default mtp thresholds would false-alert on basalt acceptance] → Per-host override guidance (D8), not a silent default change.
- [Single live instance for verification] → All verification tasks run against `http://rtx:8080/`; parsers must not assume fields beyond the probed contract.

## Migration Plan

1. No data migration; ring buffers and `stats.json` schemas unchanged.
2. Config: `backend` defaults to `auto` → existing hosts probe `/health` once, classify as llamacpp (no marker), behavior identical to today.
3. Rollback: revert poller selection in `monitor.py` / remove the config field — no persistent state to unwind.
4. Verification: `python -m pytest backend/tests/` green; `cd frontend && npm run build` green; end-to-end against `http://rtx:8080/` (overview shows `backend_type: basalt`, slots carry `hit`/`drafts_*`, history series `ctx_used` + `mtp_acceptance` populate).

## Open Questions

- Exact basalt process name on monitored hosts (for `process.name` / process-card highlighting) — answerable at deployment; does not change specs or tasks.
- Final per-host `thresholds.mtp` values for basalt hosts — deployment-time configuration choice.
- Whether engine-level `/metrics` telemetry (expert cache, conversation cache, request log) is ever wanted in the dashboard — future change; does not affect this design.