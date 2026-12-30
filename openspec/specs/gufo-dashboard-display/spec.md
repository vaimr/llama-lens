# gufo-dashboard-display Specification

## Purpose

Defines what users see for gufo hosts: backend identification in the UI, rendering of gufo-specific slot and engine telemetry data, engine-named trend labeling, and full locale coverage — under the established data-gating and no-fabrication disciplines.

## Requirements

### Requirement: Gufo backend badge in UI
The dashboard SHALL label a host running the gufo backend as gufo wherever host status is presented, including the portal host card and the host detail header; hosts whose payload carries no backend type SHALL render no badge, and llama.cpp/basalt labeling SHALL remain unchanged.

#### Scenario: Gufo host badge
- **WHEN** a user views a host whose backend type is gufo
- **THEN** the portal card and the detail header label the host as running gufo

#### Scenario: Existing backends unaffected
- **WHEN** a user views a llama.cpp or basalt host
- **THEN** the badge reads llama.cpp or basalt exactly as before

### Requirement: Gufo slot extras rendered when present
The slot view SHALL render a draft-acceptance rate derived from gufo's `draft_accepted / draft_proposed` whenever `draft_proposed` is greater than zero, together with the draft-round count, and SHALL render the slot unchanged when those fields are absent or zero; basalt-native `drafts_offered/drafts_accepted` rendering SHALL keep working, and both vocabularies SHALL never be rendered simultaneously for one slot.

#### Scenario: Gufo acceptance shown
- **WHEN** a gufo slot reports `draft_proposed: 50` and `draft_accepted: 47`
- **THEN** the slot view shows an acceptance rate of 94 % sourced from those fields

#### Scenario: No drafts offered
- **WHEN** a gufo slot reports `draft_proposed: 0`
- **THEN** no acceptance figure is rendered for that slot

#### Scenario: Basalt slot unchanged
- **WHEN** a basalt slot reports `drafts_offered`/`drafts_accepted`
- **THEN** the acceptance rendering is exactly as before this change

### Requirement: Engine telemetry blocks for gufo data
The host detail engine panel SHALL render a block for each gufo telemetry group the snapshot supplies, each sub-block only when its data is present and the whole section hidden when gufo telemetry is absent. Values SHALL come only from the snapshot, with unavailable values shown as the neutral marker, and every new label SHALL exist in en, ru, and zh.

#### Scenario: Gufo telemetry rendered
- **WHEN** a gufo snapshot carries queue (processing and deferred counts), KV usage, prefix cache, latency means, health counters (device losses, preemptions), and token totals
- **THEN** the engine panel renders those blocks with localized labels and no raw translation keys, applying the established explicit-empty-state rule to a zero-depth queue

#### Scenario: Partial telemetry
- **WHEN** a gufo snapshot carries queue and KV usage but no latency figures
- **THEN** the present blocks render and the latency block is hidden

#### Scenario: Section hidden without data
- **WHEN** a host snapshot has empty telemetry
- **THEN** the engine/telemetry section is not rendered

### Requirement: Engine-named trend labeling
The host detail trends section header SHALL name the engine matching the host's resolved backend type — llama.cpp hosts show the existing llama label, basalt hosts show basalt, gufo hosts show gufo — in the active locale.

#### Scenario: Gufo trends header
- **WHEN** a user opens the detail view of a gufo host
- **THEN** the trends section header names gufo, not llama

### Requirement: Gufo locale coverage
Every new user-visible string introduced for gufo support SHALL exist in all three locale files (en, ru, zh), and the locale parity check SHALL pass.

#### Scenario: Locale parity
- **WHEN** the UI renders a gufo-specific label in any supported locale
- **THEN** that string is defined in the en, ru, and zh locale files and the parity check exits successfully
