# Proposal

## Why

The live basalt dashboard (`http://rtx:8080/`) is not valuable because it
invents new telemetry — llama-lens already ingests basalt's status, telemetry
and slot data. It is valuable because its detail page makes that data easier to
read: a dominant hero strip, compact recent-request exploration, restrained
separators/accents, and discoverable keyboard affordances. llama-lens currently
exposes the same data through visually heavier, disconnected sections and a
read-only request table, so the information is present but slower to scan.

The user approved borrowing design proposals 1–8 from that dashboard. They must
remain unified for llama.cpp and basalt: data-driven components hide absent
fields and never fabricate queue state, request lifecycle, timings, cache hit
rates, or keyboard affordances.

## What Changes

- Make the host-detail hero visually dominant without changing the data
  contract: larger tabular figures, thinner labels, more whitespace, subtler
  borders/fills, and reduced secondary glow using theme tokens rather than
  fixed colors.
- Add a sticky section tab bar to the host detail page with data-driven
  counters and a thin underline indicator. Tabs scroll horizontally on mobile
  and expose numbered keyboard navigation.
- Replace the recent-requests table with a master-detail explorer: search,
  `All / Active / Errors` counters, clickable request rows, and a detail pane
  for timings, prompt/cache/read values, decode rate, TTFT, and draft data.
  Lifecycle classification uses only actual request fields supplied by the
  backend.
- Add a compact last-request summary under the hero numbers for the newest
  telemetry request, with a llama.cpp log-prefill fallback. Hidden when neither
  source exists.
- Expand the footer keyboard legend (`j`/`k`, numbered tabs, `c` copy, `?`
  help) and add a help overlay.
- Restructure responsive behavior so the hero collapses cleanly, tabs remain
  usable on small screens, and footer/request controls wrap instead of
  overflowing.
- Add an explicit queue-empty line only when the API reports queue state
  (`queued: 0` or a queue array); absent queue data remains hidden.

## Capabilities

### Modified Capabilities

- `unified-dashboard-display`: host detail hero, sticky navigation, request
  master-detail, last-request strip, keyboard legend/help overlay, restrained
  visual treatment, responsive behavior, and hide-when-absent rules for
  basalt-only fields.
- `basalt-dashboard-display`: queue state and recent-request presentation for
  basalt hosts gain explicit empty states and lifecycle-aware exploration.

## Impact

- Frontend: `HostDetailView.vue`, `BarCard.vue`, `GaugeCard.vue`,
  `DetailFooter.vue`, `EventFeed.vue`, `EngineTelemetryPanel.vue`, new helper
  `detailDesign.js`, new components `DetailTabs.vue`, `LastRequestBar.vue`,
  `RequestExplorer.vue`, and `ShortcutHelp.vue`.
- Theme CSS: `frontend/src/theme/global.css` gains restrained accent/hairline
  tokens and reduced default glow; 9-theme cascade remains intact.
- i18n: every new string added to `en.js`, `ru.js`, and `zh.js`.
- API/backend: no payload changes; this borrows presentation from data llama-lens
  already exposes.
- Tests: frontend vitest coverage for request classification, explorer, tabs,
  help overlay, footer legend, keyboard map, queue empty/hidden state, and
  locale parity.
