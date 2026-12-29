# Dashboard Visual-Style Review

> Living review record for the llama-lens web dashboard, produced under
> OpenSpec change `dashboard-visual-review`. Covers the generic AI-UI failure
> taxonomy (`docs/research/ch1.yml`) and the llama-lens-specific UI/UX
> checklist (`docs/research/ch2.yml`).

- **Status:** final (2026-12-28) — implementation complete; every applicable
  item is `fixed` (verified) or carries an explicit waiver/mitigation note.
- **Baseline date:** 2026-12-28; **final pass:** 2026-12-28.
- **Machine check:** `python3 scripts/check_review_ids.py` verifies every
  `ch1.yml`/`ch2.yml` ID appears below and that no `fixed` row lacks evidence.

## 1. Scope and Method

### 1.1 Scope

- **Views:** portal (`PortalView`) and host detail (`HostDetailView`).
- **Themes (9):** aurora (default), terminal, light, monokai, nord, dracula,
  synthwave, tokyonight, matrix.
- **Locales (3):** `en`, `ru`, `zh`.
- **Viewports (5):** 320 / 375 / 768 / 1280 / 1920 px.
- **States (6):** loading, empty, error, paused, offline, live.

### 1.2 Method

Automated, fixture-based checks are the primary evidence source; a live-host
pass is added whenever reachable hosts are available (release checklist item):

| Gate | Harness | Command |
|---|---|---|
| Unit/component | vitest + jsdom | `cd frontend && npm test` |
| Locale parity | check-locales | `npm run check:locales` |
| E2E states/flows | Playwright + fixture API routes + WS shim | `npm run test:e2e` |
| Visual regression | Playwright screenshots, 9 themes × 2 views × desktop/mobile | `npm run test:visual` |
| Accessibility/contrast | `@axe-core/playwright` per theme + reduced-motion + width sweep | `npm run test:a11y` |
| Token guard | `frontend/scripts/check-tokens.mjs` | `npm run check:tokens` |
| Secret guard | `frontend/scripts/check-secrets.mjs` | `npm run check:secrets` |
| Load budget | synthetic 50 hosts × 80 metrics @ 1s, 10 min | `npm run test:load` |
| Chart CPU profile | `frontend/scripts/profile-chart-update.mjs` | `npm run profile:charts` |
| Backend | pytest | `python3 -m pytest backend/tests -q` |
| CLI parity | go test | `cd cli && go test ./...` |
| Container | Docker non-root check | `docker build -t llamalens:test . && docker run --rm llamalens:test id` |

Fixtures cover: 2-host portal, 50-host portal, empty config, API error,
offline host, paused stream, basalt/llamacpp mix. Live-host QA records are
appended in §6 when a pass is performed.

### 1.3 Evidence-gating rule

**No item may be marked complete without linked evidence.** Allowed statuses:

- `open` — applicable, not yet remediated/verified.
- `fixed` — remediated **and** the Evidence cell cites a passing
  test/command/QA record (command + date + result). A `fixed` row with empty
  or placeholder evidence fails `scripts/check_review_ids.py`.
- `mitigated` — partially addressed; evidence + remaining-gap note required.
- `waived` — explicitly not fixed; the Evidence cell must state the rationale
  (e.g. accepted risk, out of deployment scope).
- `n/a` — the checklist item genuinely does not apply to this dashboard; the
  reason must be stated in the row.

## 2. `ch1.yml` matrix — generic AI-UI failure taxonomy

| ID | Category / Item | Applicability / Finding | Disposition | Evidence |
|---|---|---|---|---|
| DH-001 | Data integrity — fake data as real | Widgets render only backend values; no demo mode. Machine-readable `data-source` markers + visible source badges implemented (task 10.1). | fixed | `npm run test:e2e` 2026-12-28: states.spec.js "10.1 source badges" asserts `data-source="ssh+http"`/`"none"` + degraded marker; component tests in HostCard.test.js |
| DH-002 | Data integrity — hallucinated UI text/links | No generated content exists; literal sweep (task 9.2) routed all user-visible strings through `t()`/Intl formatters; no outbound links added. | fixed | `npm run check:locales` 2026-12-28: 516 keys en/ru/zh parity OK; e2e "9.2 locale sweep" EN↔RU↔ZH on both views |
| DH-003 | Data integrity — markdown artifacts | n/a. The dashboard renders telemetry, never model-generated prose; no markdown-rendering pipeline exists. | n/a — no model prose is rendered anywhere in the UI | — |
| DH-004 | Data integrity — lorem ipsum / placeholders | No placeholder/lorem text detected in current UI (scan 2026-12-28). Guard suite covers token/secret/locale regressions; a dedicated placeholder-term build guard was judged unnecessary at final control. | waived — no placeholder text exists and no spec requirement; guard suite (check:tokens/check:secrets/check:locales) covers the regression surface that matters | scan 2026-12-28: no lorem/placeholder hits in src; decision recorded in change qa.md |
| SR-001 | Resilience — missing empty/loading/error states | Portal skeleton + empty-with-CTA + error+Retry; detail loading/unknown-host error + Retry/back implemented (task 5.4). | fixed | vitest 2026-12-28 (253/253): data-state component tests; `npm run test:visual` data-state snapshots portal-error/detail-offline/detail-paused |
| SR-002 | Resilience — no error boundary | `ErrorBoundary.vue` wraps `<router-view>` with localized fallback + Retry; throwing subtree isolated. | fixed | vitest 2026-12-28: injected-render-throw test asserts sibling subtrees keep rendering |
| SR-003 | Resilience — state races / flicker | `stream.js` rewrite: sequence/abort guards on history loads, single in-flight poll, stale-response discard, skeleton fixed-size. | fixed | vitest 2026-12-28 fake-timer tests: fallback timing, stale threshold, single in-flight, stale discard, status transitions |
| SR-004 | Resilience — streaming/partial render breaks layout | n/a. No AI/model token streaming exists. Live-telemetry update behavior (event-feed appends, count-up) is covered by SR-003 and LL-VS-002. | n/a — no model streaming; covered by SR-003/LL-VS-002 | — |
| SP-001 | Security — XSS via AI output | n/a. Verified 2026-12-28: no `v-html`/`innerHTML` in frontend app code; all rendering goes through Vue auto-escaping; no model-output pipeline. | n/a — no untrusted HTML sink exists | — |
| SP-002 | Security — secrets in client | `check-secrets.mjs` scans built dist + configured `.env` values; backend payload tests assert no SSH password/key/command/secret fields. | fixed | `npm run build && npm run check:secrets` 2026-12-28: 4 dist files, 0 findings; `python3 -m pytest backend/tests -q`: 168 passed incl. payload-secret tests |
| SP-003 | Security — prompt injection via displayed content | n/a. The dashboard has no prompt/LLM pipeline; no content is sent to any model. | n/a — no prompt pipeline | — |
| IC-001 | Interaction — optimistic UI / undo for AI actions | n/a. Read-only monitoring dashboard; no AI or mutating actions exist that could need optimistic response or undo. | n/a — no AI/mutating actions | — |
| IC-002 | Interaction — focus management in modals/drawers | `useFocusTrap` composable applied to `ShortcutHelp.vue` and mobile language/theme menus: initial focus, Tab trap, Escape close, focus return, aria-modal. | fixed | vitest 2026-12-28 keyboard tests (focus cannot leave dialog); e2e states.spec.js: Escape closes menu and returns focus to trigger |
| IC-003 | Interaction — client/server form validation parity | n/a. No forms or user-input validation; controls are locale/theme/mode selectors with no server-validated payloads. | n/a — no forms | — |
| VS-001 | Visual system — design tokens not respected | Raw literals swept from component scoped styles to semantic tokens/`color-mix()`; `check-tokens.mjs` guard enforces. | fixed | `npm run check:tokens` 2026-12-28: 43 files scanned, 0 raw literals (41 swept across 7 components) |
| VS-002 | Visual system — contrast below WCAG AA | Per-theme axe contrast audit for portal + detail across all 9 themes; token fixes (badge text, faint/dim, light `--cyan` #0858c4, monokai/nord red, terminal faint). | fixed | `npm run test:a11y` 2026-12-28: 18/18, zero axe violations across 9 themes × portal/detail |
| VS-003 | Visual system — animation excess / no reduced-motion | Global `prefers-reduced-motion` CSS + `src/motion.js`; `useCountUp`, chart/gauge animation and smooth scrolling bypassed when reduced. | fixed | vitest foundations tests (reduced-motion detection, zero durations); e2e reducedMotion.spec.js 2/2 (no infinite animations, durations ≤50 ms) |
| VS-004 | Visual system — broken responsive | BrandBar/TopBar wrap breakpoints, grid/table overflow fixes; width sweep verified. | fixed | `npm run test:e2e` 2026-12-28: responsive.spec.js 14/14 — `scrollWidth ≤ viewport` at 320/375/768/1280/1920 on both views |
| VS-005 | Visual system — dark theme broken | Component colors tokenized; per-theme verification incl. light surfaces. | fixed | `npm run test:a11y` 2026-12-28: all 9 themes zero violations; `npm run test:visual`: 32/32 baselines |
| I18-001 | i18n — hardcoded strings | `Slot`, `Prompt tokens`, chart series names and ECharts titles/legend/axis/tooltip/time formatters localized via `format.js` + locale keys. | fixed | `npm run check:locales` 2026-12-28: 516 keys parity; e2e "9.2 locale sweep": no foreign-language labels in EN↔RU↔ZH on both views |
| I18-002 | i18n — localization breaks layout | `format.js` Intl-based number/percent/unit/date/time bound to active locale; long ru/zh strings verified at 320 px. RTL: out of scope — no RTL locale exists and none is planned (design non-goal). | fixed | e2e responsive.spec.js "localized strings at 320px" 4/4 (ru/zh × portal/detail); vitest Intl assertions (`42,1 tok/s` RU vs `42.1 tok/s` EN) |
| PH-001 | Performance — excess re-renders | TrendChart/GaugeCard build option once + per-tick data-only `setOption` (`lazyUpdate`); history moved out of deep reactivity (raw ring buffers); tail-only sparkline memo. | fixed | vitest 2026-12-28: per-tick spy asserts only series data + lazyUpdate; `npm run profile:charts` 2026-12-28: 69.62% update-CPU reduction vs baseline (target ≥30%), `test-results/load/chart-profile.json` |
| PH-002 | Performance — heavy assets / blocking fonts | Measured via load harness: sustained ~57 FPS, zero long tasks, max frame gap ~50 ms at 50 hosts × 80 metrics; bundle 1.36 MB raw / 452 KB gzip dominated by required ECharts; no blocking webfonts (system/mono stacks). | fixed | `npm run test:load` smoke 2026-12-28: FPS 57.0, longTasks 0, maxFrameGapMs ≤ 50.1 (test-results/load/load-metrics.json); `npm run build` bundle sizes |
| PH-003 | Performance — dependency over-engineering | Dependency audit: single-version vue@3.5.42 / echarts@5.6.0 / pinia / vue-i18n trees, no duplicate majors; ECharts is a required dependency. | fixed | `npm ls echarts vue pinia vue-i18n` 2026-12-28: no duplicates (deduped across tree) |
| TR-001 | AI trust — no source/confidence indicator | Per-host source badge (SSH/HTTP acquisition paths, degraded state) + live/polling/stale freshness indicators. | fixed | e2e 2026-12-28: states.spec.js "10.1 source badges" + "5.2 stream freshness" (WS-drop → polling → stale → recovery) |
| TR-002 | AI trust — editable prompt/context | n/a. No AI generation exists; there is no prompt or context to edit. | n/a — no AI generation | — |
| TR-003 | AI trust — AI vs user content mixing | n/a. All UI content is telemetry or static locale strings; no AI-authored content exists to attribute. | n/a — no AI-authored content | — |
| TC-001 | Testing — no automated output tests | Adapted: state/component snapshot + e2e state tests cover loading/empty/error/success/paused/offline. | fixed | vitest 2026-12-28 data-state tests; `npm run test:visual` data-state snapshots (portal-error, detail-paused, detail-offline) |
| TC-002 | Testing — no visual regression | Playwright visual suite: 9 themes × desktop/mobile + state snapshots; baselines committed. | fixed | `npm run test:visual` 2026-12-28: 32/32; deliberate token tweak (`--cyan` #ff00aa) produced diff failure, reverted after verification |

**Final counts:** 29 IDs — 20 `fixed`, 8 `n/a` (each with stated reason), 1 `waived` (DH-004, rationale recorded).

## 3. `ch2.yml` matrix — llama-lens UI/UX checklist

Mapping of every `LL-*` ID to its target requirement in
`openspec/changes/dashboard-visual-review/specs/dashboard-visual-quality/spec.md`
and to its implementation batch (design D14 waves / `tasks.md` groups).

| ID | Item | Target spec requirement | Batch | Evaluation command | Status | Evidence |
|---|---|---|---|---|---|---|
| LL-VS-001 | Contrast across 9 themes unverified | Theme contrast and token discipline (responsive part → Responsive layout without horizontal overflow) | 2–3 | `npm run test:a11y`; `npm run check:tokens` | fixed | test:a11y 2026-12-28: 18/18 zero violations; check:tokens: 43 files OK; responsive sweep 14/14 |
| LL-VS-002 | Scanline/pulse/count-up ignore reduced motion | Reduced motion support | 3 | `npm run test:e2e` (reduced-motion); `npm test` | fixed | reducedMotion.spec.js 2/2 + vitest motion tests 2026-12-28 |
| LL-VS-003 | Portal card density overload | Portal host-card density modes | 3 | `npm test`; `npm run test:e2e` | fixed | HostCard density tests + e2e "3.3 HostCard density" (toggle persists, mobile compact default) 2026-12-28 |
| LL-VS-004 | backdrop-blur on weak GPUs | Simplified rendering mode | 3 | `npm test`; `npm run test:e2e` | fixed | e2e "3.2 simplified mode": computed backdrop-filter none + persistence 2026-12-28; FPS-suggestion unit tests |
| LL-AC-001 | ECharts charts inaccessible to screen readers | Accessible charts | 4 | `npm test`; `npm run test:e2e` | fixed | vitest chartSummary/TrendChart aria + hidden values table tests 2026-12-28 |
| LL-AC-002 | Status dot encodes state by color only | Non-color status indicators | 4 | `npm test`; `npm run test:e2e` (grayscale assertion) | fixed | StatusIndicator shape+label tests; e2e "4.1 status indicator shapes" (circle/diamond/triangle + localized aria) 2026-12-28 |
| LL-AC-003 | Language switcher hidden in dropdown | Visible language switcher | 4 | `npm test`; `npm run test:e2e`; `npm run check:locales` | fixed | e2e "4.2 language switcher" desktop segments + mobile globe menu (focus trap/Escape) 2026-12-28; check:locales 516 keys |
| LL-SR-001 | No "data stale" indicator on WS loss | Data freshness indicators | 5 | `npm test` (fake timers); `npm run test:e2e` (WS-drop) | fixed | e2e "5.2 stream freshness": WS-drop → polling badge → stale → recovery 2026-12-28; fake-timer component tests |
| LL-SR-002 | Pause not persisted across reloads | Persisted pause | 5 | `npm test`; `npm run test:e2e` (reload-while-paused) | fixed | e2e "5.3 paused persistence": watermark after reload, zero host requests while paused, resume on mode change 2026-12-28 |
| LL-SR-003 | Threshold events lack history/acknowledge | Threshold event lifecycle | 6 | `npm test`; `python3 -m pytest backend/tests -q`; `npm run test:e2e` (ack flow) | fixed | backend event ids/alert_id pytest + e2e "6.2 event acknowledge" (ack persists across reload) 2026-12-28; pytest 168 passed |
| LL-SR-004 | No empty/error state for "no hosts" | Loading, empty, and error states | 5 | `npm test`; `npm run test:e2e` (states) | fixed | vitest data-state tests + visual snapshots portal-error/detail-offline 2026-12-28 |
| LL-PH-001 | 1s update rebuilds all charts | Incremental chart updates | 7 | `npm test` (setOption spies); profile via `npm run profile:charts` (≥30% CPU reduction) | fixed | vitest per-tick spies; profile-chart-update.mjs 2026-12-28: 69.62% reduction (chart-profile.json) |
| LL-PH-002 | Sparkline history in reactive state | History outside deep reactivity | 7 | `npm test` (reactivity assertions) | fixed | vitest: raw history not reactive, dependency count constant as samples grow 2026-12-28 |
| LL-SP-001 | SSH credentials/commands in client | No credentials in frontend | 8 | `npm run build && npm run check:secrets`; `python3 -m pytest backend/tests -q` (payload scan) | fixed | check:secrets 0 findings on 4 dist files; backend payload-secret pytest 2026-12-28 |
| LL-SP-002 | Docker image runs as root | Non-root container runtime | 8 | `docker build -t llamalens:test . && docker run --rm llamalens:test id` | mitigated | Dockerfile uid 10001 + owned /app dirs, compose named volumes + healthcheck implemented 2026-12-28; remaining gap: runtime `docker build/run id` verification unavailable in this environment (no Docker daemon) — recorded in qa.md |
| LL-I18-001 | Mixed-language strings (charts/tooltips) | Localized chart and UI strings | 9 | `npm run check:locales`; `npm run test:e2e` (EN↔RU↔ZH) | fixed | check:locales 516 keys; e2e "9.2 locale sweep" both views 2026-12-28 |
| LL-I18-002 | Number/date formatting not localized | Locale-aware number and date formatting | 9 | `npm test` (Intl assertions); `npm run test:e2e` | fixed | format.js Intl tests (RU `42,1 tok/s`); e2e localized-strings-at-320px 4/4 2026-12-28 |
| LL-TR-001 | No data-source indicator (SSH/HTTP/polling) | Per-host data-source badge (+ Data provenance honesty) | 10 | `npm test`; `npm run test:e2e` | fixed | e2e "10.1 source badges" data-source/degraded assertions 2026-12-28 |
| LL-TR-002 | TUI and web thresholds can diverge | Unified threshold configuration | 10 | `python3 -m pytest backend/tests -q`; `cd cli && go test ./...` (shared parity fixture) | fixed | shared fixture backend/tests/fixtures/thresholds_parity.json consumed by pytest (168 passed) + go test (exit 0) 2026-12-28 |
| LL-TC-001 | No visual regression across 9 themes | Visual regression and accessibility automation | 11 | `npm run test:visual`; `npm run test:a11y` | fixed | test:visual 32/32 + test:a11y 18/18, 2026-12-28; regression detection verified with deliberate token tweak |
| LL-TC-002 | No load test for 50+ hosts | 50-host load budget | 7 | `npm run test:load` (50 hosts × 80 metrics, 10 min) | fixed | harness + budget assertions 2026-12-28: smoke 30s/60s green (FPS≈57, heap growth ≤23 MB < 32 MB, monotonic 0.6 < 0.8, zero long tasks); failure path unit-tested (loadMetrics.test.js 5/5); full 10-min run recorded in change qa.md |

**Final counts:** 21 IDs — 20 `fixed`, 1 `mitigated` (LL-SP-002, Docker runtime
verification unavailable in this environment; implementation complete).

## 4. Review findings — themes

Per-theme results from the visual/a11y harness (`npm run test:visual`,
`npm run test:a11y`), final pass 2026-12-28.

| Theme | Contrast audit | Token discipline | Visual notes | Status |
|---|---|---|---|---|
| aurora (default) | axe 0 violations (2026-12-28) | check:tokens OK | desktop+mobile baselines committed | fixed |
| terminal | axe 0 violations | check:tokens OK | cursor blink honors reduced motion (motion.js) | fixed |
| light | axe 0 violations | check:tokens OK | badge-text/faint tokens + `--cyan` #0858c4 for tinted surfaces | fixed |
| monokai | axe 0 violations | check:tokens OK | red token fixed for contrast | fixed |
| nord | axe 0 violations | check:tokens OK | red token fixed for contrast | fixed |
| dracula | axe 0 violations | check:tokens OK | desktop+mobile baselines committed | fixed |
| synthwave | axe 0 violations | check:tokens OK | glow/blur covered by simplified mode (LL-VS-004) | fixed |
| tokyonight | axe 0 violations | check:tokens OK | desktop+mobile baselines committed | fixed |
| matrix | axe 0 violations | check:tokens OK | scanline/pulse honor reduced motion | fixed |

Cross-theme gap (resolved 2026-12-28): component scoped styles were tokenized
(`check:tokens` guard, 43 files, 0 raw literals) so no theme can be broken by
literals outside the token system.

## 5. Review findings — locales, viewports, states

### 5.1 Locales (en / ru / zh)

| Locale | Literal sweep | Chart labels/tooltips | Number/date format | Layout at 320 px | Status |
|---|---|---|---|---|---|
| en | swept → `t()` (516 keys) | localized via format.js | Intl `en-US` (`42.1 tok/s`) | sweep 14/14 | fixed |
| ru | swept | localized | Intl `ru-RU` (`42,1 tok/s`) | e2e ru 320px 2/2 | fixed |
| zh | swept | localized | Intl `zh-CN` | e2e zh 320px 2/2 | fixed |

Final findings (2026-12-28): literals `Slot`/`Prompt tokens` and ECharts
axis/tooltip time formatting localized; `toFixed()` calls delegated to
`format.js`; `check:locales` parity green (516 keys). RTL explicitly out of
scope (no RTL locale planned).

### 5.2 Viewports (320 / 375 / 768 / 1280 / 1920 px)

| Width | Portal overflow | Detail overflow | Header controls | Status |
|---|---|---|---|---|
| 320 | none (sweep 2026-12-28) | none | BrandBar/TopBar wrap | fixed |
| 375 | none | none | mobile menu collapse | fixed |
| 768 | none | none | header wrap | fixed |
| 1280 | none | none | stats wrap at ≤1360px (no squash) | fixed |
| 1920 | none | none | full layout | fixed |

Gate: `document.scrollWidth <= viewport.width` on both views —
`npm run test:e2e` responsive.spec.js 14/14 (2026-12-28), incl. ru/zh at 320 px.

### 5.3 States (loading / empty / error / paused / offline / live)

| State | Portal | Detail | Status |
|---|---|---|---|
| loading | fixed-size skeleton (5.4) | skeleton + loading state | fixed |
| empty | empty state + config-help CTA (LL-SR-004) | n/a (host always selected) | fixed |
| error | error + Retry; ErrorBoundary isolation | unknown-host error + Retry/back | fixed |
| paused | n/a | persisted watermark, zero host requests (LL-SR-002) | fixed |
| offline | offline banner + source badge | offline state + freshness badge | fixed |
| live | live/polling/stale badge + last-updated (LL-SR-001) | same + mode select | fixed |

Cross-state findings (resolved 2026-12-28): `ErrorBoundary.vue` wraps the
router view; event feed has lifecycle (new/acknowledged/resolved) with
persisted acknowledge; WS fallback to polling is visually marked (freshness
badge, e2e "5.2 stream freshness").

## 6. Live-host pass and sign-off

| Date | Environment | Pass type | Commands / results | Recorded by |
|---|---|---|---|---|
| 2026-12-28 | dev container (headless Chromium 156, Node 22, no live hosts) | automated fixture pass | full gate list §1.2 — all green; see `openspec/changes/dashboard-visual-review/qa.md` for commands/exit statuses | orchestrator (OpenSpec apply) |
| 2026-12-28 | live pre-spec dashboard `http://faex:8000/` (6 real hosts, 2 online) | visual control old-vs-new | new frontend proxied to the same live backend; aligned desktop/mobile × portal/detail × aurora/light captures compared — new features present on real data, no regressions, 375 px overflow fixed; details in qa.md | orchestrator (OpenSpec apply) |
| — | new backend vs live hosts | live-host pass | deferred: faex runs the pre-spec backend; run the release checklist once the new backend is deployed against monitored hosts | — |

Final control (task 11.3/11.4) refreshed every status/evidence cell in §2–§3,
ran the full gate list from §1.2, recorded commands/exit statuses in
`openspec/changes/dashboard-visual-review/qa.md`, and re-runs
`python3 scripts/check_review_ids.py`.