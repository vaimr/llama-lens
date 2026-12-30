# Tasks

Ground truth for every wording decision: `AGENTS.md`, the basalt/gufo entries in `CHANGELOG.md`, `config/hosts.example.yaml`, the main specs under `openspec/specs/` (`inference-backend-detection`, `basalt-*`, `gufo-*`, `unified-dashboard-display`), and the shipped implementation (`backend/config.py`, `backend/pollers/basalt_api.py`, `backend/pollers/llama_api.py`, `backend/pollers/_prom.py`, frontend components). Do not describe behavior from memory.

## 1. READMEs (zh / en / ru)

- [x] 1.1 Update `README.md` (zh): reframe title/intro and feature bullets from llama.cpp-only to three supported backends (llama.cpp / basalt / gufo) with a short auto-detection note (basalt `/health` marker first, then `/v1/models` `owned_by == "gufo"`); complete the config table — add a `gufo.*` row mirroring the `basalt.*` row (normalized alias of `llama:`, backend forced to gufo, no `/health` probe, mutually exclusive, `backend` key rejected), add/extend a `llama.backend` row (`auto | llamacpp | basalt | gufo`, default `auto`), note the gufo `process.name` default (`gufo`); bump the doc's status/feature notes where they claim llama.cpp-only. Verify: `grep -ci gufo README.md` and `grep -ci basalt README.md` both ≥ the new content; every config-table fact matches `config/hosts.example.yaml` and `backend/config.py`.
- [x] 1.2 Update `docs/README.en.md`: same changes as 1.1 in English. Verify: grep counts ≥ 1.1's and each added row's facts match the en/ru equivalents section-for-section (compare against `README.md` row by row).
- [x] 1.3 Update `docs/README.ru.md`: same changes as 1.1 in Russian. Verify: grep counts match 1.1/1.2 and the three READMEs' config tables have identical row sets (field names identical, descriptions language-appropriate).

## 2. Requirements doc (01 × en/ru/zh)

- [x] 2.1 Update `docs/01-requirements.en.md`: extend Background/Objectives beyond llama.cpp to multi-backend monitoring; in §4 Functional Requirements cover backend auto-detection and the `llama:`/`basalt:`/`gufo:` config sections (mutual exclusion, forced backend, legacy `llama.backend` override) — extend FR-01 or add an FR following the doc's existing numbering style; document backend-specific metrics (basalt slot normalization + draft acceptance/cache-hit/TTFT; gufo prompt-only context math + decoded fallback, speculative decoding, `/metrics`-derived `mtp_acceptance`); add the corresponding rows to the §7 data-item inventory; bump the version table (v1.0 → v1.1, new date, note). Verify: each new statement traces to `AGENTS.md` or a main spec; §7 inventory rows name the same source endpoints as `backend/pollers/` implementations.
- [x] 2.2 Update `docs/01-требования.ru.md`: mirror 2.1 in Russian, same section numbers and FR ids. Verify: heading/FR-id parity with 2.1 (`grep -c "^### FR-"` equal across all three 01 docs); version table bumped identically.
- [x] 2.3 Update `docs/01-需求文档.md`: mirror 2.1 in Chinese, same section numbers and FR ids. Verify: same parity checks as 2.2 across all three languages.

## 3. Architecture doc (02 × en/ru/zh)

- [x] 3.1 Update `docs/02-architecture.en.md`: §3.2 hosts.yaml example — add commented `basalt:` and `gufo:` section examples and the `backend` value list (align with `config/hosts.example.yaml`); §4 collection layer — describe the poller architecture as built: `BasaltPoller` (`basalt_api.py`: JSON `/slots`, `/props`, `/v1/models`, `/v1/status`, `/metrics`) and `LlamaPoller` gufo dialect (no separate class: context = prompt-only `n_prompt_tokens` + decoded with `next_token[0].n_decoded` fallback, top-level `speculative` preserved, object-form `/props` modalities normalized), the dependency-free Prometheus text reader `_prom.py` on the gufo slow cycle, and detection hot-swap behavior; §5 data model — additive `llama.telemetry.*` and the `mtp_acceptance` history series; bump the version table. Verify: class/file names and endpoint lists match `backend/pollers/` exactly; the hosts.yaml example loads conceptually against `backend/config.py` rules (mutual exclusion, inner `backend` rejection).
- [x] 3.2 Update `docs/02-архитектура.ru.md`: mirror 3.1 in Russian, same section numbers. Verify: heading parity with 3.1 (`grep -c "^### "` equal across all three 02 docs); code identifiers unchanged in translation.
- [x] 3.3 Update `docs/02-架构设计文档.md`: mirror 3.1 in Chinese, same section numbers. Verify: same parity checks as 3.2 across all three languages.

## 4. UI & interaction doc (03 × en/ru/zh)

- [x] 4.1 Update `docs/03-ui-and-interaction.en.md`: §2.2 HostCard fields — backend badge (llama.cpp / basalt / gufo); §3 detail page — Engine & Telemetry section with hide-when-absent blocks, gufo engine blocks, gufo-named trends header (§3.10), slot draft-acceptance display (`draft_accepted / draft_proposed`, draft rounds), and the data-source badge logic in §3.5 (log stream → "Log Live", basalt/gufo API-synthesized → "API", llama.cpp slot-diff → "Fallback"; gufo emits no recognized log lines); §4 component inventory — add the new components (`EngineTelemetryPanel`, backend badge); §7 degradation — API-synthesis and no-fabrication rules; bump the version table. Verify: every UI element named exists in `frontend/src/components/` and its locale keys exist in all three `frontend/src/locales/*.js` files.
- [x] 4.2 Update `docs/03-ui-и-взаимодействие.ru.md`: mirror 4.1 in Russian, same section numbers. Verify: heading parity with 4.1 across all three 03 docs.
- [x] 4.3 Update `docs/03-UI与交互设计文档.md`: mirror 4.1 in Chinese, same section numbers. Verify: same parity checks as 4.2 across all three languages.

## 5. Cross-cutting verification

- [x] 5.1 Language-parity sweep: for all 12 touched files confirm section/heading structure is identical across en/ru/zh per doc series and that basalt/gufo content appears in every language version (script: compare `grep -n "^#" ` heading lists and `grep -ci "basalt\|gufo"` counts across each series; differences must be explainable by language, not missing content). Verify: sweep output reviewed, no language lags another.
- [x] 5.2 Fact-check pass: re-read all 12 files' new/changed passages against `AGENTS.md`, `CHANGELOG.md`, `config/hosts.example.yaml` and the main specs; confirm no claim contradicts shipped behavior (detection order, config mutual exclusion, dialect math, thresholds note, process-name defaults). Verify: any contradiction found is fixed in all affected language files before completion.

## Workflow follow-up

- Archive the change after review is satisfied (`openspec archive` workflow).
- If the "bilingual interface" staleness (READMEs claim English/Русский; the app ships en/ru/zh) should be fixed too, propose it as a separate change — deliberately out of scope here.