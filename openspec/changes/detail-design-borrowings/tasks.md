# Tasks

## 1. Host detail presentation shell

- [x] 1.1 Hero cards render dominant tabular numbers with thinner labels, more whitespace, subtle fills/borders, and reduced token-derived glow; verify: `npm run build` compiles the Vue SFCs.
- [x] 1.2 Add stable section ids and a sticky `DetailTabs` component with thin active underline, horizontal scrolling, and counters only when data exists; verify: `detailTabs.test.js`.
- [x] 1.3 Add compact last-request summary under hero numbers using newest telemetry request or llama.cpp last-prefill fallback; verify: `detailDesign.test.js` covers populated and absent fields.

## 2. Request exploration and queue state

- [x] 2.1 Replace the read-only recent-requests table with `RequestExplorer` search, `All / Active / Errors` counters, clickable rows, and a metadata detail pane; verify: `requestExplorer.test.js` covers filters, search, selection, metadata, empty request set, and locales.
- [x] 2.2 Show an explicit queue-empty line only when the API reports queue state (`queued: 0` or a queue array) and keep the block hidden when queue state is absent; verify: `engineTelemetryPanel.test.js`.

## 3. Keyboard and footer

- [x] 3.1 Expand keyboard helpers for numbered tabs, copy, help and escape; keep `j`/`k` owned by `EventFeed` but disable it while help is open; verify: `keyboard.test.js`.
- [x] 3.2 Add a detail-view keyboard legend to the footer and a help overlay; verify: `detailFooter.test.js` and `shortcutHelp.test.js`.

## 4. Responsive and theme polish

- [x] 4.1 Add restrained accent/hairline CSS tokens and reduce fixed default glow across touched surfaces while preserving the 9-theme cascade; verify: `npm run build` and existing theme contrast tests.
- [x] 4.2 Make hero cards, tabs, request explorer, and footer wrap/stack cleanly on narrow screens; verify: production build plus component layout classes.

## 5. Verification and docs

- [x] 5.1 Add locale keys for all new UI strings to `en`, `ru`, and `zh`; verify: `npm run check:locales`.
- [x] 5.2 Run frontend and backend regression checks; verify: `cd frontend && npm test`, `cd frontend && npm run build`, `python3 -m pytest backend/tests -q`.
- [x] 5.3 Update `CHANGELOG.md` and `docs/decisions.md` with the 1–8 borrowings decision.
