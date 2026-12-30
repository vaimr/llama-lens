# Design

## Context

See proposal.md — Why. Current-state map (from codebase exploration plus live probing of `http://faex:8080/` and the deployed dashboard at `http://faex:8000/`):

- **Polling**: `backend/pollers/llama_api.py` (`LlamaPoller`) polls `GET {prefix}/slots` every `interval` and `/props` + `/v1/models` every `slow_interval`; emits the state contract `{online, model, slots, ctx:{used,total}, gen_speed_tps, prompt_speed_tps}`. Its context math branches on the *field shape*: top-level `n_decoded` present → `ctx_used = n_prompt_tokens + n_decoded` (upstream); absent → `ctx_used = n_prompt_tokens` (a custom build whose `n_prompt_tokens` already includes decoded). `_process_slots` overwrites `item["speculative"]` from `params.speculative.types`. `_parse_props` understands only list-form `modalities`; `_parse_v1_model` ignores `context_length`/`architecture`.
- **Monitor**: `backend/monitor.py` — `detect_backend_type()` (line ~41) probes `/health` (`service=="basalt"`); `_resolve_backend`/`_apply_backend`/`_swap_to_basalt` (~113–180) resolve once, hot-swap to `BasaltPoller`, re-probe every `slow_interval` while inconclusive; ring series `gen_speed`, `prompt_speed`, `ctx_used`, `mtp_acceptance` (`ring_llama`); snapshot keys `backend_type`, additive `llama.status`/`llama.telemetry` (~417).
- **Config**: `backend/config.py` — `_build_llama()` validates `backend ∈ {auto, llamacpp, basalt}`; `basalt:` is a normalized alias forced to `backend="basalt"`, mutually exclusive with `llama:` (`_build_host` ~215–235); alias tests in `backend/tests/test_config_basalt_section.py`.
- **Logs/acceptance**: `backend/pollers/log_poller.py` parses 11 llama.cpp line grammars (journalctl via `log.unit`); `RE_MTP` (~45) extracts `draft acceptance` and pushes into `mtp_acceptance` (~599); `backend/alerts.py` consumes `mtp.acceptance * 100` with the inverted rule (`INVERTED_METRICS={"mtp"}`, defaults warn 80 / danger 65).
- **Basalt reference**: `backend/pollers/basalt_api.py` carries a reusable `_modalities()` normalizer (dict/list both accepted) and the curated `llama.telemetry` payload pattern rendered by `EngineTelemetryPanel.vue` (blocks gated by data presence, stat-card grouping per commit c50e634).
- **Frontend**: backend badge maps in `HostCard.vue` (~206–211) and `TopBar.vue` (~103–107); trend header chooses `trend_basalt`/`trend_llama` in `HostDetailView.vue` (~215); `SlotTable.vue` renders acceptance from basalt `drafts_offered/drafts_accepted` (~161–172) and the context-composition bar already reads `n_prompt_tokens_cache` (works for gufo as-is); `presentation.js` `dataSourceKind()` special-cases only basalt.
- **Gufo live contract** (probed 2026-12-29; source of truth, no public docs):
  - `/health` → `{"status":"ok"}` — identical to llama.cpp; **no** detection value.
  - `/v1/models` → `data[0].owned_by == "gufo"`, `context_length`, `architecture.input_modalities` — the only definitive engine marker.
  - `/slots` → bare array; per slot: `id`, `n_ctx`, `speculative` (bool, observed `false` even with MTP active), `is_processing`, `id_task` (real per-request ids), `task_id`, `state` (0/1), `n_prompt_tokens` (**prompt-only**, verified live: 67 while decoded grew 0→269), `n_prompt_tokens_cache` (populates on prefix-cache hits: 116 543 of 116 751 observed), `n_prompt_tokens_processed`, `prompt_ms`, `predicted_ms`, `draft_rounds`, `draft_proposed`, `draft_accepted` (per-task; 0 on many requests, 3/11/11 on another), `prompt` (always ""), `model`, `next_token[0]{has_next_token, has_new_line, n_remain, n_decoded}`. No `params` object.
  - `/props` → `model`, `model_alias`, `model_path`, `build_info: "0.45.0 (3b440f2)"` (no engine name), `total_slots`, `default_generation_settings`, `modalities` **object form**; no `n_ctx`, no `capabilities`.
  - `/metrics` → Prometheus text (~17 KB): `llamacpp:*` families (`prompt_tokens_total`, `prompt_tokens_cached_total`, `tokens_predicted_total`, `n_tokens_max`, `spec_decode_num_drafts_total`, `spec_decode_num_draft_tokens_total`, `spec_decode_num_accepted_tokens_total`, `requests_processing`, `requests_deferred`, `kv_cache_usage_ratio`) and `gufo_*` families (`prefix_cache_queries/hits_total`, `device_lost_total`, `request_preemptions_total`, `request_success_total{finished_reason}`, histograms for `time_to_first_token_seconds`, `inter_token_latency_seconds`, `e2e_request_latency_seconds`, `request_queue_seconds`, per-slot counters). Observed acceptance ≈ 93–94 % (674 accepted / 720 proposed).
  - `/v1/status`, `/tags`, `/api/version` → 404.
  - Server logs go to a file (`/var/log/gufo/qwen38-xl.log`, wired into the runtime dashboard config with `log.source: file`). Proven decisive live: during an active generation the deployed dashboard's log state stayed `phase: idle` with `mtp: null` — gufo emits no lines matching the existing llama.cpp grammars at current verbosity, so the API is the only live-state source and log-format adaptation is a user-deferred fallback.
  - Slot draft counters populate per active task when drafts occur (observed `draft_rounds/draft_proposed/draft_accepted = 3/11/11` on one task, `0/0/0` on another) — usable for per-slot display, too sparse/per-task for a history series.
  - The deployed dashboard (old code) already points `faex-qwen3.8-flash` at gufo `:8080`: online/speed/stats work through the interim llamacpp path while mislabeling the engine, reporting inverted capabilities (`vision:false, video:true, audio:true` from object-form `modalities`), and excluding decoded tokens from `ctx_used` (116 751 reported while `n_decoded: 437` was live).
- **Shared-endpoint constraint**: this very assistant session is served by the monitored gufo server; any activity sampling against it during work runs as a background task, never as foreground blocking requests (user direction).
- **Constraints**: Python 3.9 (`Optional[...]`, no `match`), async-only logging, no new backend/npm dependencies, every user-visible string in en/ru/zh, backend pytest + vitest + locale/visual/a11y gates per AGENTS.md, new files kept small (basalt precedent ≤ 500 lines).

## Goals / Non-Goals

**Goals:**
- gufo hosts get full core parity: online/offline events, model descriptor, correct context usage (including generated tokens), speeds, request stats, history charts, ctx alerts, MTP acceptance + inverted alert.
- gufo's engine data (queue, KV, prefix cache, latencies, health counters, totals) visible in the shared engine panel under the existing data-gating/no-fabrication disciplines.
- llama.cpp and basalt hosts byte-for-byte unaffected except additive payload keys.

**Non-Goals:**
- No CLI (`cli/`) gufo support (basalt precedent).
- No gufo process-flag parsing (`llama_flags.py` stays llama-server-shaped; the process card keeps working via configured `process.name`).
- No renaming of the snapshot `"llama"` key or `llama_up`/`llama_down` event names.
- No writes/admin calls to gufo (slot reset, model load, etc.).
- No rework of the basalt telemetry payload to a shared schema; both payloads stay backend-namespaced additive keys.
- No change to llama.cpp's dual-build ctx heuristic (the gufo path is explicit, not heuristic).

## Decisions

### D1. Gufo is a dialect inside `LlamaPoller`, not a new poller class
gufo reuses llama.cpp's entire loop shape (`/slots` fast poll, `/props`+`/v1/models` slow poll, `id_task` task lifecycle, `next_token[0].n_decoded`, FAIL_OFFLINE, stats deltas). Only ~6 field-semantics points differ. Add a `dialect` parameter to `LlamaPoller` (`"llamacpp"` default, `"gufo"` explicit) plus a setter so the monitor can flip dialect when auto-detection concludes gufo — no class swap, so slot-diff state (speeds baselines, task state) survives the flip; the ids are compatible.
*Alternatives*: a third `GufoPoller` class (basalt-style) — rejected: ~300 duplicated lines for ~60 lines of differences, and a hot-swap that would reset diff state for no benefit; per-field shape sniffing — rejected, see D2.

### D2. Context semantics keyed on resolved backend type, never on field shape
The existing heuristic branches on top-level `n_decoded` presence; gufo has the *same field shape* as the old custom build but the *opposite* semantics (prompt-only vs prompt-includes-decoded), proven live. Shape sniffing provably cannot disambiguate → the gufo dialect computes `ctx_used = n_prompt_tokens + decoded` (decoded via `_slot_decoded`), while the llamacpp dialect keeps its current dual branch untouched. The same dialect key gates: preserving a top-level `speculative` bool when `params` is absent (also a latent bug fix for any llama.cpp build reporting it; default path unchanged when `params` exists).
*Alternative*: sniff `task_id`/`state` extra fields — fragile; forks add fields freely.

### D3. Detection: `/health` first, `/v1/models` marker second, inconclusive ≠ llamacpp
Extend `monitor.detect_backend_type()`: probe `/health` (basalt marker wins, unchanged); otherwise probe `/v1/models`: `data[0].owned_by == "gufo"` → gufo; successful probe with any other/missing `owned_by` → llamacpp; failed `/v1/models` probe → return `None` (inconclusive): interim llamacpp poller keeps running and both probes retry every `slow_interval` — the existing non-caching retry loop, just with a second stage. gufo's generic `/health` makes "health OK ⇒ llama.cpp" unsound, which is why `/v1/models` success is required before concluding llamacpp.
*Alternatives*: sniff `/metrics` for a `gufo_` prefix (heavier payload, same information as `owned_by`); `build_info` (contains no engine name — verified live); requiring explicit config only (worse UX; basalt precedent uses auto).

### D4. `mtp_acceptance` for gufo from `/metrics` counter deltas; slot draft counters are display-only
Live probing showed per-slot `draft_proposed/draft_accepted` are per-task and sparse (0 on many generations) while cumulative `/metrics` spec-decode counters move reliably — slot counters cannot feed a continuous series. On each slow cycle the gufo dialect diffs `spec_decode_num_accepted_tokens_total` / `spec_decode_num_draft_tokens_total` against the previous sample and pushes the 0–1 fraction into `ring_llama["mtp_acceptance"]`; zero proposed delta pushes nothing (gap, not false zero — basalt D4 precedent). `alerts.py` consumes unchanged. Gufo's log stream currently contributes no recognized lines at all (verified live), so the `/metrics` delta is the sole acceptance source for gufo hosts; if the log format is recognized later (deferred work), the established log-priority behavior applies without changes here.
*Alternative*: derive acceptance from slot draft counters at task end — per-task resets and sparse population make the series discontinuous; a new series name — breaks existing charts/alerts wiring.

### D5. Prometheus-text parsing: tiny built-in helper, no dependency
`backend/pollers/_prom.py` (~60 lines): parse exposition lines `name{labels} value` into `{name: value}` plus histogram `sum`/`count` pairs for requested families; unknown families ignored; malformed lines skipped. No `prometheus-client` dependency (runtime weight, API mismatch for our read-one-body use). Curation lives in the gufo slow-cycle path and produces a namespaced dict:
`telemetry["gufo"] = {spec: {rounds, proposed, accepted}, prefix_cache: {queries, hits}, kv_usage, requests: {processing, deferred}, n_tokens_max, device_lost, preemptions, finished: {reason: count}, latency: {ttft_s, itl_s, e2e_s, queue_s} (mean = sum/count), totals: {prompt, cached, predicted}}`.
Snapshot exposes it via the existing additive `llama.telemetry` key: gufo hosts get `{"gufo": {...}}`, llama.cpp keeps `{}`, basalt unchanged — renderers of other backends never see gufo keys.
*Alternative*: reshape basalt telemetry + gufo telemetry into one shared "engine schema" — bigger blast radius, risks basalt regressions, violates additive discipline; poll `/metrics` for llama.cpp hosts too — explicit basalt-change non-goal, no requirement.

### D6. Slow-cycle failure isolation mirrors basalt-telemetry
Each slow probe (`/props`, `/v1/models`, `/metrics`) is independently guarded: one failing keeps the others' state; a malformed `/metrics` body yields empty/previous telemetry without raising and without clearing model info.

### D7. Frontend: namespaced gufo telemetry branch reusing panel idioms; alias the draft vocabulary in `SlotTable`
`EngineTelemetryPanel.vue` gains one gufo branch keyed on `telemetry.gufo` presence, reusing the existing stat-card group components (queue with the explicit-empty-state rule, KV usage, prefix-cache hit rate `hits/queries`, latency means, health counters, totals) — per-block presence gating exactly like the basalt branch. `SlotTable.vue` acceptance helper prefers basalt `drafts_offered/drafts_accepted` when present, else gufo `draft_proposed/draft_accepted` when `draft_proposed > 0`; the two vocabularies are disjoint in practice (verified field sets) and the priority order makes them disjoint by construction. Draft-rounds count renders alongside gufo acceptance. The context-composition stacked bar needs no change — it already reads `n_prompt_tokens_cache`/processed/decoded, which gufo supplies.

### D8. Labels: `gufo` everywhere, engine-matched trend header
New locale keys: `backend.gufo` ("gufo" in en/ru/zh — engine name untranslated, like `backend.basalt`), `hostDetail.trend_gufo`, plus slot/engine-panel labels (acceptance source label if needed, `draft_rounds`, prefix cache, queue gufo labels reused from existing keys where semantics match). `HostDetailView.vue` maps `backend_type → {basalt: trend_basalt, gufo: trend_gufo, default: trend_llama}`; `HostCard.vue`/`TopBar.vue` badge maps gain the `gufo` case. `presentation.js dataSourceKind()` unchanged: gufo hosts report `log` when journal parsing supplies state, slot/API fallback otherwise — existing logic already covers it.

### D9. Config: extend the alias mechanism, don't fork it
`_build_llama(d, force_backend="gufo")` for the `gufo:` section (rejects an inner `backend` key like `basalt:` does); `backend` value set `{auto, llamacpp, basalt, gufo}`; mutual exclusion generalized to "at most one of llama:/basalt:/gufo:" with the same error style. `hosts.example.yaml` documents a gufo host (port 8080, `log.source: file` with a gufo log-file path — recognized lines are not required; the API carries state). Tests extend `test_config_basalt_section.py` patterns (`test_config_gufo_section.py`).

### D10. Live-task state for gufo synthesized from `/slots`; log adaptation deferred
Generalize the monitor's existing basalt synthesis (`_synthesize_basalt_log`, monitor.py ~435) into dialect-aware API synthesis used for gufo too: phase (`prompt_processing` while `n_prompt_tokens_processed < n_prompt_tokens`, `decoding` once decoded grows, idle when `is_processing: false`), `task_id` from `id_task`, `n_decoded` from the normalized decoded count, `tg_tps` from the poller's differential speed, prompt progress/total from `n_prompt_tokens_processed`/`n_prompt_tokens`. The data-source badge logic (`presentation.js dataSourceKind`) gains gufo → `api` when synthesized state is in effect (gufo has no recognized log lines today — verified live), preserving the honest-labeling requirement. Per user direction, gufo log-line grammar work is out of this change: endpoints are the source of truth; the journal/file stream stays ingested and skipped harmlessly.
*Alternative*: wait for verbose gufo logging and parse logs — external dependency on a server option chain, unverifiable from here, and the user explicitly ranked it after the endpoints.

## Risks / Trade-offs

- [Gufo's file log (`/var/log/gufo/qwen38-xl.log`) produces no recognized lines — live-task card and boot block show no log-sourced state] → by design (D10): API synthesis covers phase/decoded/speed/progress; spec requires honest source labeling; grammar adaptation is a named deferred fallback if the user later enables verbose logs.
- [MTP acceptance observed ~94 %] → default inverted thresholds (warn 80) do not false-alert on this host; per-host `thresholds.mtp` override documented if observations drift (basalt precedent in AGENTS.md).
- [In auto mode, a gufo host runs briefly under the interim llamacpp dialect (ctx under-reported until the `/v1/models` probe concludes at startup or the next `slow_interval` retry)] → accepted: bounded window, no crash, self-healing; explicit `gufo:` config avoids it entirely.
- [`/metrics` adds ~17 KB per host per 30 s] → bounded, gzip not required; parser ignores unknown families; gufo hosts only.
- [gufo slot fields may differ across gufo versions (per-slot draft counters may populate differently later)] → display path already renders them when non-zero; series deliberately sourced from cumulative counters which stay correct either way.
- [Sandbox cannot reach faex:22 and the deployed dashboard is old code] → two-phase QA: (1) local backend instance in the sandbox pointed at `faex:8080` (SSH host metrics absent by design — inference panels, slot view, engine telemetry, badge are what's verified), fixtures for SSH-dependent views; activity sampling there runs as a background task (shared-endpoint constraint); (2) after the user deploys, a live pass on `http://faex:8000/` where `faex-qwen3.8-flash` already points at gufo `:8080` with the gufo log file configured — screenshots recorded in the change's QA record.
- [New detection stage adds one request per detection] → single request per resolve/retry cycle on the slow interval; negligible.

## Migration Plan

1. Ship backend + frontend additively (no config or payload breaks: old `hosts.yaml` files keep loading; `llama.telemetry` keys already exist for all hosts).
2. The runtime dashboard on faex already points `faex-qwen3.8-flash` at gufo `:8080` with `log.source: file` (`/var/log/gufo/qwen38-xl.log`), and SSH host metrics for faex are confirmed working; after deploy, auto-detection resolves the host to gufo and the badge/normalization/telemetry switch over with no config edit.
3. Recommended determinism (optional): convert that host to a `gufo:` section so detection is skipped, e.g.

   ```yaml
   - id: faex-qwen3.8-flash
     name: faex/qwen3.8-flash-next
     gufo:
       host: faex
       port: 8080
   ```
4. Rollback = remove/revert the host entry (config-level) and/or redeploy the previous build; nothing persists backend-side for gufo beyond the existing per-host stats file format (unchanged schema).

## Open Questions

- Whether to enable a more verbose gufo logging mode later so its log lines can feed the existing log grammar (deferred fallback; nothing in this change waits on it).
- Whether gufo enables MTP per-request or globally (affects only how often the acceptance series has gaps, which is already gap-tolerant).
