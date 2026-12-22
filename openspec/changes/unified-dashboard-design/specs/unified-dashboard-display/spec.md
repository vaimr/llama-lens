# Spec Delta

## Purpose

Defines how the dashboard presents inference metrics and interactions uniformly across backend types (llama.cpp and basalt): hero speed presentation, context composition, speculative-decoding detail, footer ticker and totals, keyboard navigation, data-source labeling, and robustness disciplines — all data-driven, with graceful degradation where a backend does not supply the fields.

## ADDED Requirements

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