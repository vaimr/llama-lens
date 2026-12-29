# Proposal

## Why

The dashboard is a broad visual surface — portal and host detail, nine themes,
three locales, 1-second live data, canvas charts — built through AI-assisted
changes. Two checklists now exist as research inputs but are not applied:
`docs/research/ch1.yml` is the generic AI-UI failure taxonomy (data integrity,
states/resilience, security, interaction, visual system, i18n, performance, AI
trust, testing/CI), and `docs/research/ch2.yml` is the llama-lens-specific
UI/UX improvement checklist. Several ch2 items are visibly open in the current
code: no `prefers-reduced-motion` handling, no axe/visual-regression or
50-host load coverage, status dots encode state by color only, charts have no
screen-reader alternative, pause is not persisted, charts rebuild `setOption`
every second, number formatting is hardcoded to `en-US`, the Docker image runs
as root, and thresholds are duplicated between backend config and the Go TUI.
Without a traceable review and remediation pass, these defects remain
untracked and can regress.

## What Changes

- Add a visual-style review record `docs/dashboard-visual-review.md` covering
  both dashboard views across all 9 themes, 3 locales, 5 viewport widths
  (320/375/768/1280/1920), and loading/empty/error/paused/offline/live states.
  It records findings for every `ch1.yml` category/item and a remediation
  matrix for every `ch2.yml` item (`LL-*`) with status, evidence, and
  disposition; items cannot be marked complete without evidence.
- Remediate every `ch2.yml` item and applicable `ch1.yml` findings:
  - **Visual system**: WCAG AA contrast audit per theme (axe-core zero
    contrast violations, tokens adjusted where needed); token-only colors;
    `prefers-reduced-motion` disables decorative/JS animation; portal host
    cards get compact (default) vs expanded modes persisted in localStorage;
    simplified mode disables blur/glow with FPS-based suggestion; mobile-first
    responsive layout with no horizontal overflow.
  - **Accessibility**: chart `aria-label` + hidden data table (or equivalent)
    for every chart; shape/icon status indicators independent of color;
    visible language switcher (`EN | RU | ZH`) on desktop and globe-labeled
    control on mobile; focus-trapped help overlay returning focus to trigger.
  - **State/real-time**: explicit `polling`/`stale` freshness badge with
    last-updated timer on both views; persisted pause with watermark and no
    requests until resumed; threshold event lifecycle with start time,
    duration, status (`new`/`acknowledged`/`resolved`) and Acknowledge;
    portal loading skeleton, empty state with CTA, error state with Retry;
    route/widget error boundary; stable skeleton sizing (CLS < 0.1).
  - **Performance**: incremental ECharts updates (`lazyUpdate`/data-only
    `setOption`), sparkline last-point updates, history outside deep Vue
    reactivity (ring buffer/`markRaw`/`shallowRef`), tested with 50 hosts × 80
    metrics at 1s (FPS ≥ 30, no leaks, CPU budget).
  - **Security/deployment**: built-bundle scan fails on credential/private-key
    material; backend payload/API tests prove no SSH credentials leave the
    server; Docker image runs as non-root (uid ≠ 0) with read-only config
    mounts and working healthcheck.
  - **i18n**: all ECharts labels/tooltip/legend strings localized through
    `t()` in all three locales; numbers/dates/times via `Intl.NumberFormat` /
    `Intl.DateTimeFormat` bound to the active locale (RU `42,1` vs EN `42.1`).
  - **Trust/control**: per-host-card source badge (`SSH`/`HTTP`/`degraded`
    plus `polling <interval>`/`stale` freshness state); single threshold
    source exposed by backend and consumed by both web and TUI with a parity
    test.
  - **Testing/CI**: Playwright visual-regression baselines per theme (portal
    + detail, desktop + mobile) and axe checks; deterministic fixture harness
    without live hosts; load test; `qa.md` evidence record.

## Capabilities

### New Capabilities
- `dashboard-visual-quality`: visual-style review traceability and the
  dashboard's visual, accessibility, state/resilience, performance, security,
  i18n, threshold-parity, and verification guarantees derived from
  `ch1.yml` and `ch2.yml`.

### Modified Capabilities

(none — the three existing specs cover backend detection, basalt polling, and
basalt display; this change adds the cross-cutting visual-quality capability.)

## Impact

- Review/docs: new `docs/dashboard-visual-review.md`; update `AGENTS.md`
  testing/conventions and `CHANGELOG.md`; OpenSpec `qa.md` verification record.
- Frontend (`frontend/src/`): `stream.js`, `utils.js`, `i18n.js`, `theme/*` +
  9 theme CSS files, `App.vue`, `PortalView.vue`, `HostDetailView.vue`,
  `BrandBar.vue`, `TopBar.vue`, `HostCard.vue`, `LanguageSwitcher.vue`,
  `ThemeSwitcher.vue`, `TrendChart.vue`, `GaugeCard.vue`, `BarCard.vue`,
  `EventFeed.vue`, `LlamaStateCard.vue`, `SlotTable.vue`, `ShortcutHelp.vue`,
  `ErrorBoundary.vue` (new), `StatusIndicator.vue` (new), locale files
  (`en.js`/`ru.js`/`zh.js`); new e2e/visual/a11y/load test harness and
  scripts; new devDependencies: Playwright + `@axe-core/playwright`.
- Backend (`backend/`): additive snapshot/portal fields (thresholds, intervals
  if needed), event `id`/alert linkage, non-secret payload tests; Dockerfile
  + `docker-compose.yml` non-root runtime.
- CLI (`cli/`): optional panel-backed resolved thresholds with Go parity test.
- API: additive fields only; no breaking changes to existing payload shapes.
- External: Playwright browser download for e2e tests (dev/CI only); no new
  runtime dependency in the shipped app; Docker image gains a non-root user.
