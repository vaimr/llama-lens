# Tasks

## 1. Config: backend-type field

- [x] 1.1 Write failing tests for the `backend` config field in `backend/tests/test_config_backend.py` (explicit `basalt`/`llamacpp` values, default `auto` when omitted, invalid value rejected, legacy hosts.yaml without the key loads identically to today); run `python -m pytest backend/tests/test_config_backend.py` and confirm RED
- [x] 1.2 Add `backend: str = "auto"` to `LlamaCfg` in `backend/config.py` with validation against {auto, llamacpp, basalt}; verify task 1.1 tests turn GREEN; update `config/hosts.example.yaml` with a commented `backend:` line and a basalt `thresholds.mtp` override example (design D8), and update the AGENTS.md config/threshold tables; verify the example parses: `python3 -c "import yaml; yaml.safe_load(open('config/hosts.example.yaml'))"`

## 2. Basalt poller (new file `backend/pollers/basalt_api.py`, ≤500 lines)

- [ ] 2.1 Record live fixtures from `http://rtx:8080/` (`/slots`, `/health`, `/props`, `/v1/models`) into `backend/tests/fixtures/basalt/`; write failing tests for slot normalization per design D3: idle slot → `ctx_pct` computed from `ctx_used`/`n_ctx`, processing slot → `gen_speed_tps` from `tok_s`, idle→processing transition synthesizes an incrementing `id_task`, malformed `/slots` body treated as a failed poll cycle, native extras (`hit`, `drafts_offered`, `drafts_accepted`, `ttft_s`, `state`) pass through unchanged; run pytest and confirm RED
- [ ] 2.2 Implement `BasaltPoller` in `backend/pollers/basalt_api.py`: fast `/slots` loop on `cfg.llama.interval`, alias normalization (`n_decoded`←`generated`, `n_prompt_tokens`←`prompt_tokens`, native `ctx_used`, `prompt_speed_tps` from `prompt_tokens`/`prompt_ms` when >0), the emitted state contract `{online, model, slots, ctx:{used,total}, gen_speed_tps, prompt_speed_tps}`, and `FAIL_OFFLINE=3` + `set_llama_online` up/down events mirroring `llama_api.py`; verify task 2.1 tests turn GREEN
- [ ] 2.3 Write failing tests for slow-cycle parsing: `/props` + `/v1/models` → model descriptor (`name`←`model_alias`, `path`←`model_path`, `n_ctx`←`meta.n_ctx`/`context_length`, `modalities`, `capabilities`←`basalt.capabilities`) and a model-change event when the model path changes; implement in the poller; verify GREEN
- [ ] 2.4 Write failing tests for derived history series: `ctx_used` pushed each cycle, `mtp_acceptance` = `drafts_accepted/drafts_offered*100` (max over processing slots), nothing pushed when `drafts_offered == 0` (ring gap, not zero); implement the ring pushes; verify GREEN
- [ ] 2.5 Write failing tests for request stats via the synthesized `id_task`: idle→processing→idle counts one request with its prompt/generated token totals, cached tokens counted from `reused` where available; wire the poller into the existing `HostStats.observe` path; verify GREEN

## 3. Monitor wiring, API exposure, alerts

- [ ] 3.1 Write failing tests for detection per design D1: `/health` with `"service":"basalt"` selects the basalt poller, response without `service` selects llama.cpp, probe failure falls back to llama.cpp with the offline rule intact, detection result cached across cycles; implement detection + poller selection in `backend/monitor.py`; verify GREEN
- [ ] 3.2 Add `backend_type` to the snapshot `llama` dict, to `portal_summary` entries, and to each host entry of `/api/health` (`backend/api.py`); extend the existing `backend/tests/test_api_stats.py`-style tests to assert the new keys; verify full `python -m pytest backend/tests/` GREEN
- [ ] 3.3 Write failing tests for log-snapshot synthesis on log-unavailable basalt hosts per design D5: `context` {used,total,pct,remaining} from API ctx, `mtp.acceptance` from the derived acceptance value, live-task state {phase, tg_tps, n_decoded, prompt progress} from slot fields; implement in the `monitor.py` merge path; add unit tests asserting ctx and mtp alerts fire from the synthesized values with `alerts.py` unmodified; verify GREEN

## 4. Frontend

- [ ] 4.1 Backend badge: `HostCard.vue` (portal) and `HostDetailView.vue`/`TopBar.vue` (detail) read `backend_type` and show llamacpp/basalt labels; add the i18n keys to `locales/en.js`, `locales/ru.js`, `locales/zh.js`; verify `cd frontend && npm run build` succeeds and a node one-liner confirms identical key sets across the three locale files
- [ ] 4.2 `SlotTable.vue`: render draft-acceptance rate (`drafts_accepted`/`drafts_offered`), cache-hit breakdown (`hit.vram`/`peer`/`cpu`), and `ttft_s` when those fields are present on the slot; fix the defect where ctx/params rows read `props.slots[0]` instead of the card's own slot (design D9); add `slotTable.*` i18n keys to all three locales; verify build + locale parity check
- [ ] 4.3 Replace the hardcoded `"llama"` trend-group header literal in `HostDetailView.vue` with a backend-aware i18n label; verify a basalt fixture snapshot renders the live-task card in its existing API-data degraded mode; add any new i18n keys to all three locales; verify build + locale parity check

## 5. Docs and release notes

- [ ] 5.1 Create `CHANGELOG.md` at the repo root with the basalt-support entry (config `backend` field, new poller, additive payload keys, UI badge, new slot metrics); verify the file exists and the entry names the config field and the additive payload keys

## 6. Live verification and regression

- [ ] 6.1 End-to-end against `http://rtx:8080/`: start the backend with a temporary hosts.yaml whose `llama.host` points at `rtx` port 8080 (`backend: auto`); verify `curl /api/health` reports `backend_type` basalt for the host, `/api/hosts/{id}/overview` returns `llama.backend_type == "basalt"` with slots carrying `hit`/`drafts_offered`/`drafts_accepted`/`ttft_s`, and `/api/hosts/{id}/history?window=300` contains `ctx_used` and `mtp_acceptance` series with non-null values; record the command outputs
- [ ] 6.2 Regression: full `python -m pytest backend/tests/` GREEN; a llama.cpp-shaped fixture snapshot differs from the pre-change shape only by the additive `backend_type` key; `npm run build` GREEN; llama up/down event flow unchanged

## Workflow follow-up

- Atomic git commits per task (or tightly-coupled task pairs); keep backend and frontend changes in separate commits.
- Archive the change after the review requirements are satisfied (`openspec archive add-basalt-support`).
- Verify the archived result.