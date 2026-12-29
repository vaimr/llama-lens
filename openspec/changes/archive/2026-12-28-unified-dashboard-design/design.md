# Design

## Context

See proposal.md — Why. Current state that shapes the approach:

- Frontend: Vue 3 + Vite + ECharts + pinia + vue-i18n; 9 themes; 3 locales (en/ru/zh); host detail page has 8 sections; portal cards already render a 60s sparkline of generation speed; history API serves 300/900/3600s windows; per-host events API + event stream UI exist; WS→polling degradation (1s/2s/4s backoff).
- Backend: two pollers normalized into one dashboard state contract. Basalt emits `n_prompt_tokens_processed` derived from `reused`/`prompt_tokens` (unavailable `reused` currently reads as zero cache); llama.cpp emits `n_prompt_tokens`, `n_decoded`, `n_prompt_tokens_processed`, `n_ctx`; host-level log parsing provides `graphs_reused` (llama.cpp only). Basalt slot extras (`accept_pos`, `accept_hist`, `draft_len`, `drafts_offered/accepted`, `hit`, `state`, …) pass through unchanged.
- Source catalog: `docs/research/basalt-dashboard-catalog.md` (decision D22) — candidates 1–10 in scope, 11–12 deferred.
- Hard constraints: additive-only API payload changes (no shape breaks — D18 regression guard), 9-theme system (basalt's fixed geology palette cannot be copied verbatim), Python 3.9 compat, never fabricate figures, every new string in all 3 locales.

## Goals / Non-Goals

**Goals:**

- One presentation-layer behavior contract that renders identically for both backends whenever the underlying data is equal, and degrades by hiding — never by inventing — when a backend does not supply it.
- Record a per-element portability decision (data source per backend + degradation rule) so implementation is mechanical.
- Keep all backend changes strictly additive payload keys; all rendering changes frontend-only where data already exists.

**Non-Goals:**

- Prefill-rate computation and `prompt_ms` handling (D23/D24) — separate atomic change, explicitly out of scope per proposal.
- Code-hygiene wave from the oracle review (surzhik comments, stale docstrings, trailing whitespace, dangling block) — separate change.
- Pricing dialog, screensaver/share-card (#11), RTL + 10 locales (#12), hex expert map / Salty / Bench — deferred per proposal.
- New history endpoints, new poll channels, or changes to poll cadence.

## Decisions

### D-1. Hero speed qualifiers — snapshot-derived, i18n-side

Qualifiers are composed in the frontend from existing snapshot data (slot counts by phase; push interval as the aggregation window label) and i18n strings. Alternative rejected: backend-composed qualifier strings — couples locale to the poller and duplicates i18n.

### D-2. Heat coloring — backend session-best keys, theme-token ramp

Backend tracks running maxima of generation and prompt/prefill speed per host since monitor start and exposes them as additive overview keys (working names `session_best_gen_tps`, `session_best_prompt_tps`). Frontend maps current/best → ramp position. The ramp is built from per-theme tokens (accent hue + intensity steps), not basalt's fixed palette, because llama-lens ships 9 themes and a fixed palette breaks 8 of them. Alternative rejected: frontend computing best from the history ring — the ring covers only the last hour (`history.llama_points` = 3600 @1s), not the session.

### D-3. Hero micro-charts — reuse portal sparkline pattern, existing history

Hand-rolled SVG sparkline (same pattern as portal cards, no new ECharts instance per hero card), fed by slicing the detail page's existing history series to the last ~60s. Hover readout shows sample value + age. Alternative rejected: new backend 60s endpoint — the history API already serves the needed points; adding an endpoint violates the additive-minimal constraint. Render-skip-unchanged (catalog #10) applies: points array is memoized per sample timestamp so 1Hz snapshots do not re-render the chart when no new sample arrived.

### D-4. Context stacked bar — wire field `n_prompt_tokens_cache`, hide-when-unknown

Normalized cached-prefix count is emitted as `n_prompt_tokens_cache` (llama.cpp naming convention, mirroring the D19 #5 mapping note); freshly-processed count reuses the existing `n_prompt_tokens_processed`. Basalt derives cache from `reused` (delta spec in this change); llama.cpp populates it only when a slot actually exposes cache tokens (most builds do not) — otherwise the field is null and the segment hides. The host-level `graphs_reused` log field is rejected as a source: it is host-level, not per-slot, and journal-only.

### D-5. Speculative-decoding detail — presence-gated rendering

Histogram renders from basalt's passthrough `accept_pos`/`accept_hist` + `draft_len`; tokens-per-step = 1 + draft_len × acceptance (catalog formula). llama.cpp keeps the existing aggregate MTP gauge untouched. Every element is gated on field presence, satisfying the no-fabrication requirement without backend changes for llama.cpp.

### D-6. Footer ticker and totals — reuse existing event data; totals additive if absent

Ticker reuses the event list the detail page already fetches (newest line), no new backend key. Session totals (requests, prompt/generated token counts) come from `HostStats`, which already counts them for basalt and llama.cpp; if the overview payload does not already expose the stats block, it is added as an additive key during implementation. Placement: detail-view footer strip; portal cards unchanged.

### D-7. Keyboard layer — detail view only, no dependencies

Scope: `j`/`k` move event-stream selection on the host detail page, with a visible hint chip near the stream. Guard: shortcuts ignored when `document.activeElement` is an input/textarea/contenteditable. No new npm dependency (no hotkeys library). Alternative rejected: global shortcut manager — overkill for one list surface and risks colliding with browser/OS bindings.

### D-8. Data-source badge — three derived labels (fixes D16)

`LlamaStateCard` derives the badge from (log availability, backend type, degraded diff mode): log stream → "Log Live"; basalt API-synthesized → "API"; llama.cpp slot-diff fallback → "Fallback". Three new i18n strings × 3 locales replace the unconditional "Log Live" label.

### D-9. Clipboard fallback — try/catch chain, no polyfill

Copy controls attempt `navigator.clipboard.writeText`, catch (plain-HTTP origins lack the API) and fall back to a hidden textarea + `execCommand('copy')`, then show copied-feedback from i18n. Applied to all existing copy affordances (model path, request id). Alternative rejected: polyfill dependency — the fallback is ~10 lines and LAN deployments are plain HTTP by design.

### D-10. View lifecycle and combined stream — already implemented, no delta

Tab-hidden pause, `/ws/portal` 1s push with backoff degradation, and route-scoped subscriptions already exist (v1.1.0+). No spec delta; no implementation task beyond regression checks.

### Portability matrix

| # | Element | basalt data | llama.cpp data | Degradation |
|---|---------|-------------|----------------|-------------|
| 1 | Hero qualifiers | slot phases + push interval | same | never degrades |
| 2 | Heat coloring | gen/prompt speeds + session-best keys | same | idle → plain color |
| 3 | Micro-charts | `gen_speed_tps`, prompt-speed history series | same series | no points → chart hidden |
| 4 | Stacked context bar | `reused`→cache, `prompt_tokens`, `generated` | `n_prompt_tokens`, `n_decoded`; cache only if build exposes it | unknown segments hidden |
| 5 | Spec detail | `accept_pos`/`accept_hist`/`draft_len` | aggregate MTP only | histogram basalt-only; aggregate for both; none → unchanged |
| 6 | Footer ticker+totals | events + HostStats | same | no events → placeholder |
| 7 | Keyboard layer | frontend-only | frontend-only | never degrades |
| 8 | Data-source badge | API-synthesized | log / diff fallback | all three labels defined |
| 9 | Clipboard fallback | frontend-only | frontend-only | never degrades |
| 10 | Locale parity | en/ru/zh | en/ru/zh | never degrades |

## Risks / Trade-offs

- [Heat ramp inconsistent across 9 themes] → ramp derived from theme tokens only; visual QA across all 9 themes is a task acceptance criterion.
- [llama.cpp mostly lacks per-slot cache tokens → stacked bar often shows fewer segments there] → accepted degradation; spec mandates hide-not-fabricate; revisit if upstream llama.cpp exposes per-slot cache counts.
- [Micro-chart re-render cost at 1Hz push] → memoize points per sample timestamp, skip render when unchanged (catalog #10).
- [Additive overview keys grow the 1Hz WS payload] → ≤4 new scalar keys; negligible against the 80+ field snapshot; shape unchanged (D18 guard).
- [i18n drift between en/ru/zh] → locale-parity requirement in the spec + explicit checklist task per UI wave.
- [Keyboard shortcuts firing inside inputs] → activeElement guard + dedicated test.

## Migration Plan

Purely additive: no config changes, no data migration, no breaking API changes. Deploy = normal `git pull` + frontend rebuild (`docker compose up -d --build` or `./run.sh`). Rollback = revert the commits; stale clients ignore unknown additive keys.

## Open Questions

- Exact additive key names for session-best and totals: settle during implementation against the current overview payload shape; does not affect specs or task breakdown.
- Whether llama.cpp builds in the field expose per-slot cache tokens: probe at implementation time; the spec already defines behavior for absence (hide).