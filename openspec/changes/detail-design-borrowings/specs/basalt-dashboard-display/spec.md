# Spec Delta

## Purpose

Defines basalt-specific dashboard behavior for queue state and recent-request
presentation borrowed from the basalt dashboard, while preserving the
hide-when-absent rule used across llama-lens backends.

## ADDED Requirements

### Requirement: Explicit queue empty state
The engine telemetry panel SHALL render a queue block only when queue state is
known from the API, and SHALL explicitly state that the queue is empty when the
known state is zero or the queue array is present but empty.

#### Scenario: Queue reported empty
- **WHEN** a basalt snapshot reports `queued: 0` or provides an empty queue
  array
- **THEN** the queue block renders an explicit empty-state message

#### Scenario: Queue state unknown
- **WHEN** a snapshot provides neither a numeric queue depth nor a queue array
- **THEN** the queue block remains hidden instead of claiming the queue is empty

### Requirement: Basalt request lifecycle exploration
For basalt hosts exposing recent requests, the engine telemetry panel SHALL
present those requests through the shared request explorer, SHALL classify
lifecycle from actual request finish values, and SHALL render request detail
metadata only for fields present in the curated telemetry record.

#### Scenario: Completed request detail
- **WHEN** a recent basalt request includes terminal finish, timings, prompt,
  cached, output, decode, TTFT or draft fields
- **THEN** selecting that request shows a detail pane populated from those
  fields

#### Scenario: Missing request fields
- **WHEN** a recent request lacks optional metadata fields
- **THEN** the explorer omits those fields and does not synthesize values
