# Proposal

## Why

llama-lens monitors three inference backends today (llama.cpp, basalt, gufo), but the project's documentation still describes a llama.cpp-only product. The three READMEs (`README.md` zh, `docs/README.en.md`, `docs/README.ru.md`) carry a single `basalt.*` row in the config table, no `gufo:` section, no `llama.backend` value list, and no mention of either backend in the intro/feature bullets — and all nine numbered design docs (`01-requirements`, `02-architecture`, `03-ui-and-interaction` × en/ru/zh) have **zero** mentions of basalt or gufo. The requirements doc's own header mandates it: "Any requirement changes must first update this document, then modify the code" — the backend support shipped without that update. Users configuring basalt/gufo hosts cannot discover the config schema or feature behavior from the docs.

## What Changes

Documentation-only change across 12 markdown files. No code, API, payload, or locale-string changes (en/ru/zh UI strings for basalt/gufo already shipped; `AGENTS.md` and `CHANGELOG.md` are already current).

- **READMEs (zh/en/ru)** — extend the intro/feature bullets and title framing from "llama.cpp-only" to three supported backends; complete the config table: add a `gufo.*` row mirroring the existing `basalt.*` row (normalized alias, `backend` forced to gufo, no `/health` probe needed, mutually exclusive), document `llama.backend` values `auto | llamacpp | basalt | gufo`, note the gufo `process.name` default; add a short "supported backends / auto-detection" description.
- **01-requirements × 3 languages** — update Background/Objectives and Functional Requirements to cover multi-backend monitoring: backend auto-detection order (`/health` basalt marker → `/v1/models` `owned_by == "gufo"`), `llama:`/`basalt:`/`gufo:` config sections, dialect-specific metrics (basalt slot normalization; gufo prompt-only context math, speculative decoding, `/metrics`-derived acceptance), and the corresponding data-item inventory additions.
- **02-architecture × 3 languages** — update the collection layer (§4) with the poller architecture as built: `BasaltPoller` (`basalt_api.py`, JSON `/slots` `/props` `/v1/models` `/v1/status` `/metrics`) and `LlamaPoller` gufo dialect (no separate class), the `/metrics` Prometheus text reader (`_prom.py`), config parsing of the three sections (`backend/config.py`), and data-model additions (`llama.telemetry.*`, `mtp_acceptance` history series).
- **03-ui-and-interaction × 3 languages** — document the backend-aware UI as built: backend badges on portal card and detail header, Engine & Telemetry section with hide-when-absent blocks, gufo engine blocks and trends header naming, slot draft-acceptance display, and the API-synthesized live-state badge (gufo emits no recognized log lines).
- **Language parity** — every addition lands in all three language versions of each doc with equivalent content (zh in root/`01-需求文档` etc., en, ru); the README cross-links already cover the three languages.

Out of scope (observed adjacent staleness, deliberately not folded in): the READMEs' "bilingual interface (English / Русский)" claim vs. the actual three locales, screenshots refresh, and any other pre-basalt/gufo drift in the design docs. Flagged here so a future change can pick it up.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None — no spec-level behavior changes. Backend support behavior is already specified by existing main specs (`inference-backend-detection`, `basalt-metrics-polling`, `basalt-telemetry`, `basalt-dashboard-display`, `gufo-metrics-polling`, `gufo-dashboard-display`, `unified-dashboard-display`); this change only brings documentation files in line with that shipped behavior. This is the pure-docs opt-out case: the change sets `skip_specs: true` in its `.openspec.yaml`.

## Impact

- Files touched (12, all markdown): `README.md`, `docs/README.en.md`, `docs/README.ru.md`, `docs/01-requirements.{en.md,требования.ru.md,需求文档.md}`, `docs/02-architecture.{en.md,архитектура.ru.md,架构设计文档.md}`, `docs/03-ui-and-interaction.{en.md,и-взаимодействие.ru.md,UI与交互设计文档.md}`.
- No backend/frontend/CLI code, no config templates, no locale files, no tests affected.
- Ground truth for wording: `AGENTS.md`, `CHANGELOG.md` (basalt/gufo entries), `config/hosts.example.yaml`, existing main specs under `openspec/specs/`, and the shipped implementation (`backend/pollers/`, `backend/config.py`, frontend components).
- Risk: content drift if docs describe behavior that later changes; mitigation is grounding every statement in shipped code/specs rather than memory.