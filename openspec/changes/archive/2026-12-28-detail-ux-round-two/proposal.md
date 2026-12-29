# Proposal

## Why

Live-host feedback after the borrowings batch (hosts `rtx` basalt and `faex`
AMD/llama.cpp): four readability/robustness defects remained on the host
detail page — the Engine & Telemetry panel scattered label/value pairs across
stretched rows, hero sparkline hover made cards jump and flicker, a GPU header
rendered on hosts with no GPU, and the generation-speed bar used a
"higher-is-worse" red ramp on a "higher-is-better" metric. Additionally the
faex AMD host exposed a real crash: `amd-smi` reports power as a
`{"value", "unit"}` dict, which blanked the entire GPU card.

## What Changes

- Redesign the Engine & Telemetry panel layout: grouped bordered cards with
  stat cells (label above value, column-aligned), replacing the stretched
  `justify-content: space-between` rows. All data gating is preserved.
- Hero cards keep one fixed-height readout line; sparkline hover swaps the
  text in place so card height never changes (no jump/flicker).
- Hide the GPU section entirely when the host reports no GPU.
- Speed bars use a single solid accent color (new `bar-tone="solid"`); the
  scale max remains dynamic from the 60s window peak (`niceMax(peak×1.1)`).
  Threshold metrics (util/temp/mem/disk/ctx) keep the green→amber→red ramp.
- Normalize vendor-shaped telemetry: backend coerces AMD `power_w` via
  `_safe_num`; frontend adds `asNum()` and uses it in `GpuPanel`, `TopBar`
  and host-detail stats so a dict/NaN field renders `—` instead of crashing.

## Capabilities

### Modified Capabilities

- `unified-dashboard-display`: hero hover readout stability, GPU section
  gating, speed bar tone and dynamic scale, telemetry field normalization.
- `basalt-dashboard-display`: Engine & Telemetry panel grouped stat layout.

## Impact

- Frontend: `EngineTelemetryPanel.vue` (layout), `BarCard.vue` (readout line,
  `bar-tone`), `GpuPanel.vue` + `TopBar.vue` + `HostDetailView.vue`
  (`asNum`), `utils.js` (`asNum`).
- Backend: `pollers/ssh_host.py` — `power_w` numeric coercion on the AMD path.
- Tests: new `gpuPanel.test.js` (AMD dict payload), new `barCard.test.js`
  (solid tone, dynamic scale, in-place hover).
- API: no payload shape changes (values only become properly numeric).
