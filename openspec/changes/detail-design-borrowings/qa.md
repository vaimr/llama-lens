# QA — detail-design-borrowings

## Environment

Live-host visual QA against basalt (`http://rtx:8080/`, basalt 0.10.0, model
`qwen4-a3b-ud-q4_k_m-35b-rtx`) using a temporary gitignored `config/hosts.yaml`
(basalt-only, isolated `LLAMALENS_DATA_DIR`, SSH intentionally unauthenticated)
and a local llama-lens server on `127.0.0.1:8123`. A real llama.cpp host is
still unreachable from this environment (`ai.lan` DNS fails), so llama.cpp
paths (log-prefill last-request fallback, hidden explorer) remain covered by
the synthetic component tests.

## Live basalt pass (Playwright, desktop 1600×1000 and narrow 420×900)

- Sticky tabs rendered 7 entries with live counters and no fabricated badges:
  `LIVE OVERVIEW | LIVE GENERATION TASKS 2 | MODEL & SLOTS 2 |
  ENGINE & TELEMETRY 12 | SYSTEM RESOURCES | PROCESSES 1 | HISTORICAL TRENDS`
  (GPU tab correctly absent while SSH is offline).
- Active-tab underline follows scroll position; after scrolling to each of
  tasks/system/model/engine/processes/trends the correct tab is active, and
  clicking a tab activates + anchors its section.
- Hero figures dominant: computed hero number font-size 43.2px at 1600px
  viewport, thin uppercase labels, reduced glow (no fixed cyan halo).
- Compact last-request strip rendered under the hero from live telemetry:
  `LAST REQUEST 149,339 prompt · read 0.19s · 99% cached · 5,674 out ·
  223.9 t/s · TTFT 0.23s`.
- Request explorer: 12 rows, filters `All 12 / Active 0 / Errors 0`, search
  `zzzz-not-found` → empty-state message; selecting a row opened the detail
  pane with field-gated metadata (Time, Endpoint, Slot, Finish `stop`,
  Duration, TTFT, Prompt, Cached `15,551 (38%)`, Read, Read time, Read speed,
  Output, Decode, Draft len, Draft acceptance `91 / 140 (65%)`) and Copy
  control.
- Queue block rendered the explicit `Queue is empty` line (API reported
  `queued: 0`); queue-unknown case remains hidden (component test).
- Keyboard layer: `?` opened the help overlay, `Esc` closed it, number keys
  activated sections (with input blur respected); footer legend showed
  `j k navigate | 1–7 sections | c copy | ? help`.
- No page errors. Console only shows the pre-existing WS handshake failure of
  this environment (python `websockets` package absent → 404 handshake), with
  the polling fallback engaging as designed.

## Issues found and fixed during this QA pass

1. **Scroll-spy picked the wrong tab** — section DOM order differs from tab
   order, and the spy chose the last passed tab in tab order rather than the
   closest passed section. Fixed in `HostDetailView.updateActiveTabFromScroll`
   (nearest-top selection); verified across all six scroll targets plus tab
   clicks.
2. **Narrow-viewport horizontal overflow** (570px at 420px viewport) —
   sources: TopBar right cluster, `.task-row`/`.model-grid` grid items with
   default `min-width: auto`, `SlotTable` track `minmax(420px, 1fr)`, footer
   ticker without `min-width: 0`. Fixed via TopBar ≤720px rules (hide temp
   badge/status badges/clock, clamp selects), grid-item `min-width: 0`,
   `minmax(min(420px, 100%), 1fr)`, ticker ellipsis chain. Result: horizontal
   overflow 0px at 420×900 and at 1600×1000.

## Automated checks (current)

- Frontend suite (`cd frontend && npm test`) — **68 passed** (11 files).
- Locale parity (`npm run check:locales`) — **407 keys** in en, ru, zh.
- Production build (`npm run build`) — exit 0.
- Backend suite (`python3 -m pytest backend/tests -q`) — **144 passed**
  (backend untouched by this change).
