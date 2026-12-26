# Tasks

## 1. Backend

- [x] 1.1 Test-first: add fixture-backed tests for `/v1/status` and `/metrics` parsing (curated keys, stripped bulky sections, malformed input, request cap) and for `/v1/models` enrichment; verify: targeted pytest green.
- [x] 1.2 Extend slow cycle to poll `/v1/status` and `/metrics` independently with isolated failure handling; verify: endpoint isolation tests green.
- [x] 1.3 Expose additive `llama.status` and `llama.telemetry` keys in monitor snapshot, empty for llama.cpp; verify: additive snapshot tests and full backend suite green.

## 2. Frontend

- [x] 2.1 Build `EngineTelemetryPanel.vue` with hide-when-absent blocks for status, progress, concurrency, KV, capabilities, totals, best, decode gaps, conversation cache, queue, and recent requests.
- [x] 2.2 Wire the panel into `HostDetailView.vue` only when status or telemetry is present; enrich `ModelInfoCard.vue` with status/reasoning/KV/slots/source rows.
- [x] 2.3 Add all new labels to en/ru/zh and component tests covering populated data, empty/partial data, and locale rendering; verify: `npm test`, `npm run check:locales`, `npm run build` green.

## 3. Verification and docs

- [x] 3.1 Live basalt QA: temporary host config, overview payload contains additive keys, browser page renders engine panel, model enrichments, hero/qualifier/spec/footer elements, no raw locale keys.
- [x] 3.2 Update `qa.md` with live basalt pass and current test/locale counts; record decision D26 and CHANGELOG entry; restore temporary config and clean temporary runtime artifacts.
