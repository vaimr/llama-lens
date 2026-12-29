# unified-dashboard-display Specification

## Purpose

Defines how the dashboard presents inference metrics and interactions uniformly across backend types (llama.cpp and basalt): hero speed presentation, context composition, speculative-decoding detail, footer ticker and totals, keyboard navigation, data-source labeling, and robustness disciplines — all data-driven, with graceful degradation where a backend does not supply the fields.

## Requirements

### Requirement: Hero speed qualifiers
The dashboard SHALL display window/scope qualifier text beside each hero speed figure (generation and prompt/prefill), stating the aggregation window and slot scope the figure represents, for hosts of any backend type.

#### Scenario: Qualifiers shown while generating
- **WHEN** a host has a slot in a processing phase
- **THEN** each hero speed figure carries qualifier text identifying its window and scope, in the active locale

#### Scenario: Qualifiers remain on idle hosts
- **WHEN** no slot is processing
- **THEN** the hero speed figures still render their qualifier text rather than dropping it

### Requirement: Heat-scale coloring of live speeds
The dashboard SHALL color live generation and prompt/prefill speed figures with a heat scale normalized against the per-host best speed observed since monitoring start, SHALL render idle figures in the plain text color, and SHALL keep the heat ramp legible under every active theme.

#### Scenario: Color tracks session best
- **WHEN** a host's current generation speed approaches its session best
- **THEN** the figure renders at the hot end of the heat ramp for that host

#### Scenario: Idle renders plain
- **WHEN** no slot is processing on the host
- **THEN** the speed figures render in the plain text color without heat coloring

#### Scenario: Theme switch keeps ramp legible
- **WHEN** the user switches among the dashboard themes
- **THEN** the heat ramp remains distinguishable against the active theme background

### Requirement: Hero micro-charts with hover readout
The dashboard SHALL render a recent-window (approximately 60 seconds) micro-chart under each hero speed figure from the host's existing history series, for hosts of any backend type, and SHALL show the exact sample value and its age on hover.

#### Scenario: Chart fed by existing history
- **WHEN** the host history series contains points inside the recent window
- **THEN** the micro-chart renders those points without any new backend endpoint

#### Scenario: Hover readout
- **WHEN** the pointer hovers over a micro-chart
- **THEN** a readout shows the sample value at that position and how long ago it was sampled

### Requirement: Context composition stacked bar
The slot view SHALL render a stacked bar splitting a slot's context usage into cached-prefix, freshly-read prompt, and generated tokens for whichever of those counts the backend supplies, and SHALL hide — never fabricate — segments whose counts are unavailable.

#### Scenario: Cached counts present
- **WHEN** a slot reports prompt-token, cached-token, and generated-token counts
- **THEN** the bar shows cached, read, and generated segments in proportion to those counts

#### Scenario: Cached counts unavailable
- **WHEN** a slot's backend does not supply cached-token counts
- **THEN** the bar renders only the available segments and shows no cached segment with a made-up value

#### Scenario: Unified across backends
- **WHEN** a llama.cpp host's slot exposes the same three counts
- **THEN** the identical stacked bar renders for that host

### Requirement: Speculative-decoding detail metrics
The slot view SHALL render a draft-acceptance position histogram and a tokens-per-step figure when the backend supplies position-level draft data; SHALL render the aggregate acceptance rate alone when only aggregate data is supplied; and SHALL render the slot view unchanged when no draft data is supplied.

#### Scenario: Histogram with position data
- **WHEN** a slot reports per-position acceptance data and a draft length
- **THEN** the slot view shows the acceptance position histogram and a tokens-per-step figure derived from acceptance and draft length

#### Scenario: Aggregate-only data
- **WHEN** a host supplies only aggregate MTP acceptance
- **THEN** the view keeps showing the aggregate acceptance rate as before, without a histogram

#### Scenario: No draft data
- **WHEN** a slot has no draft fields
- **THEN** the slot view renders exactly as it does before this change

### Requirement: Footer ticker and session totals
The host detail view SHALL show a footer strip with the newest event line — activatable to jump to the event stream — and a session-totals summary (requests served, prompt and generated token totals) for the host, for hosts of any backend type.

#### Scenario: Ticker shows newest event
- **WHEN** the host has emitted at least one event
- **THEN** the footer ticker shows the newest event line, and activating it focuses the event stream

#### Scenario: Totals from host stats
- **WHEN** the host has served requests
- **THEN** the totals strip shows request and token counts derived from the host's statistics

#### Scenario: No events yet
- **WHEN** the host has emitted no events
- **THEN** the ticker shows an empty-state placeholder instead of stale or invented content

### Requirement: Keyboard navigation layer
The host detail view SHALL support keyboard shortcuts for moving the event-stream selection, SHALL display visible hint text for the shortcuts, and SHALL ignore shortcut keys while an input control has focus.

#### Scenario: Event navigation
- **WHEN** the user presses the event-stream next/previous shortcut with no input focused
- **THEN** the event-stream selection moves accordingly

#### Scenario: Shortcuts ignored while typing
- **WHEN** an input control has focus
- **THEN** shortcut keys produce no navigation effect

### Requirement: Data-source labeling
The live-task card badge SHALL identify the actual source of the displayed live data — server log stream, API-derived state, or slot-diff fallback — for hosts of any backend type, replacing any label that asserts logs when logs are not the source.

#### Scenario: API-synthesized state labeled
- **WHEN** a basalt host's live-task state is synthesized from slot data
- **THEN** the badge identifies the API as the data source

#### Scenario: Log stream labeled
- **WHEN** a host streams server logs as its live-data source
- **THEN** the badge identifies the log stream as the data source

#### Scenario: Fallback diff labeled
- **WHEN** a host's log source is unavailable and speeds fall back to slot diffs
- **THEN** the badge identifies the fallback as the data source

### Requirement: Clipboard copy fallback
Copy actions SHALL succeed on plain-HTTP deployments where the asynchronous Clipboard API is unavailable, using a synchronous fallback, and SHALL show visible copied-feedback in the active locale.

#### Scenario: Copy over plain HTTP
- **WHEN** a user activates a copy control on a plain-HTTP origin without Clipboard API support
- **THEN** the value is copied through the fallback path and the copied-feedback state is shown

### Requirement: No fabricated figures
The dashboard SHALL NOT render made-up numbers for metrics a backend does not supply; a field without data SHALL be hidden or shown as unavailable.

#### Scenario: Missing field hidden
- **WHEN** a snapshot lacks a field that a panel would render
- **THEN** that panel element is hidden rather than showing a zero or placeholder figure

### Requirement: Locale coverage
Every new user-visible string introduced by this capability SHALL exist in all three locale files (en, ru, zh).

#### Scenario: Locale parity
- **WHEN** the UI renders a new label introduced by this capability in any supported locale
- **THEN** that string is defined in the en, ru, and zh locale files

### Requirement: Dominant hero figures
The host detail hero SHALL render key numeric values as the dominant visual objects using tabular figures, thin labels, generous spacing, subtle fills or borders, and token-derived glow only where it communicates state.

#### Scenario: Hero remains readable at desktop width
- **WHEN** a user views a host detail page with populated hero values
- **THEN** the numeric values visually dominate their cards while labels remain subdued and aligned

#### Scenario: Hero collapses on narrow screens
- **WHEN** the viewport is narrow enough that four hero cards cannot fit side by side
- **THEN** the hero cards collapse to fewer columns without clipping numeric values

### Requirement: Sticky section navigation
The host detail view SHALL provide a sticky section navigation bar for the visible host-detail sections, SHALL mark the active section with a thin underline indicator, and SHALL scroll horizontally when the tab strip does not fit the viewport.

#### Scenario: Tabs carry counters only when data exists
- **WHEN** a host provides task, slot, engine-request, GPU, or process counts for a section
- **THEN** the corresponding tab may show a counter
- **AND** tabs without a supplied counter render no fabricated badge

#### Scenario: Keyboard tab selection
- **WHEN** the user presses a number key corresponding to a visible section tab and no editable control has focus
- **THEN** the detail view activates and scrolls to that section

### Requirement: Request master-detail explorer
When recent requests are present, the host detail view SHALL provide a request explorer with search, `All / Active / Errors` filters, and selectable request rows. Selecting a request SHALL display metadata detail for only the fields supplied by the backend.

#### Scenario: Lifecycle filters use supplied fields
- **WHEN** recent requests include completed, active, and error-like finish states
- **THEN** the explorer filters them into the corresponding lifecycle buckets without inventing lifecycle for absent fields

#### Scenario: Detail metadata is field-gated
- **WHEN** a selected request lacks a timing, cache, draft, or TTFT field
- **THEN** that metadata row is omitted from the detail pane

#### Scenario: Hidden without requests
- **WHEN** a host snapshot has no recent requests
- **THEN** the request explorer is hidden

### Requirement: Compact last-request summary
The host detail view SHALL render a compact summary line under the hero values for the newest available request summary. Basalt hosts MAY use the newest telemetry request; llama.cpp hosts MAY fall back to the last log-prefill record. The line SHALL be hidden when neither source is available.

#### Scenario: Telemetry request summary
- **WHEN** basalt telemetry contains a newest request with prompt, cache, output, decode-rate or TTFT fields
- **THEN** the hero strip shows only the populated summary parts

#### Scenario: No last request or prefill
- **WHEN** no telemetry request and no last-prefill record is present
- **THEN** the compact summary line is hidden

### Requirement: Expanded detail-view keyboard layer
The host detail view SHALL expose a keyboard legend covering event navigation, numbered section navigation, copy, and help. It SHALL provide a help overlay for those shortcuts and SHALL close the overlay with Escape or its close control.

#### Scenario: Help overlay toggles
- **WHEN** the user presses the help shortcut and no editable control has focus
- **THEN** the help overlay appears
- **AND** pressing Escape closes it

#### Scenario: Background navigation disabled while help is open
- **WHEN** the help overlay is open
- **THEN** event-stream shortcut handling behind the overlay is disabled

### Requirement: Restrained token-based visual treatment
The host detail view SHALL derive new accent, separator, fill and glow treatments from the active theme tokens rather than fixed palette colors, and SHALL keep secondary glow restrained while status colors remain visible.

#### Scenario: Theme switch preserves treatment
- **WHEN** the user switches among the supported themes
- **THEN** section navigation, request rows, and footer controls remain legible without fixed-theme color leakage

### Requirement: Responsive request and footer controls
The host detail request explorer and footer SHALL wrap or stack their controls on narrow viewports without horizontal overflow that prevents access to primary content.

#### Scenario: Narrow viewport
- **WHEN** the viewport width is below the request explorer's two-column threshold
- **THEN** the request list and detail pane stack and footer totals and keyboard hints wrap rather than overflowing the page

### Requirement: Stable hero hover readout
Hero metric cards SHALL render a single fixed-height readout line whose content switches in place between window statistics and the hovered sparkline sample, so that hovering never changes card height or moves the sparkline.

#### Scenario: Hover does not shift the card
- **WHEN** a pointer hovers and moves across a hero sparkline
- **THEN** the sparkline and card keep constant vertical position
- **AND** the readout line shows the hovered sample value and age

### Requirement: Speed bar semantics
Generation and other speed-style bars SHALL render a single non-alarming color rather than a higher-is-worse threshold ramp, and SHALL keep a dynamic scale maximum derived from the recent window peak.

#### Scenario: High speed is not shown as danger
- **WHEN** generation speed is near the top of its recent window
- **THEN** the bar renders in the solid accent tone with no red threshold coloring
- **AND** the scale maximum reflects the recent peak rather than a fixed constant

### Requirement: GPU section data gating
The host detail view SHALL hide the GPU section, including its header, whenever the host reports no GPU data.

#### Scenario: No GPU data
- **WHEN** a host snapshot contains no GPU entries
- **THEN** no GPU section header or placeholder is rendered

### Requirement: Vendor telemetry field normalization
Host telemetry ingestion SHALL deliver numeric fields as numbers (unwrapping vendor-shaped `{value, unit}` structures), and dashboard components SHALL coerce non-numeric telemetry fields to a displayed dash instead of throwing.

#### Scenario: AMD power dict
- **WHEN** an AMD host reports power as `{"value": 115, "unit": "W"}`
- **THEN** the GPU panel renders `115.0` (or the coerced number after backend normalization) and no `NaN` appears
- **AND** a missing or non-numeric power value renders `—` without breaking the card