# Design

## Context

See proposal.md — Why. Current-state map of what the documentation had to be brought in line with (all read from shipped code, not memory):

- **Backend resolution**: `backend/monitor.py` `detect_backend_type()` (~41) — stage 1 `GET {prefix}/health` for `"service": "basalt"`, stage 2 `GET {prefix}/v1/models` for `data[0].owned_by == "gufo"`; inconclusive probes are never cached, the interim llama.cpp poller keeps running and re-probes every `llama.slow_interval`; a definitive answer hot-swaps to `BasaltPoller` or flips the running poller in place via `LlamaPoller.set_dialect("gufo")` (~199). While unresolved, the snapshot reports `backend_type: "llamacpp"` (~464), never `null`.
- **Config**: `backend/config.py` `_build_llama()` (~162) accepts `backend ∈ {auto, llamacpp, basalt, gufo}` and rejects anything else; `_build_host()` (~225) allows at most one of `llama:` / `basalt:` / `gufo:` (a `null` section counts as absent), forces the backend from the section name and rejects an inner `backend` key; the process-name default is engine-derived (~246: `gufo` on gufo hosts, else `llama-server`).
- **Pollers**: `LlamaPoller(dialect=...)` — fast `/slots`, slow `/props` + `/v1/models`, plus gufo-only `GET /metrics` parsed by the dependency-free reader `backend/pollers/_prom.py`; gufo ctx math is prompt-only `n_prompt_tokens` + decoded (`n_decoded`, fallback `next_token[0].n_decoded`); `backend/pollers/basalt_api.py` `BasaltPoller` polls `/slots` fast and `/props` + `/v1/models` + `/v1/status` + `/metrics` slow, each independently guarded.
- **Telemetry shape (asymmetry that the docs must state correctly)**: basalt stores its curated `/metrics` subset **flat** under `llama.telemetry` (`basalt_api.py:347`), while gufo is namespaced as `llama.telemetry.gufo` (`llama_api.py:470`); `monitor.py:466` passes the dict through unchanged and emits `{}` for llama.cpp hosts. `llama.log.synthesized` (`monitor.py:560`) is set only for gufo.
- **Frontend**: `HostCard.vue:206-211` maps `backend_type` to `backend.{llamacpp,basalt,gufo}` (no key → no badge) and picks `hostCard.{gufo,llama}_offline`; `HostDetailView.vue:179-189` renders `EngineTelemetryPanel.vue` under key `hostDetail.engine_status` with `hasEngineData` (~357) hiding the whole section when status/telemetry are empty, including an empty `telemetry.gufo` namespace; `presentation.js:59` `dataSourceKind()` returns `api` unconditionally for basalt, `log.synthesized ? api : (logAvailable ? log : fallback)` for gufo, `log`/`fallback` otherwise; trend group labels come from `hostDetail.trend_{llama,basalt,gufo}`.
- **Docs state before this change**: 3 READMEs carried a single `basalt.*` config row and a llama.cpp-only title/intro; the 9 design docs (01/02/03 × en/ru/zh) had zero mentions of either backend and all declared `Document Version v1.0 / 2026-08-28`.
- **Constraints**: no linters/formatters/CI for markdown in this repo (verification must be scripted by hand); the design docs are hand-aligned tables in three languages, so any structural change multiplies by three; AGENTS.md forbids touching `frontend/src/locales/*` or code as a side effect of a docs change.

## Goals / Non-Goals

**Goals:**
- Every basalt/gufo statement in the 12 markdown files is traceable to shipped code, `AGENTS.md`, `CHANGELOG.md`, `config/hosts.example.yaml`, or a main spec — no statement from memory.
- Structural parity across en/ru/zh per doc series is *mechanically checkable*: identical heading depth sequence, identical section numbers, identical table row sets.
- Existing section numbering stays stable, so cross-references inside and between the docs (`见 1.4`, "см. §3.3", §3.10, §7.13) keep resolving.
- The docs describe the payload asymmetry (flat vs namespaced telemetry, `log.synthesized` gufo-only) exactly as shipped, even where `CHANGELOG.md` wording is looser.

**Non-Goals:**
- No spec-level behavior change: the change runs `skip_specs: true` because `inference-backend-detection`, `basalt-*`, `gufo-*` and `unified-dashboard-display` already specify the behavior.
- No code, locale, test or config-template edits — including the adjacent staleness listed under Open Questions.
- No screenshot refresh, and no correction of the READMEs' "bilingual interface (English / Русский)" claim (both explicitly out of scope in the proposal).
- No re-edition of pre-existing doc text that is merely unrelated to backends (e.g. the `interval: # /health + /slots polling interval` comment inherited in 02's YAML example).

## Decisions

**D1 — Append new numbered sections instead of renumbering.** 01 gained `### FR-15` and `### 7.14`, 02 gained `### 4.5` and `### 5.4`, 03 gained `### 3.12`; existing FR-01…FR-14, §4.1–§4.4, §5.1–§5.3, §3.1–§3.11 keep their numbers, and §7.1/§7.4/§2/§4/§7 grow rows in place. Alternative — inserting `FR-02a`-style or renumbering to keep topics adjacent — was rejected: these docs cross-reference each other by number in three languages, and a renumber would create silent dead links with no tooling to catch them.

**D2 — One writer per doc series, owning all three languages.** Four lanes were dispatched with disjoint write scopes (`READMEs`, `01`, `02`, `03`), each lane responsible for its en/ru/zh trio. Alternative — splitting by language (three lanes each touching all docs) — was rejected because translation drift is *within* a doc series, so a single owner per series is what makes parity checkable; file-level conflicts also disappear. A shared facts brief (`basalt/gufo canonical facts`, written from code with per-fact source citations) was the consistency anchor between lanes.

**D3 — Verification is scripted, not narrated.** The reconciliation gate is: (a) heading-count + heading-depth-sequence equality per series; (b) `grep -ci basalt|gufo` equality per series (the zh README legitimately differs by one because its title names all three engines); (c) markdown table-row pipe-count consistency, compared against `HEAD` so pre-existing oddities are not misattributed; (d) `yaml.safe_load` on the extracted §3.2 example in all three 02 files; (e) existence greps for every component name, locale key and payload key named in prose. Rationale: with no markdown lint or CI in this repo, an unverified prose claim is indistinguishable from a fabricated one.

**D4 — Facts authority is code, and it overrides the changelog.** The brief and every lane initially wrote `llama.telemetry.basalt`, following `CHANGELOG.md`'s looser "appear additively as `llama.status` and `llama.telemetry`". Re-derivation from `basalt_api.py:347` / `llama_api.py:470` showed basalt is flat and only gufo is namespaced; all 15 occurrences were rewritten to state the flat/namespaced split. Same treatment for the `hosts.example.yaml` comment that lists basalt's slow cycle as only `/props + /v1/models`. Alternative — keeping docs aligned with the changelog — was rejected: the docs are the user-facing contract and the code is the ground truth the tasks named.

**D5 — Documentation versioning decoupled from release versioning.** Each design doc's header table bumps `v1.0 → v1.1` with `Date 2026-12-30` plus one revision-note row, in all three languages. The READMEs get no fake release: the basalt/gufo entry is marked unreleased and points at `CHANGELOG.md`'s `Unreleased` section (latest actual release is v1.2.0, 2026-09-17). Alternative — calling it v1.3.0 — was rejected because it would invent a release that has not shipped.

**D6 — Backend-aware wording pattern.** New prose states a fact, then its absence rule: e.g. the badge renders from `backend_type` and "absent key → no badge"; telemetry blocks are "hidden, never zero-filled"; `log.synthesized` exists for gufo only ("basalt has no such marker"). This keeps the docs aligned with the shipped no-fabrication discipline instead of implying universal data.

**D7 — Russian terminology normalized to the Latin-anchored form.** `inference-бэкенд` / `inference-сервер` (already the convention in 01) over the calque `бэкенд инференции`; identifiers, endpoints, config keys, locale keys and FR ids stay Latin in every language. Rationale: translatable prose, untranslatable tokens — grep must work across all three files.

## Risks / Trade-offs

- [Docs re-describe behavior that later changes] → every statement carries a code/spec anchor in the brief, and D4's re-derivation step is part of the closing pass, not the drafting pass; drift is detectable by re-running the D3 gates plus the anchor greps.
- [Trilingual drift: a later edit lands in one language only] → the parity sweep is cheap and deterministic (counts + depth sequence + row sets); any language lagging another fails it visibly.
- [Append-only numbering (`FR-15`, `§7.14`, `§4.5`, `§5.4`) reads out of topical order] → accepted trade-off: dead cross-references are worse than non-adjacent ordering; a future restructure can renumber deliberately with links fixed.
- [Lane reports are claims, not evidence — one lane in this run reported edits that were not on disk] → completion is asserted only from `git diff`/`grep` output re-read after writers settle, never from a lane's own summary.
- [Adding `gufo.*` next to `basalt.*` makes the READMEs' mutual-exclusion text contradict itself if left as "exclusive with `llama:`"] → the `basalt.*` row was extended to `llama:` / `gufo:` in all three languages, and the row sets were diffed to confirm the three tables stayed identical.

## Migration Plan

1. Land the 12 markdown changes (no runtime artifact, no build step, no config migration; `frontend/dist` untouched).
2. Confirm no non-markdown path changed: `git diff --name-only` must list exactly the 12 files.
3. Rollback is `git revert` of the docs commit — there is no state to unwind and no spec to un-sync (`skip_specs: true`, no delta specs).

## Open Questions

Deferred deliberately, each already scoped as a separate follow-up change rather than folded in here:

- `config/hosts.example.yaml` comments basalt `slow_interval` as `/props + /v1/models`, but `BasaltPoller._poll_slow` also fetches `/v1/status` + `/metrics`.
- 02's YAML example inherits `interval: # /health + /slots polling interval`; the fast cycle polls `/slots` only — `/health` is used solely by detection.
- READMEs claim a "bilingual interface (English / Русский)" while the app ships en/ru/zh; screenshots also predate the backend work.
