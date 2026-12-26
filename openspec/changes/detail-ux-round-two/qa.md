# QA — detail-ux-round-two

## Environment

- basalt host (`rtx`, basalt 0.10.0, model `qwen4-a3b-ud-q4_k_m-35b-rtx`) via
  temporary gitignored config and local llama-lens on `127.0.0.1:8123`
  (isolated `LLAMALENS_DATA_DIR`).
- AMD/llama.cpp host exposed the `power_w` dict crash on the user's deployed
  instance (`faex:8000`); reproduced there via console capture, fixed by the
  frontend `asNum` hardening + backend coercion (the deployed instance still
  serves a cached old `index.html`; the new bundle is on disk and picks up
  after a server restart / cache expiry).

## Verified behaviors

- Engine & Telemetry panel renders grouped bordered cards with stat cells
  (STATUS / CONCURRENCY / KV CACHE row, CAPABILITIES, TOTALS SINCE START,
  BEST / DECODE PAUSES / CONVERSATION CACHE / QUEUE row, Recent Requests) —
  labels above values, no stretched rows. Queue empty line intact.
- Sparkline hover: card/spark vertical position delta measured 0.0px on hover
  and during movement across the sparkline; readout shows sample value and
  age (e.g. `260.6 · 29s ago`), falls back to 60s stats text on leave.
- Generation-speed bar renders `solid` class (single accent color); dynamic
  scale text tracks the 60s peak (`niceMax(peak × 1.1)`).
- No-GPU host (SSH down, no GPU data): zero `#gpu` nodes, no GPU tab, no
  placeholder header.
- faex AMD payload `power_w: {"value": 115, "unit": "W"}`: `GpuPanel` unit
  test renders `115.0`, no `NaN`, null/NaN power renders `—`.
- No console errors during the basalt pass (WS 404 in this environment is the
  known missing `websockets` package; polling fallback as designed).

## Automated checks

- `cd frontend && npm test` — **73 passed** (13 files; new `barCard.test.js`
  3 tests, `gpuPanel.test.js` 2 tests).
- `npm run check:locales` — **407 keys** en/ru/zh.
- `npm run build` — exit 0.
- `python3 -m pytest backend/tests -q` — **144 passed**.
