# Spec Delta

## ADDED Requirements

### Requirement: Stable hero hover readout
Hero metric cards SHALL render a single fixed-height readout line whose
content switches in place between window statistics and the hovered sparkline
sample, so that hovering never changes card height or moves the sparkline.

#### Scenario: Hover does not shift the card
- **WHEN** a pointer hovers and moves across a hero sparkline
- **THEN** the sparkline and card keep constant vertical position
- **AND** the readout line shows the hovered sample value and age

### Requirement: Speed bar semantics
Generation and other speed-style bars SHALL render a single non-alarming
color rather than a higher-is-worse threshold ramp, and SHALL keep a dynamic
scale maximum derived from the recent window peak.

#### Scenario: High speed is not shown as danger
- **WHEN** generation speed is near the top of its recent window
- **THEN** the bar renders in the solid accent tone with no red threshold
  coloring
- **AND** the scale maximum reflects the recent peak rather than a fixed
  constant

### Requirement: GPU section data gating
The host detail view SHALL hide the GPU section, including its header,
whenever the host reports no GPU data.

#### Scenario: No GPU data
- **WHEN** a host snapshot contains no GPU entries
- **THEN** no GPU section header or placeholder is rendered

### Requirement: Vendor telemetry field normalization
Host telemetry ingestion SHALL deliver numeric fields as numbers (unwrapping
vendor-shaped `{value, unit}` structures), and dashboard components SHALL
coerce non-numeric telemetry fields to a displayed dash instead of throwing.

#### Scenario: AMD power dict
- **WHEN** an AMD host reports power as `{"value": 115, "unit": "W"}`
- **THEN** the GPU panel renders `115.0` (or the coerced number after backend
  normalization) and no `NaN` appears
- **AND** a missing or non-numeric power value renders `—` without breaking
  the card
