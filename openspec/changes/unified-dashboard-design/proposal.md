# Proposal

## Why

The basalt web-dashboard source catalog (`docs/research/basalt-dashboard-catalog.md`, decision D22) ranked 12 port-candidates for llama-lens, and the decisions log accumulated more: D16 (the "Log Live" badge is cosmetically wrong for API-synthesized state) and D19 #5 (no normalized cached-token mapping). They currently sit in `docs/decisions.md` as "candidate for a future change" entries with no plan that would ever consume them. This change consolidates them into one portfolio.

A user directive governs the scope: every pattern SHALL work for both inference backends (llama.cpp and basalt) wherever possible — one unified presentation layer, data-driven rendering with graceful degradation where a backend does not supply the fields, instead of per-backend special cases.

## What Changes

- Add a new capability `unified-dashboard-display` covering catalog candidates 1–10, formulated backend-agnostically:
  - qualifier labels (window/scope chips) under hero speed numbers;
  - heat-scale coloring of live tok/s figures, normalized per host against the session best;
  - 60-second micro-charts with hover readout under hero numbers;
  - context-composition stacked bar (cached / read / generated) per slot;
  - speculative-decoding detail: acceptance position histogram + tokens/step, rendered when position-level draft data is present;
  - footer log/event ticker + session totals strip;
  - keyboard navigation layer with visible hints;
  - data-source labeling on the live-task badge (log vs API-synthesized) — fixes the D16 deviation for both backends;
  - robustness patterns: clipboard copy with fallback for plain-HTTP LAN deployments, and the never-fabricate discipline (fields a backend does not send are hidden, never rendered as made-up figures).
- Modify `basalt-metrics-polling`: the basalt poller SHALL derive per-slot cached-token counts (cached vs freshly-read prompt tokens from `reused` / `prompt_tokens`) and emit them as normalized slot fields — feeding the stacked bar and giving stats and display one shared contract field (closes D19 #5).
- Unified rendering rule: render-when-present, hide-when-absent. llama.cpp hosts keep their current behavior; all payload changes are additive.
- Deferred to a future change (recorded here, not implemented): the pricing/totals cost dialog (self-contained cost-model feature), screensaver/idle branding + share-card PNG (catalog #11), RTL + 10 locales (catalog #12; llama-lens ships 3), hex expert map / Salty / Bench (not portable as-is per the catalog).
- Assessed as mostly already in place, no delta: view lifecycle (polling pauses on hidden tab since v1.1.0; Vue route-scoped components) and combined snapshot stream (`/ws/portal` 1 s push with backoff reconnect). Residual gaps are recorded in design.md.
- Out of scope: the basalt `prompt_speed` derivation fix (D23/D24, in flight as a separate atomic change) and the code-hygiene wave (comment language, stale docstrings).

## Capabilities

### New Capabilities
- `unified-dashboard-display`: how the dashboard presents inference metrics and interactions uniformly across backends — hero qualifiers, heat coloring, micro-charts, context composition bar, speculative-decoding detail, footer ticker and totals, keyboard layer, data-source labeling, robustness patterns, and locale coverage for every new string.

### Modified Capabilities
- `basalt-metrics-polling`: slot normalization gains cached-token derivation — per-slot cached/processed prompt-token counts emitted as normalized fields (additive requirement; existing requirements unchanged).

## Impact

- Backend: `backend/pollers/basalt_api.py` (cached-token normalized fields), `backend/monitor.py` / `backend/api.py` (session totals and session-best exposure in overview/history payloads if not already present), `backend/store.py` (history series, additive only).
- Frontend: `HostDetailView.vue` (hero cards, footer), `LlamaStateCard.vue` (data-source badge), slot views (stacked bar, acceptance histogram), new small components (micro-chart, ticker, heat-scale helper); locales `en.js` / `ru.js` / `zh.js` — every new string in all three files per the AGENTS.md rule.
- API: additive keys only (per-slot cached counts, totals, session best); no breaking changes; llama.cpp host payload shapes unchanged except additive keys.
- External: no new dependencies — micro-charts hand-rolled SVG (catalog pattern) or existing ECharts, decided in design.md; monitored hosts unaffected (same read-only endpoints).
- Docs: CHANGELOG entry; no structural AGENTS.md change.