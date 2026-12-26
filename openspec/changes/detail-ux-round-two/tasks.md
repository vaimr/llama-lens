# Tasks

## 1. Engine & Telemetry readability

- [x] 1.1 Regroup panel into bordered group cards with stat cells (label above value, column-aligned grid) replacing stretched space-between rows; verify: `engineTelemetryPanel.test.js` (10 tests) still green, live-basalt screenshot.

## 2. Hero card stability and scale semantics

- [x] 2.1 Fixed-height single readout line: hover replaces stats text in place, card height never changes; verify: `barCard.test.js` and live hover bounding-box delta = 0px.
- [x] 2.2 `bar-tone="solid"` for generation speed (single accent color); threshold metrics keep the ramp; scale max stays dynamic from the 60s window peak; verify: `barCard.test.js`.

## 3. GPU section gating

- [x] 3.1 Hide the GPU section (and header) entirely when no GPUs are reported; verify: live no-GPU host renders zero `#gpu` nodes and no GPU tab.

## 4. AMD telemetry normalization (crash fix)

- [x] 4.1 Backend: coerce AMD `power_w` through `_safe_num` (unwraps `{"value", "unit"}`); verify: `python3 -m pytest backend/tests -q` 144 passed.
- [x] 4.2 Frontend: shared `asNum()` in `utils.js`, applied in `GpuPanel`, `TopBar`, host-detail stats; verify: `gpuPanel.test.js` renders the AMD dict payload and shows no `NaN`.

## 5. Verification

- [x] 5.1 `cd frontend && npm test` — 73 passed (13 files); `npm run check:locales` — 407; `npm run build` — exit 0; backend pytest — 144 passed.
- [x] 5.2 Live QA on basalt host (`qa.md`).
