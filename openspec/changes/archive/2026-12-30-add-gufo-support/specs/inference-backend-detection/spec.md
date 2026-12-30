# Spec Delta

## Purpose

Extends backend identification with the gufo engine: a third backend value and config section, auto-detection via the `/v1/models` ownership marker with an explicit inconclusive-retry rule, and exposure of the resolved type in API payloads.

## MODIFIED Requirements

### Requirement: Configurable backend type per host
The system SHALL accept an optional `backend` value (`auto`, `llamacpp`, `basalt`, or `gufo`) in each host's inference-server config section, defaulting to `auto`, and SHALL load configs without the setting unchanged. A host MAY instead declare a dedicated `basalt:` or `gufo:` section aliasing that section with the backend fixed by the section name; an inner `backend` key SHALL be rejected. At most one of `llama:`, `basalt:`, `gufo:` may be configured per host.

#### Scenario: Explicit backend configured
- **WHEN** a host's config sets `backend: basalt`
- **THEN** the host is polled with the basalt poller and no detection probe is performed

#### Scenario: Legacy config loads unchanged
- **WHEN** a hosts.yaml without a `backend` key is loaded
- **THEN** the config loads successfully and the host uses auto-detection

#### Scenario: Basalt config section selects basalt poller
- **WHEN** a host defines a `basalt:` config section
- **THEN** the host is polled with the basalt poller without a detection probe and the result is definitive

#### Scenario: Gufo config section selects gufo dialect
- **WHEN** a host defines a `gufo:` config section
- **THEN** the host's backend type is gufo without a detection probe, the result is definitive, and the inference poller applies gufo-dialect normalization

#### Scenario: Conflicting llama and basalt sections
- **WHEN** a host defines both `llama:` and `basalt:` sections
- **THEN** the configuration is rejected as an error

#### Scenario: Conflicting gufo section
- **WHEN** a host defines `gufo:` together with `llama:` or `basalt:`
- **THEN** the configuration is rejected as an error

### Requirement: Auto-detection via /health service field
When `backend` is `auto`, the system SHALL classify a definitive `/health` response carrying `"service": "basalt"` as basalt; otherwise it SHALL probe `/v1/models`, classifying `data[0].owned_by == "gufo"` as gufo and a successful probe without that marker as llama.cpp. `/health` alone SHALL NOT imply llama.cpp. Any failed probe SHALL NOT be cached: the interim llama.cpp poller keeps running and probes retry every `llama.slow_interval` seconds until definitive.

#### Scenario: Basalt server detected
- **WHEN** auto-detection probes a server whose `/health` returns a JSON object with `"service": "basalt"`
- **THEN** the host's backend type is recorded as basalt and the basalt poller is used for subsequent cycles

#### Scenario: Gufo server detected
- **WHEN** auto-detection probes a server whose `/health` has no basalt marker and whose `/v1/models` first entry has `owned_by: "gufo"`
- **THEN** the host's backend type is recorded as gufo and gufo-dialect polling is used for subsequent cycles

#### Scenario: llama.cpp server detected
- **WHEN** auto-detection probes a server whose `/health` has no basalt marker and whose `/v1/models` first entry has an `owned_by` other than `gufo`
- **THEN** the host's backend type is recorded as llamacpp

#### Scenario: Health probe unavailable
- **WHEN** inference probing fails entirely (connection error, non-2xx status, or non-JSON body) while `backend` is `auto`
- **THEN** the failure is not cached, the host keeps the interim llama.cpp poller, and the existing consecutive-failure offline rule still applies

#### Scenario: Model-list probe inconclusive
- **WHEN** the `/health` probe succeeds without a basalt marker but the `/v1/models` probe fails while `backend` is `auto`
- **THEN** the backend type is NOT concluded as llamacpp, the interim llama.cpp poller keeps running, and the probes are retried every `llama.slow_interval` seconds
- **WHEN** a retry returns `owned_by: "gufo"`
- **THEN** the host switches to gufo-dialect polling and caches the gufo result for the poller lifetime

#### Scenario: Probe failure retried until definitive
- **WHEN** the initial probes fail while `backend` is `auto`
- **THEN** the host runs the interim llama.cpp poller (payloads report the interim `llamacpp` backend type) and re-probes every `llama.slow_interval` seconds
- **WHEN** a re-probe returns a definitive basalt or gufo marker
- **THEN** the host switches to the corresponding poller or dialect and caches the result for the poller lifetime

### Requirement: Backend type exposed in API payloads
The system SHALL include the resolved backend type — one of `llamacpp`, `basalt`, or `gufo` — in the per-host health payload (`/api/health`), the host overview snapshot served over REST and WebSocket, and each host entry of the portal summary (`/api/hosts`).

#### Scenario: Overview exposes backend type
- **WHEN** a client requests `/api/hosts/{id}/overview` or receives a WebSocket snapshot for a basalt host
- **THEN** the payload identifies the host's backend type as basalt

#### Scenario: Portal lists backend types
- **WHEN** a client requests `/api/hosts`
- **THEN** every host entry includes its backend type

#### Scenario: Health endpoint exposes backend type
- **WHEN** a client requests `/api/health`
- **THEN** each host's entry includes its backend type alongside the online flag

#### Scenario: Gufo host payloads identify gufo
- **WHEN** a client requests the health, portal, or overview payload for a gufo host
- **THEN** the backend type reads `gufo`
