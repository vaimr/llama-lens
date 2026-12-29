# basalt-dashboard-display Specification

## Purpose

Defines what users see in the dashboard when a host runs basalt: backend identification in the UI and rendering of basalt-specific inference metrics, with full locale coverage across the supported languages.

## Requirements

### Requirement: Backend badge in UI
The dashboard SHALL show which inference backend a host runs (llama.cpp or basalt) wherever host status is presented, including the portal host card and the host detail header.

#### Scenario: Basalt host badge
- **WHEN** a user views a host whose backend type is basalt
- **THEN** the UI labels the host as running basalt

#### Scenario: llama.cpp host badge
- **WHEN** a user views a host whose backend type is llamacpp
- **THEN** the UI labels the host as running llama.cpp

### Requirement: Basalt slot metrics rendered when present
The slot view SHALL render basalt-specific metrics (draft-acceptance rate, cache-hit breakdown, time-to-first-token) for slots that carry those fields, and SHALL render unchanged for slots that do not.

#### Scenario: Draft acceptance shown
- **WHEN** a slot reports `drafts_offered` greater than zero and `drafts_accepted`
- **THEN** the slot view shows the acceptance rate derived from those fields

#### Scenario: llama.cpp slot unchanged
- **WHEN** a slot has no basalt-native fields
- **THEN** the slot view renders exactly as it does before this change

### Requirement: Locale coverage
Every new user-visible string introduced for basalt support SHALL exist in all three locale files (en, ru, zh).

#### Scenario: Locale parity
- **WHEN** the UI renders a basalt-specific label in any supported locale
- **THEN** that string is defined in the en, ru, and zh locale files

### Requirement: Explicit queue empty state
The engine telemetry panel SHALL render a queue block only when queue state is known from the API, and SHALL explicitly state that the queue is empty when the known state is zero or the queue array is present but empty.

#### Scenario: Queue reported empty
- **WHEN** a basalt snapshot reports `queued: 0` or provides an empty queue
  array
- **THEN** the queue block renders an explicit empty-state message

#### Scenario: Queue state unknown
- **WHEN** a snapshot provides neither a numeric queue depth nor a queue array
- **THEN** the queue block remains hidden instead of claiming the queue is empty

### Requirement: Basalt request lifecycle exploration
For basalt hosts exposing recent requests, the engine telemetry panel SHALL present those requests through the shared request explorer, SHALL classify lifecycle from actual request finish values, and SHALL render request detail metadata only for fields present in the curated telemetry record.

#### Scenario: Completed request detail
- **WHEN** a recent basalt request includes terminal finish, timings, prompt,
  cached, output, decode, TTFT or draft fields
- **THEN** selecting that request shows a detail pane populated from those
  fields

#### Scenario: Missing request fields
- **WHEN** a recent request lacks optional metadata fields
- **THEN** the explorer omits those fields and does not synthesize values
