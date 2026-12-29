# Design

## Context

See `proposal.md` for motivation and `specs/dashboard-visual-quality/spec.md`
for the behavioral contract. Current-state map from code inspection:

- **Frontend architecture**: Vue 3 + Vite, no pinia. `frontend/src/stream.js`
  owns `useHostStream` (WS `/ws/hosts/{id}`, fallback polling 1s, user modes
  `ws|1s|2s|5s|paused`) and `usePortalStream` (WS `/ws/portal`, 2s polling).
  Mode/paused live only in memory. `HostDetailView.vue` stores history in a
  deep `ref`, polls `/history` every 5s, and renders 13 ECharts canvases plus
  inline SVG microcharts.
- **Theme system**: `frontend/src/theme/index.js` defines 9 themes and chart
  colors; `global.css` + 8 theme CSS files define CSS tokens. Component scoped
  styles still contain hardcoded `rgba()/#hex` colors (e.g. `HostCard.vue`,
  `BrandBar.vue`, `StatsPanel.vue`, `LlamaStateCard.vue`). `.glass` and several
  headers use `backdrop-filter: blur(...)`; keyframes exist for `dangerPulse`,
  `dotPulse`, `shimmer`, `slideIn`, terminal cursor; there is no
  `prefers-reduced-motion` rule and no simplified mode.
- **Accessibility**: no focus trap in `ShortcutHelp.vue`; status `.dot` uses
  color only; charts are canvas/inline SVG without aria labels or text
  alternatives; `LanguageSwitcher.vue` is a `<select>`; several literal
  labels remain (`Slot`, `Prompt tokens`, chart series names `gen`/`prompt`).
- **Events/state**: `backend/events.py` emits in-memory events
  `{ts, level, type, msg, data}` (deque maxlen 200) and alerts carry
  `data.metric`/`data.level`/`data.recovered`, but there is no event id or
  alert→recovery linkage. `EventFeed.vue` is a raw stream without lifecycle,
  duration, or acknowledge. Portal has a text-only placeholder, no loading
  error state/retry; `App.vue` has no error boundary.
- **Performance**: `TrendChart.vue` calls
  `chart.setOption(buildOption(), { replaceMerge: ['series'] })` on every
  series change; `GaugeCard.vue` rebuilds gauge option on value change;
  `usePortalStream` holds host arrays (including `speed_spark`) in a deep
  `ref`; `useCountUp` animates every number with rAF.
- **i18n**: custom `t()` + locale parity script; `fmtNum` hardcodes `en-US`,
  `fmtTimeShort`/`fmtClock` manually build time strings, many components call
  `toFixed()` directly; `echarts-dark.js` has hardcoded axis time formatting
  and chart series labels are only partly localized.
- **Thresholds**: backend `config.DEFAULT_THRESHOLDS` + per-host merge;
  snapshot contains evaluated `alerts` only; frontend hardcodes 80/90 in
  `HostCard.vue` and 65/80 in `LlamaStateCard.vue`, plus fixed gauge zone
  fractions in `theme/index.js`; `cli/internal/model/alerts.go` duplicates
  `DefaultThresholds`, and the CLI reads no shared config.
- **Security/deploy**: snapshot/portal summaries currently avoid SSH config,
  but no test/scan guards against regressions. `Dockerfile` has no `USER`, and
  `main.py` writes `logs/llamalens.log` and `data/stats.json`; compose mounts
  `config/hosts.yaml`/`.env` read-only and `./logs` read-write.
- **Tests**: vitest unit tests (13 files) and pytest backend tests; no
  Playwright/axe/visual regression/load suite, no CI in repo, no token/
  credential static checks.

Constraints: Python 3.9 compatibility; async logging only; 3 locales
(`en`, `ru`, `zh`) for every new user-visible string; frontend tests must run
in jsdom and e2e must not require live llama.cpp/basalt hosts; no breaking API
changes (additive fields only); preserve the 9-theme visual identity and
existing llama.cpp/basalt backend symmetry.

## Goals / Non-Goals

**Goals:**

- Produce a complete, evidence-backed review record for `ch1.yml` + `ch2.yml`.
- Turn every `ch2.yml` item into a verified behavior with automated guards
  where technically possible.
- Keep changes incremental and compatible: existing configs, payloads, hosts,
  and user workflows keep working; new API fields are additive.

**Non-Goals:**

- No new themes, no visual redesign/rebrand, no replacement of Vue/ECharts.
- No server-side user accounts, auth, or persistent server-side ack storage
  (ack is stored client-side; events remain in-memory as today).
- No full app-shell redesign beyond responsive header/menu needs and a
  focus-trapped help dialog.
- No RTL/extra locales; the three existing locales remain.
- No changes to baseline alert defaults, polling architecture, or backend
  data collection semantics (except additive threshold/event metadata).

## Decisions

### D1. Review record as a living matrix

Create `docs/dashboard-visual-review.md` with:

- scope/method and environment (fixture-based automated checks + live host
  pass when available);
- a `ch1.yml` table: every ID → applicability, finding, disposition, evidence;
- a `ch2.yml` table: every `LL-*` ID → target requirement, implementation
  batch, verification evidence (test/command/QA record), status;
- review findings for each width/theme/locale/state and sign-off date.

Status values: `open`, `fixed`, `mitigated`, `waived` (with rationale), `n/a`
(ch1 item genuinely not applicable, e.g. markdown/AI-text items because the
dashboard has no model-generated prose). Implementation tasks update the table
after their evidence exists; final QA re-runs the gates and records commands in
`openspec/changes/dashboard-visual-review/qa.md`. This provides the "контроль
с исправлением замечаний" traceability without inventing a second tracking
system.

Alternative: tracking only in `tasks.md` checkboxes — rejected because it
loses the ch1/ch2 ID mapping and evidence.

### D2. Playwright + axe deterministic harness

Add devDependencies `@playwright/test` and `@axe-core/playwright`; tests live
under `frontend/e2e/`. Run against `vite preview` of the production build with
a deterministic fixture layer:

- `page.route('**/api/**', ...)` serves canned portal/detail/history/stats/
  events payloads for scenarios (2 hosts, 50 hosts, empty, error, offline,
  paused, basalt/llamacpp mix);
- an init-script WebSocket shim (or Playwright routeWebSocket) feeds the same
  fixture snapshots every second for WS connections and can drop/reopen on
  demand;
- theme/locale set via `localStorage` (`llamalens.theme`, `llamalens-lang`)
  and viewport projects (desktop 1280×800, mobile 390×844).

Test suites:

- `visual.spec.js`: portal + host detail screenshots for all 9 themes on
  desktop and mobile; baselines stored under `frontend/e2e/__screenshots__/`;
  `toHaveScreenshot` fails on unexpected diff.
- `a11y.spec.js`: axe scan on portal + detail for all 9 themes (zero
  violations, contrast included); reduced-motion emulation asserts no
  infinite animations and count-up instant; width sweep 320/375/768/1280/1920
  asserts `scrollWidth <= innerWidth`.
- `states.spec.js`: loading/empty/error/paused/offline/ack flows.
- `load.spec.js`: synthetic 50 hosts × 80 metrics at 1s (see D10).

Scripts in `frontend/package.json`: `test:e2e`, `test:visual` (updates/diffs),
`test:a11y`, `test:load` (configurable duration, default 600s), `check:tokens`,
`check:secrets`. Add `.github/workflows/visual-quality.yml` (repo remote is
GitHub) running unit tests, locale parity, build, e2e visual/a11y, token and
secret scans on PR, uploading Playwright report/diff screenshots as artifacts;
the 10-minute load job runs in the same workflow (or nightly/manual via
`workflow_dispatch`, documented). Update `AGENTS.md` testing section.

Alternative: Storybook-based screenshots — rejected; no Storybook exists and
the real routes with fixture network exercise actual data/theme behavior.

### D3. Theme contrast and tokenized styles

- Extend semantic tokens in `global.css` (`--surface-raised`,
  `--border-subtle`, `--border-strong`, `--focus-ring`, `--text-disabled`,
  `--disabled-bg`, etc.) and define per-theme overrides where needed; keep
  existing token names working.
- Sweep component/view scoped styles replacing raw color literals with tokens
  or `color-mix()`; keep color definitions only in theme files (`global.css`,
  per-theme CSS, `theme/index.js` chart themes).
- Add `scripts/check-tokens.mjs`: scans `src/components`, `src/views` (and
  non-token theme CSS) for `#rgb`/`#rrggbb`/`rgba?()`/`hsla?()`/named color
  literals; allow token definitions and chart-theme module. Fails non-zero on
  hits; seeded test verifies detection.
- Run axe contrast per theme; adjust theme token values until zero
  contrast violations. Disabled controls get explicit disabled styling
  (`aria-disabled`/`disabled`) with ≥3:1 boundary/accent or strong pattern
  difference from enabled state.

Alternatives: only tweaking failing CSS ad hoc (rejected — regressions
return); adding Stylelint plugin (rejected — repo has no linter toolchain;
small Node script matches existing `check-locales.mjs` style).

### D4. Motion preferences and simplified mode

- Add global `@media (prefers-reduced-motion: reduce)` block in `global.css`
  disabling animations/transitions on all elements and pseudo-elements
  (`animation: none !important; transition: none !important;
  scroll-behavior: auto !important;`) and hiding non-essential motion; keep
  functional visibility. Terminal cursor blink, `dangerPulse`, `dotPulse`,
  `shimmer`, `slideIn` are covered by the global rule.
- Add `frontend/src/motion.js` exporting `prefersReducedMotion()` (reads
  `matchMedia`, safe in jsdom) and helpers. `useCountUp` sets value directly
  when reduced motion is active. `HostDetailView.scrollToSection` uses
  `behavior: 'auto'` when reduced. `baseOption`/`gaugeOption` accept/receive
  reduced-motion flag and set `animation:false` (base already false; gauge
  becomes false).
- Add settings state (`frontend/src/settings.js`, persisted
  `llamalens.simplified`): toggled from `ThemeSwitcher` or a small header
  toggle; sets `document.documentElement.dataset.simplified = 'true'`.
  CSS under `html[data-simplified='true']` removes `backdrop-filter` and
  `box-shadow` glow effects (`--glow: none`, etc.), and `global.css` `.glass`
  uses a `--blur` token so simplified mode can zero it.
- FPS monitor: lightweight rAF sampler when document visible; aggregate over
  ~3–5s; if average < 30 FPS and portal renders ≥20 cards, show a dismissible
  non-blocking banner offering to enable simplified mode. Unit-test the
  sampler/threshold logic with mocked rAF/time; e2e asserts suggestion appears
  under synthetic frame throttling or unit path. Do not auto-enable.

Alternative: auto-enable simplified mode (rejected — surprising); read-only
toggle only (rejected — does not meet low-FPS suggestion requirement).

### D5. Responsive layout and card density

- `HostCard.vue` gains explicit `density` state: compact shows header (status
  shape, name, backend badge, alert count), model line, token speed, and GPU
  utilization rows; expanded additionally shows prefill, sparkline, CPU, memory,
  VRAM text, and connection notes. A small button toggles compact/expanded
  (`aria-expanded`, `@click.stop` so the card link does not navigate).
- Persistence: `localStorage['llamalens.portal.density']` (`compact` default
  if unset). On mobile-width (`matchMedia('(max-width: 768px)')`) initial
  default is compact; explicit user toggle still allowed. Add i18n labels for
  toggle/state in all 3 locales. `PortalView` renders skeleton cards in the
  same grid/min-height as real cards.
- Responsive sweep: fix BrandBar/TopBar/DetailFooter/StatsPanel wrapping and
  gaps at 320/375/768; remove fixed widths where they cause overflow; allow
  horizontal scrolling only inside tables/tabs/feed where intended, not on
  `document`. Keep `body { overflow-x: clip/hidden }` only after layout fixes
  so scrollWidth is genuinely ≤ viewport.
- Header language control changes per D6; theme switcher/language control
  collapse into a mobile menu/globe popover so BrandBar/TopBar fit 320px.

### D6. Accessibility components and chart alternatives

- `StatusIndicator.vue`: SVG shape per state — online circle + check, offline
  diamond + cross, warning triangle + exclamation; colored via theme tokens
  plus shape; `role="img"` + localized `aria-label`; used by `HostCard`,
  `TopBar`, and any status `.dot`. Grayscale test asserts shape/path presence;
  component test asserts accessible label per state/locale.
- `LanguageSwitcher.vue`: desktop renders segmented buttons for all supported
  locales (`EN | RU | ZH`) directly in header (BrandBar; TopBar detail also);
  mobile renders a globe-icon button opening a focus-trapped menu with locale
  buttons; `aria-pressed`, `aria-expanded`, `aria-label` localized. Add keys
  to en/ru/zh.
- `ShortcutHelp.vue` and mobile locale menu use a shared `useFocusTrap`
  composable: focus first focusable on open, trap Tab/Shift+Tab, Escape
  closes, restore focus to trigger; `aria-modal="true"`/dialog role; backdrop
  click closes. Unit tests keyboard navigation and focus restoration.
- Charts:
  - `frontend/src/chartSummary.js` computes localized summary from series:
    latest/avg/min/max and trend direction (`up`/`down`/`flat`) with
    `t('chart.*')` keys.
  - `TrendChart.vue` wrapper gets `role="img"`/`aria-label` summary, hides
    canvas from AT (`aria-hidden` on chart body/canvas) and renders an
    `sr-only` table (last N points, e.g. 20; localized column headers) with
    axis values/dates formatted via D12. Summary updates when samples change.
  - `GaugeCard.vue`/`BarCard.vue` inline SVG sparklines/microcharts get
    `role="img"` + localized aria-label (metric, window, avg/latest/trend);
    decorative paths hidden. `SlotTable` composition/histogram blocks get
    role/label and textual alt; `EventFeed`/lists already semantic.
  - Add `.sr-only` utility in `global.css`.
- ECharts accessibility module is intentionally not the sole mechanism: hidden
  table + explicit label is deterministic in jsdom and screen readers.

### D7. Streaming state, freshness, pause, and request hygiene

Refactor `stream.js` into explicit state machines while preserving existing
mode strings and APIs:

- `useHostStream(hostId)`:
  - Persist mode/paused: `localStorage['llamalens.mode.' + hostId]` (or
    `paused` key); initialize before first connect. If restored `paused`, do
    not open WS/start poll; expose `snapshot=null`, `mode='paused'`; watermark
    must render outside `v-if="snap"`.
  - On WS close: set `connected=false`; immediately start fallback polling at
    the active/manual interval (default 1s) while reconnecting WS with existing
    backoff; stop fallback polling on successful WS open. Manual `1s/2s/5s`
    start polling without WS. This makes the polling badge appear within one
    interval (stricter than the old 3-failure delay).
  - Expose `transport`/`pollIntervalMs`, `lastUpdated` (epoch seconds/ms),
    `stale` derived with a 1s tick (`now - lastUpdated > 2 * interval`),
    `status: 'loading'|'ready'|'error'`, `error`, `retry()`.
  - Guard polling with a single in-flight request/sequence id (no overlapping
    interval ticks); ignore stale responses; aborts on unmount.
- `usePortalStream()`: same `lastUpdated`, `pollIntervalMs=2000`, `stale`,
  `status`, `error`, `retry`; stop timers/reconnect cleanly. Expose `connected`
  and `mode`-like transport (`ws`/`polling`).
- Freshness UI: `BrandBar` (portal) and `TopBar` (detail) show:
  live/WS badge when connected; yellow `polling` badge including interval
  (`polling · 2s`) when in polling; gray `stale` badge when stale; last-updated
  age/timer (e.g. `updated 3s ago`) always visible for live/polling. Add
  localized strings.
- Pause persistence: when paused, persist and render watermark on detail; resume
  clears storage and reconnects.

Alternatives: keeping memory-only state (rejected — spec); showing badge only
after 3 failed WS reconnects (rejected — exceeds one-interval requirement).

### D8. Event lifecycle and acknowledge

- Backend `EventDetector.emit` assigns a monotonic `id` per event (in-memory
  sequence; additive field). `check_alerts` stores the active alert event id
  per metric; recovery events include `data.alert_id` and keep `metric`,
  `recovered:true`. `list()` returns events unchanged plus these additive
  fields; existing tests/consumers unaffected.
- Frontend `frontend/src/eventLifecycle.js` builds view rows from events +
  current time: maps alert events (`type==='alert'`, `recovered===false`) with
  matching recovery by `alert_id`; derives status
  `new → acknowledged → resolved` (ack persists, resolution comes from
  recovery; a resolved event stays acknowledged/resolved style); start = alert
  `ts`; duration = (recovery ts or now/snapshot ts) − start. Non-alert events
  keep plain rows. Stable key uses event id (fallback ts+index for old payload).
- Ack storage: `localStorage['llamalens.eventAck.' + hostId]` map of event id →
  ack timestamp; pruning keeps last 200; safe try/catch for privacy mode.
- `EventFeed.vue` alert rows show status badge, start time, duration, and
  `Acknowledge` button (localized in en/ru/zh); acknowledged rows stay visible
  with distinct styling (check icon/muted border) and no button; resolved rows
  show resolution style + frozen duration. Feed still supports `j/k` navigation
  and auto-scroll rules. Add unit tests for lifecycle mapping, persistence,
  and rendering; backend tests for event ids/alert_id linkage.

Alternative: server-side ack endpoints/persistence — rejected for scope;
events themselves are in-memory and reset on backend restart, so client ack
persistence matches existing lifecycle.

### D9. Loading/empty/error states, error boundary, request races

- Reuse stream `status`/`error`/`retry` (D7). `PortalView.vue`:
  - initial `loading` → skeleton cards with fixed min-height matching
    real cards;
  - `error` → error panel with message + Retry button (retries stream);
  - `ready` + zero hosts → empty state with icon/illustration, explanation, and
    an actionable CTA button that opens an in-app config-help dialog showing
    `config/hosts.yaml` / example command (no dead external link); include
    documentation text; all localized;
  - `ready` + hosts → existing grid.
- `HostDetailView.vue`: initial skeleton; if overview fetch fails / unknown host
  (404), show error state with Retry + back-to-portal link; keep unreachable
  banner for offline hosts; ensure no snapshot blank screen.
- `EventFeed`, `SlotTable`, panels already have empty placeholders; add
  error/loading fallback only where a view can be blank.
- Add `ErrorBoundary.vue` using `onErrorCaptured` returning false, renders
  localized fallback card with Retry button that remounts subtree; wrap
  `<router-view />` in `App.vue` (and optionally major detail sections).
  Unit test injects a throwing child and asserts fallback + sibling alive;
  Retry remounts.
- Race/CLS: guard REST history load with sequence id + AbortController; ignore
  responses from stale `window`; single in-flight per polling interval;
  skeleton dimensions match final layout; verify CLS <0.1 in e2e/Perf (or
  fixed-size assertions + visual check).

### D10. Rendering performance and history storage

- `TrendChart.vue`: build full option once per series-shape/theme change;
  on data update call `chart.setOption({ series: props.series.map(...) }, {
  lazyUpdate: true })` updating only data (and name only if changed), without
  rebuilding axes/grid/tooltip/markLine config; keep `animation:false`.
  Detect structural changes (series count/name/color/markLine) to perform a
  full option update only then. Unit test spies `setOption` and asserts the
  per-tick call contains only series/data and `lazyUpdate:true`.
- `GaugeCard.vue`: create gauge once; subsequent value updates call
  `setOption({ series: [{ data: [{ value }] }] }, { lazyUpdate: true })`;
  theme/zone structural changes rebuild. `BarCard`/sparklines update computed
  path from memoized spark arrays; unchanged sample timestamps skip render.
- History storage: introduce `frontend/src/historyStore.js` (plain ring buffer
  class, non-reactive) or wrap raw API arrays with `markRaw`/`shallowRef`;
  reactive state exposes only last timestamp/value/revision + summary. Portal
  `usePortalStream` stores host list shallowly (`shallowRef`) and marks
  nested arrays raw where no component mutates them; `HostCard` sparkline
  summary derived from raw arrays. Chart series passed to ECharts as plain
  arrays (no deep watchers). Test asserts reactive dependency count /
  `isReactive` on raw history is false and stable across sample pushes.
- Load test (D2): 50 hosts × 80 metrics fixture over 1s WS for 10 minutes;
  Playwright/Chromium collects rAF FPS, `Performance.getMetrics` (TaskDuration/
  ScriptDuration → CPU%), memory (`performance.memory`/CDP), render timing;
  asserts FPS ≥30, no monotonic heap growth, CPU within budget (<5% target
  measured over steady state; document environment). Short duration override
  for local smoke; CI runs full 10min job (or scheduled/dispatched).
- Verification: profile baseline vs new chart update CPU via test harness
  timing; record ≥30% reduction in `docs/dashboard-visual-review.md`/`qa.md`.

### D11. Security and non-root container

- `frontend/scripts/check-secrets.mjs`: builds/scans `frontend/dist` for
  private-key blocks (`-----BEGIN ... PRIVATE KEY-----`), credential-like
  assignments (`password`, `passwd`, `secret`, `api_key`, `private_key`,
  `sshpass`, `IdentityFile`), and actual configured env values from `.env` when
  present; intentionally does not flag generic `ssh` UI labels (there are
  legitimate strings like `SSH disconnected`). Seeded fixture test asserts
  detection; script exits non-zero on findings; add `npm run check:secrets`
  after build.
- Backend tests assert serialized portal summary, host overview/WS snapshot,
  `/api/health`, `/api/stats` contain no `password`, `key_path`, private key
  material, SSH command strings, or configured secret values (walk dict keys
  recursively; verify payloads only contain expected host fields).
- Dockerfile: create system user/group `llamalens` uid/gid 10001, create
  `/app/logs` and `/app/data` owned by it (copy `frontend/dist` and backend
  with ownership), keep build/install as root, then `USER 10001:10001` before
  `EXPOSE`/`HEALTHCHECK`/`CMD`. Update `docker-compose.yml`: config and `.env`
  remain `:ro`; use a named volume for `/app/logs` (and data if needed) owned
  by the app user, or document host-dir ownership; verify healthcheck works
  non-root. Add Docker verification command in tasks/QA:
  `docker build -t llamalens:test . && docker run --rm llamalens:test id`
  (expect uid ≠ 0) and compose health check.

Alternative: `USER nobody` with bind mounts (rejected — `/app/logs` bind may
be unwritable; explicit uid + named volume is predictable).

### D12. Localization and locale-aware formatting

- Extend `i18n.js`/new `frontend/src/format.js`:
  - locale tag map `{ en: 'en-US', ru: 'ru-RU', zh: 'zh-CN' }`;
  - `formatNumber(value, { minimumFractionDigits, maximumFractionDigits })`
    using `Intl.NumberFormat(currentLocaleTag, ...)`;
  - `formatUnit(value, digits, unit)` (speed/percent helpers) so RU renders
    comma decimals; `formatPercent`;
  - `formatDateTime(tsSeconds, opts)` / `formatTime(tsSeconds)` using
    `Intl.DateTimeFormat(currentLocaleTag, ...)`;
  - update `fmtNum`, `fmtTimeShort`, `fmtClock` in `utils.js` to delegate to
    these helpers; active locale is tracked reactively.
- Sweep templates/scripts for user-visible `toFixed()` calls and hardcoded
  literals (`Slot`, `Prompt tokens`, chart series names `gen`/`prompt`/`GPU`/
  `n_tokens`, etc.); move strings to locale files with `chart.*`/`slotTable.*`
  keys in all 3 locales. Technical field names (`n_ctx`, `tok/s`) may stay as
  unit/field notation but labels around them localize.
- ECharts: `TrendChart`/`baseOption` receive localized axis/tooltip/time
  formatters (`formatTime`, `formatNumber`) and localized series names; legend
  uses localized names; tooltip formatter formats time/number with Intl.
  Gauge labels/aria strings localized. Ensure no stale English text remains
  when switching locale; add tests rendering charts with ru locale and
  asserting localized labels/format.
- Keep `npm run check:locales` parity green for all new keys.

### D13. Unified threshold source and parity

- Backend: add resolved thresholds to payloads:
  - `snapshot` top-level `thresholds` (per-host merged map) and
    `inverted_metrics` list (additive);
  - `portal_summary` same fields per host;
  - `GET /api/thresholds` returns `{hosts: {id: {thresholds,
    inverted_metrics}}}` for standalone TUI consumption.
  Existing `alerts` evaluation unchanged.
- Frontend: remove hardcoded comparisons:
  - `HostCard` GPU bars/values use thresholds passed from portal summary
    (fallback only if old payload lacks thresholds); `LlamaStateCard` MTP
    class uses thresholds/inverted flag; `HostDetailView` passes threshold-
    derived gauge zone fractions/colors to `GaugeCard` for MTP/other gauges
    instead of fixed 65/80 values (theme colors still from tokens).
  - `HostCard`/`LlamaStateCard` tests with overridden thresholds assert
    expected level/color.
- CLI: add `--panel-url` and `--host-id` flags (or `--thresholds-url`) to
  fetch `/api/thresholds` at startup/reconnect; `cfg.Config` holds resolved
  thresholds + inverted map; `model.World` passes them to `EvaluateAlerts`
  (defaulting to embedded defaults when not panel-backed, for standalone use).
  `alerts.go` uses configurable thresholds rather than global map in `World`.
- Parity test: shared fixture `backend/tests/fixtures/thresholds_parity.json`
  with threshold overrides + sample metric values + expected levels; pytest
  evaluates through backend `evaluate_alerts`, Go test loads same fixture and
  evaluates through CLI model; both must match. API test verifies override
  appears in overview/portal/`/api/thresholds`, and frontend unit test uses
  same resolved thresholds; e2e/fixture verifies color/level updates when
  config changes.

Alternative: keep default map duplicated with comments — rejected; drift
already exists as a risk and ch2 requires one source.

### D14. Verification and rollout

- Order waves: (1) review record baseline + test harness/scans; (2) visual
  tokens/reduced motion/simplified/responsive/card density; (3) accessibility
  (status shapes/language switcher/chart alternatives/focus trap); (4)
  state/freshness/pause/event lifecycle/empty-error/error boundary; (5)
  performance history/chart/load; (6) security/Docker/thresholds/i18n; (7)
  final full gates and matrix update.
- Each task includes its focused check; final verification runs:
  `cd frontend && npm test`, `npm run check:locales`, `npm run build`,
  `npm run test:e2e` / `test:a11y` / `test:visual` / `test:load` (as
  applicable), `npm run check:tokens`, `npm run check:secrets`,
  `python3 -m pytest backend/tests -q`, `cd cli && go test ./...`, plus Docker
  non-root check and review matrix audit.
- CI workflow added; update `AGENTS.md` (new scripts/tools/CI note) and
  `CHANGELOG.md`.

## Risks / Trade-offs

- [Theme token edits change visual identity or fail contrast unexpectedly] →
  Change tokens minimally, run axe per theme and review screenshot baselines;
  record before/after diffs in review/QA.
- [Playwright screenshots across 9 themes × 2 views × 2 viewports are slow
  and can be flaky] → Deterministic fixtures, fixed clocks/animations disabled
  in candidate screenshots, wait for fonts/layout; upload artifacts; allow
  per-project subsetting.
- [50-host 10-minute load test is environment-sensitive] → Measure steady-state
  FPS/CPU/memory in headless Chromium on CI, use configurable duration for
  smoke local runs, record environment alongside results; fail only on clear
  budget breach.
- [Client-side event acknowledge can desync if backend restarts/resets event
  ids] → Key ack storage by event id + ts, prune old entries, graceful fallback
  for id-less legacy payloads; document in review record.
- [Threshold API coupling between panel and TUI] → Optional panel-backed mode,
  embedded defaults remain fallback; shared parity fixture blocks drift.
- [Docker non-root breaks host bind-mounted logs/data] → Name volumes and set
  ownership in image; document migration note for existing deployments.
- [Hardcoded formatting/test expectations break when switching to Intl] →
  Update unit tests to locale-aware expectations with explicit locale set and
  fixed timezone where needed.
- [No live hosts in environment for screenshot/QA] → Fixture-based tests cover
  all states; live-host QA is a release checklist item if hosts are reachable.

## Migration Plan

1. No database/data migration. New backend fields are additive (`thresholds`,
   `inverted_metrics`, event `id`/`alert_id`); existing clients ignore them.
2. Frontend localStorage gains new optional keys; absence yields defaults
   (compact cards, aurora theme, normal motion, no settings).
3. Docker: recreate container after pull so named log volume picks up non-root
   ownership; existing config/.env read-only mounts unchanged. Rollback is
   reverting the image/workflow changes; data/statistics schema unchanged.
4. CLI: new flags optional; without `--panel-url` behavior stays as today
   (embedded defaults).
5. Rollback: each wave is reversible; visual baselines and review record are
   versioned; no schema/state that requires unwinding.

## Open Questions

- Exact final color token values for each theme will be determined by the axe
  contrast measurements during implementation (does not change the spec or
  task breakdown).
- The 5% client CPU budget in the 50-host test may need environment-specific
  calibration once the harness runs in CI; the spec budget remains FPS ≥30,
  stable memory, and agreed CPU budget.
