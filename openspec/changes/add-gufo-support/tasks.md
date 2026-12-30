# Tasks

## 1. Config and detection for gufo

- [x] 1.1 Add `gufo` to `backend` values and a normalized `gufo:` section in `backend/config.py` (`_build_llama(force_backend="gufo")`, inner `backend` key rejected, at most one of `llama:`/`basalt:`/`gufo:`) and verify with a new `backend/tests/test_config_gufo_section.py` mirroring `test_config_basalt_section.py` plus the full existing config test file passing (`python3 -m pytest backend/tests -q -k config`)
- [x] 1.2 Extend `detect_backend_type()` in `backend/monitor.py`: `/health` basalt marker first, then `/v1/models` `data[0].owned_by == "gufo"` → gufo, successful non-gufo `/v1/models` → llamacpp, failed `/v1/models` probe → inconclusive (no caching, interim poller, retry on `slow_interval`); wire resolution so a gufo conclusion keeps `LlamaPoller` (dialect flip per task 2.4) instead of a poller swap; verify with unit tests mocking probe response sets (basalt-first, gufo, llamacpp, health-ok/models-fail retry, gufo-explicit skips probes) alongside `test_monitor_backend.py` passing
- [x] 1.3 Add a commented gufo host example (`gufo:` section, port 8080, `log.source: file` with a log-file path note) to `config/hosts.example.yaml` and verify by loading it through `load_config()` in a small test asserting the resolved `LlamaCfg.backend == "gufo"`

## 2. Gufo dialect in the inference poller

- [x] 2.1 Add an explicit `dialect` parameter to `LlamaPoller` (`llamacpp` default; `gufo`: `ctx_used = n_prompt_tokens + decoded` with decoded from `next_token[0].n_decoded` fallback, top-level `speculative` preserved when no `params` object) and verify with unit tests using captured live payloads (prompt 67 + decoded 269 → ctx_used 336, ctx_pct vs n_ctx; llamacpp dual-build fixtures unchanged; speculative true preserved)
- [x] 2.2 Extract the `_modalities()` normalizer from `basalt_api.py` into a shared pollers helper, use it in `LlamaPoller._parse_props` for gufo dialect, and verify with tests (object form `{"vision":true}` → vision true — the payload currently renders inverted — plus list form; basalt tests still pass)
- [x] 2.3 Parse gufo `/v1/models` extras into the model descriptor: `context_length` as context size when `/props` reports none, `architecture.input_modalities` as modalities fallback, `owned_by` retained; verify with the live `/v1/models` payload as fixture (n_ctx 262144 from `context_length`; existing llama parse tests unchanged)
- [x] 2.4 Implement the monitor's gufo resolution path flipping the running `LlamaPoller` to the gufo dialect without losing slot-diff state, and verify with a test: interim llamacpp cycles then a gufo conclusion — subsequent cycles report the gufo ctx math with continuous speeds

## 3. Gufo /metrics telemetry and acceptance series

- [x] 3.1 Create `backend/pollers/_prom.py` (Prometheus text exposition parser: sample lines with labels, histogram `sum`/`count` per family, unknown families ignored, malformed lines skipped) and verify with unit tests against the live gufo `/metrics` body captured as a test fixture plus a malformed-body case
- [x] 3.2 On the gufo slow cycle, fetch `/metrics` and curate the D5 telemetry dict (`spec`, `prefix_cache`, `kv_usage`, `requests`, `n_tokens_max`, `device_lost`, `preemptions`, `finished` by reason, latency means from sum/count, `totals`) exposed via the existing additive `llama.telemetry` as `{"gufo": {...}}`, with per-endpoint failure isolation; verify with tests: curated keys from the live fixture, `/metrics` failure keeps `/props` state and vice versa, llama.cpp/basalt hosts issue no such request and keep `telemetry` behavior (`test_overview_additive.py` extended)
- [x] 3.3 Push `mtp_acceptance` from slow-cycle deltas of `llamacpp:spec_decode_num_accepted_tokens_total` / `..._draft_tokens_total` as a 0–1 fraction, skipping zero-proposed intervals, and verify with tests: 47 accepted / 50 proposed delta → 0.94 pushed to the ring, no-growth interval pushes nothing, `alerts.py` inverted rule fires/recovers on the synthesized value (extend existing alert tests with a gufo host fixture)

## 4. Gufo live-task state synthesized from the API

- [x] 4.1 Generalize `_synthesize_basalt_log()` in `backend/monitor.py` into dialect-aware API synthesis and feed gufo from normalized slot fields (phase prompt_processing/decoding/idle, `id_task`, decoded count, differential `tg_tps`, prompt processed/total); verify with `test_monitor_basalt_synthesis.py` unchanged for basalt plus new gufo cases (processing slot → decoding + decoded + speed; idle → zeros)

## 5. Frontend gufo display

- [x] 5.1 Add the gufo backend badge to `HostCard.vue` and `TopBar.vue` with locale key `backend.gufo` in en/ru/zh and verify with component tests (gufo badge label, llamacpp/basalt unchanged) and `npm run check:locales`
- [x] 5.2 Extend the `SlotTable.vue` acceptance helper to prefer basalt `drafts_offered/drafts_accepted`, else use gufo `draft_accepted/draft_proposed` when `draft_proposed > 0`, and render the draft-rounds count; verify with vitest cases (gufo 50/47 → 94 %, gufo zero → hidden, basalt slot rendering unchanged, one vocabulary only)
- [x] 5.3 Add the gufo branch to `EngineTelemetryPanel.vue` (queue with explicit-empty-state, KV usage, prefix-cache hit rate, latency means, device-lost/preemptions, totals; per-block presence gating, whole section hidden when empty) with new en/ru/zh labels; verify with vitest state tests (full gufo telemetry, partial, empty) against the curated fixture and `npm run check:locales`
- [x] 5.4 Map the detail trend header to `trend_gufo` for gufo hosts and make `presentation.js dataSourceKind()` report the API for gufo hosts with synthesized state; verify with vitest (header per backend type, badge source `api` for gufo) and `npm run check:locales`

## 6. Frontend gates and deterministic fixtures

- [x] 6.1 Add a gufo host fixture (captured payload shapes) to the deterministic Playwright fixtures and verify with `npm run test:e2e` (badge, slot acceptance, engine blocks render from the fixture; never a live host)
- [x] 6.2 Refresh visual baselines for the new gufo states and verify `npm run test:visual` and `npm run test:a11y` pass across themes (gufo detail view included)
- [x] 6.3 Run the full frontend gate set and verify success: `npm test`, `npm run check:locales`, `npm run build`, `npm run check:tokens`, `npm run check:secrets`

## 7. Integration and live QA

- [x] 7.1 Run the full backend suite and verify success: `python3 -m pytest backend/tests -q`
- [x] 7.2 Start a local dashboard instance in the sandbox pointed at live gufo `faex:8080` and verify the checklist visually (backend badge gufo; model card shows vision capability and context 262 144; ctx grows with decoded tokens during background-sampled activity — activity sampling strictly via background tasks, never foreground blocking requests; speeds; acceptance series receives points; engine telemetry blocks render; live card tracks decoding/idle with `api` source badge); save screenshots into the change directory
- [ ] 7.3 After the user deploys the new build on faex, re-run the same checklist on `http://faex:8000/` for `faex-qwen3.8-flash` (now gufo, with working SSH host metrics and the gufo file log configured) and record results as `openspec/changes/add-gufo-support/qa.md` mirroring the archived QA-record convention
- [x] 7.4 Land documentation: `CHANGELOG.md` entry; `docs/decisions.md` new D-entry (gufo dialect-in-poller, two-marker detection order, `/metrics`-sourced acceptance, API-synthesized live state, deferred log grammar); AGENTS.md updates (backend values, gufo gotchas: prompt-only `n_prompt_tokens`, per-task draft counters, unrecognized log format) — verify by review against this change's specs

## Workflow follow-up

- Archive this change only after the faex live QA record (`qa.md`) is complete, following the archived basalt changes' convention.
