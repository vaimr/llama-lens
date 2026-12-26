# Spec Delta

## Purpose

Defines additional host-detail presentation behavior borrowed from the basalt
dashboard: dominant hero numbers, sticky anchored section navigation, request
master-detail exploration, compact last-request summaries, expanded keyboard
help, restrained token-based visual treatment, and responsive layout rules that
remain data-driven across backends.

## ADDED Requirements

### Requirement: Dominant hero figures
The host detail hero SHALL render key numeric values as the dominant visual
objects using tabular figures, thin labels, generous spacing, subtle fills or
borders, and token-derived glow only where it communicates state.

#### Scenario: Hero remains readable at desktop width
- **WHEN** a user views a host detail page with populated hero values
- **THEN** the numeric values visually dominate their cards while labels remain
  subdued and aligned

#### Scenario: Hero collapses on narrow screens
- **WHEN** the viewport is narrow enough that four hero cards cannot fit side
  by side
- **THEN** the hero cards collapse to fewer columns without clipping numeric
  values

### Requirement: Sticky section navigation
The host detail view SHALL provide a sticky section navigation bar for the
visible host-detail sections, SHALL mark the active section with a thin
underline indicator, and SHALL scroll horizontally when the tab strip does not
fit the viewport.

#### Scenario: Tabs carry counters only when data exists
- **WHEN** a host provides task, slot, engine-request, GPU, or process counts
  for a section
- **THEN** the corresponding tab may show a counter
- **AND** tabs without a supplied counter render no fabricated badge

#### Scenario: Keyboard tab selection
- **WHEN** the user presses a number key corresponding to a visible section tab
  and no editable control has focus
- **THEN** the detail view activates and scrolls to that section

### Requirement: Request master-detail explorer
When recent requests are present, the host detail view SHALL provide a request
explorer with search, `All / Active / Errors` filters, and selectable request
rows. Selecting a request SHALL display metadata detail for only the fields
supplied by the backend.

#### Scenario: Lifecycle filters use supplied fields
- **WHEN** recent requests include completed, active, and error-like finish
  states
- **THEN** the explorer filters them into the corresponding lifecycle buckets
  without inventing lifecycle for absent fields

#### Scenario: Detail metadata is field-gated
- **WHEN** a selected request lacks a timing, cache, draft, or TTFT field
- **THEN** that metadata row is omitted from the detail pane

#### Scenario: Hidden without requests
- **WHEN** a host snapshot has no recent requests
- **THEN** the request explorer is hidden

### Requirement: Compact last-request summary
The host detail view SHALL render a compact summary line under the hero values
for the newest available request summary. Basalt hosts MAY use the newest
telemetry request; llama.cpp hosts MAY fall back to the last log-prefill record.
The line SHALL be hidden when neither source is available.

#### Scenario: Telemetry request summary
- **WHEN** basalt telemetry contains a newest request with prompt, cache,
  output, decode-rate or TTFT fields
- **THEN** the hero strip shows only the populated summary parts

#### Scenario: No last request or prefill
- **WHEN** no telemetry request and no last-prefill record is present
- **THEN** the compact summary line is hidden

### Requirement: Expanded detail-view keyboard layer
The host detail view SHALL expose a keyboard legend covering event navigation,
numbered section navigation, copy, and help. It SHALL provide a help overlay
for those shortcuts and SHALL close the overlay with Escape or its close
control.

#### Scenario: Help overlay toggles
- **WHEN** the user presses the help shortcut and no editable control has focus
- **THEN** the help overlay appears
- **AND** pressing Escape closes it

#### Scenario: Background navigation disabled while help is open
- **WHEN** the help overlay is open
- **THEN** event-stream shortcut handling behind the overlay is disabled

### Requirement: Restrained token-based visual treatment
The host detail view SHALL derive new accent, separator, fill and glow
treatments from the active theme tokens rather than fixed palette colors, and
SHALL keep secondary glow restrained while status colors remain visible.

#### Scenario: Theme switch preserves treatment
- **WHEN** the user switches among the supported themes
- **THEN** section navigation, request rows, and footer controls remain legible
  without fixed-theme color leakage

### Requirement: Responsive request and footer controls
The host detail request explorer and footer SHALL wrap or stack their controls
on narrow viewports without horizontal overflow that prevents access to primary
content.

#### Scenario: Narrow viewport
- **WHEN** the viewport width is below the request explorer's two-column
  threshold
- **THEN** the request list and detail pane stack and footer totals and
  keyboard hints wrap rather than overflowing the page
