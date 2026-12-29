# dashboard-visual-quality Specification

## Purpose

Defines how llama-lens reviews and maintains the visual quality, accessibility, resilience, performance, security, localization, and threshold consistency of the web dashboard against the `ch1.yml` failure taxonomy and the `ch2.yml` llama-lens checklist.

## Requirements

### Requirement: Review record and traceability
The project SHALL maintain a visual-style review record covering the portal and host detail across all nine themes, three locales, viewports 320/375/768/1280/1920 px, and loading/empty/error/paused/offline/live states. Every `ch1.yml` item and every `ch2.yml` item SHALL map to a status and evidence; completion requires verifiable evidence or a recorded waiver.

#### Scenario: Review coverage
- **WHEN** the review record is produced or refreshed
- **THEN** it covers both dashboard views, all themes/locales/widths/states, and lists every `ch1.yml` and `ch2.yml` identifier

#### Scenario: Evidence-gated closure
- **WHEN** an item is marked complete or waived
- **THEN** the record cites the passing command/test/QA evidence or the explicit reason for the waiver

### Requirement: Data provenance honesty
Dashboard data widgets SHALL display only values received from the backend, show a neutral unavailable marker when a value is absent instead of a fabricated number, and claim live/real-time only when a live stream is connected. Data widgets SHALL expose a machine-readable source marker.

#### Scenario: Missing value
- **WHEN** a backend field is absent or null
- **THEN** the widget renders an unavailable marker and never substitutes a made-up value

#### Scenario: Source labeling
- **WHEN** a data widget renders from SSH, HTTP, or polling data
- **THEN** it carries a `data-source` attribute naming that provenance and a visible source badge on host cards

### Requirement: Theme contrast and token discipline
Each of the nine themes SHALL meet WCAG 2.1 AA contrast: normal text at least 4.5:1, large text and UI boundaries/focus indicators at least 3:1, with disabled controls distinguishable from enabled controls. Component styles SHALL use semantic theme tokens rather than hardcoded color literals outside token definitions.

#### Scenario: Axe contrast scan per theme
- **WHEN** axe runs on portal and host detail in each of the nine themes
- **THEN** zero color-contrast violations are reported

#### Scenario: Token guard
- **WHEN** the style guard scans components and view styles
- **THEN** no hardcoded color literals are found outside the theme token definitions

#### Scenario: Disabled control
- **WHEN** a control is disabled
- **THEN** it exposes disabled semantics and is distinguishable from enabled controls by contrast or a non-color cue

### Requirement: Reduced motion support
When the user requests reduced motion, the dashboard SHALL disable decorative page animations, pulses, shimmer/slide transitions, glow animations, animated chart transitions, count-up interpolation, and smooth scrolling; values update immediately.

#### Scenario: CSS motion disabled
- **WHEN** the page renders with `prefers-reduced-motion: reduce`
- **THEN** no infinite animation runs and animation/transition durations are at most 50 ms

#### Scenario: JS-driven motion disabled
- **WHEN** a numeric value or chart series changes with reduced motion active
- **THEN** the value is set immediately without interpolation and the chart updates without animation

#### Scenario: Smooth scroll disabled
- **WHEN** a section tab is activated with reduced motion active
- **THEN** the page jumps to the section without smooth scrolling

### Requirement: Portal host-card density modes
Portal host cards SHALL offer compact and expanded modes. Compact (the default) shows status, token speed, and GPU utilization; expanded additionally shows CPU, memory, and sparkline/prefill detail. The selected mode SHALL persist across reloads, and mobile defaults to compact.

#### Scenario: Compact default
- **WHEN** the portal loads without a saved density preference
- **THEN** each host card is compact, showing status, token speed, and GPU bars while CPU, memory, and sparkline are hidden

#### Scenario: Expand and persist
- **WHEN** the user expands a card and reloads the portal
- **THEN** expanded metrics become visible and the expanded preference is restored

#### Scenario: Mobile default
- **WHEN** the portal opens on a mobile-width viewport without a saved preference
- **THEN** cards use compact mode and the density toggle remains operable

### Requirement: Simplified rendering mode
The dashboard SHALL provide a persisted simplified mode that disables backdrop blur and glow effects. It SHALL monitor frame rate and suggest enabling simplified mode when sustained low FPS is detected.

#### Scenario: Simplified mode effect
- **WHEN** simplified mode is enabled
- **THEN** no rendered element computes `backdrop-filter` and glow/blur effects are absent, and the setting persists across reloads

#### Scenario: Low FPS suggestion
- **WHEN** measured FPS stays below 30 for a sustained interval while at least 20 host cards are rendered
- **THEN** a non-blocking suggestion to enable simplified mode is shown

### Requirement: Responsive layout without horizontal overflow
The portal and host detail SHALL remain usable from 320 px to 1920 px width with no horizontal page overflow; header controls wrap or collapse, and touch targets remain usable.

#### Scenario: Width sweep
- **WHEN** portal and host detail render at 320, 375, 768, 1280, and 1920 px widths
- **THEN** `document.scrollWidth` does not exceed the viewport width

#### Scenario: Mobile header
- **WHEN** the viewport is 768 px or narrower
- **THEN** header controls including language and theme remain reachable without clipping or page overflow

### Requirement: Accessible charts
Every chart (trend, gauge, sparkline, histogram, and composition strip) SHALL expose a localized text alternative: a brief trend/value summary as its accessible name plus hidden tabular or textual data covering recent values, or an equivalent semantic description.

#### Scenario: Trend chart alternative
- **WHEN** a screen reader inspects a trend chart
- **THEN** its accessible name includes the localized metric title, window, average/latest value, and trend direction, and a hidden table exposes recent values

#### Scenario: Sparkline and gauge alternative
- **WHEN** a micro-chart, sparkline, gauge, or histogram renders
- **THEN** it has a localized accessible name and summary, and purely decorative graphics are hidden from assistive technology

### Requirement: Non-color status indicators
Status indicators SHALL encode state by shape/icon as well as color: online as a circle with a check, offline as a diamond with a cross, and warning as a triangle, with a localized accessible label.

#### Scenario: Grayscale distinguishability
- **WHEN** status indicators are rendered in grayscale
- **THEN** online, offline, and warning states remain distinguishable by shape alone

#### Scenario: Assistive label
- **WHEN** a status changes
- **THEN** its accessible label announces the new state and color is not the sole carrier of meaning

### Requirement: Visible language switcher
On desktop the header SHALL show a directly visible language switcher listing the supported locales (EN, RU, ZH) without opening a menu. On mobile the switcher SHALL remain reachable through a control with a globe icon and accessible name.

#### Scenario: Desktop visibility
- **WHEN** the portal or host detail renders on a desktop viewport
- **THEN** every supported locale is directly visible and selectable in the header

#### Scenario: Mobile access
- **WHEN** the viewport is mobile-width
- **THEN** a globe-labeled accessible control opens the locale choices and selecting one switches the locale

### Requirement: Data freshness indicators
Both views SHALL show transport freshness: live when WebSocket is connected, a yellow `polling` badge with the active interval when polling (automatic fallback or manual mode), and a gray `stale` badge with last-updated age when no fresh data arrives for more than twice the interval.

#### Scenario: WebSocket loss to polling
- **WHEN** WebSocket disconnects and the stream falls back to polling
- **THEN** the polling badge with its interval appears within one interval and the last-updated timer ticks

#### Scenario: Stale data
- **WHEN** no fresh update arrives for more than twice the active polling interval
- **THEN** the stale badge appears alongside the last-updated age

#### Scenario: Recovery
- **WHEN** the WebSocket reconnects
- **THEN** live indication returns and polling/stale badges clear

### Requirement: Persisted pause
Pausing a host detail stream SHALL persist across page reloads. While paused the dashboard SHALL show a pause watermark and issue no host data requests until the user resumes.

#### Scenario: Reload while paused
- **WHEN** a user pauses a host, then reloads the page
- **THEN** the pause watermark remains and no WebSocket or REST data requests are made before resume

#### Scenario: Resume
- **WHEN** the user leaves paused mode
- **THEN** the stream or polling resumes and the watermark clears

### Requirement: Threshold event lifecycle
Threshold alert events in the event feed SHALL show lifecycle status (`new`, `acknowledged`, `resolved`), start time, and duration. Users SHALL be able to acknowledge an event; acknowledgment persists across reloads, keeps the event visible with a distinct style, and recovery marks the event resolved.

#### Scenario: Acknowledge event
- **WHEN** a user acknowledges a threshold event
- **THEN** its status becomes acknowledged with a distinct style and remains acknowledged after reload

#### Scenario: Duration and resolution
- **WHEN** an alert is active or later recovers
- **THEN** the row shows its start time and live duration while active, and freezes the duration with status resolved when recovery arrives

### Requirement: Loading, empty, and error states
Portal, host detail, and data views SHALL define loading, empty, error, and success states. Loading uses a fixed-size skeleton; empty shows an explanation with an actionable CTA or configuration guidance; error shows a message with a Retry action. Failed subtrees SHALL be isolated by an error boundary so the rest of the UI stays usable.

#### Scenario: Portal empty state
- **WHEN** configuration loads successfully with zero hosts
- **THEN** the portal shows an empty-state illustration, explanation, and an actionable add-host/documentation CTA instead of a blank grid

#### Scenario: Portal loading and error
- **WHEN** the initial fetch is pending or fails
- **THEN** a fixed-size skeleton is shown while loading, and an error message with Retry is shown on failure

#### Scenario: Error boundary isolation
- **WHEN** a component throws during render
- **THEN** the rest of the dashboard stays alive and the failed subtree shows a localized fallback with a Retry control

#### Scenario: Stable layout
- **WHEN** transitions between loading, empty, error, and success occur
- **THEN** skeleton geometry matches final content and cumulative layout shift stays below 0.1

### Requirement: Incremental chart updates
Charts SHALL apply incremental updates at 1-second cadence: static chart configuration is not rebuilt, line charts update data only with lazy updates, sparklines update the tail/summary, and gauge updates change the value without recreating the chart.

#### Scenario: One-second tick
- **WHEN** a new history sample arrives
- **THEN** the chart updates only the data portion using a lazy/partial update rather than a full option rebuild

#### Scenario: Sparkline efficiency
- **WHEN** a sample is appended to history
- **THEN** only the tail and summary are recomputed, and an unchanged sample triggers no render

#### Scenario: CPU reduction
- **WHEN** chart CPU usage is profiled against the pre-change baseline at 1-second updates
- **THEN** chart-related CPU load is reduced by at least 30 percent

### Requirement: History outside deep reactivity
Time-series history used for sparklines and charts SHALL be held in non-reactive buffers (plain/ring buffers or shallow references), with reactivity limited to the latest value, summary, or revision so reactive dependency count does not grow with history length.

#### Scenario: Long history
- **WHEN** thousands of samples accumulate over time
- **THEN** the number of reactive dependencies per card/chart stays constant and old samples are not deep-proxied

### Requirement: No credentials in frontend
The built frontend bundle and all browser-facing API payloads SHALL NOT contain SSH credentials, passwords, private keys, connection commands, or API keys. Automated scanning SHALL fail the build on credentialed material.

#### Scenario: Bundle scan
- **WHEN** the credential scan runs against the built frontend output
- **THEN** it reports zero findings, and a seeded test secret makes the scan fail

#### Scenario: Payload scan
- **WHEN** browser-facing host APIs and snapshots are inspected
- **THEN** no SSH passwords, key paths, private key material, SSH commands, or secret configuration values appear

### Requirement: Non-root container runtime
The Docker image SHALL run the application as a non-root user (UID not 0), mount host configuration read-only, support the healthcheck as that user, and keep required writable directories owned by the runtime user.

#### Scenario: Runtime identity
- **WHEN** the container image runs and `id` is inspected
- **THEN** the application UID is not 0

#### Scenario: Read-only config startup
- **WHEN** the container starts with hosts configuration and env file mounted read-only
- **THEN** the application starts successfully and the healthcheck reports healthy under the non-root user

### Requirement: Localized chart and UI strings
All user-visible text, including chart titles, axis labels, tooltips, legends, series names, and state messages, SHALL come from the locale dictionaries and exist in en, ru, and zh. Switching locale SHALL leave no untranslated interface labels on any screen.

#### Scenario: Locale switch
- **WHEN** the user switches among EN, RU, and ZH and visits both dashboard views
- **THEN** no UI label, chart legend, tooltip, or axis label remains in a different language

#### Scenario: Locale parity check
- **WHEN** the locale parity check runs
- **THEN** the key sets for en, ru, and zh are identical and the check exits successfully

### Requirement: Locale-aware number and date formatting
Numbers, percentages, speeds, dates, and times SHALL be formatted with locale-aware formatters bound to the active locale. Numbers with units SHALL use a single shared formatting path, including chart axes/tooltips and event-feed timestamps.

#### Scenario: Decimal separator
- **WHEN** the active locale is Russian
- **THEN** a speed renders as `42,1 tok/s`; when English is active it renders as `42.1 tok/s`

#### Scenario: Localized timestamps
- **WHEN** the locale changes
- **THEN** event-feed and chart timestamps reformat in that locale's date/time convention rather than a hardcoded `en-US` format

### Requirement: Per-host data-source badge
Every host card SHALL show a badge indicating which acquisition paths supplied its data (`SSH`, `HTTP`, or both), a `degraded` state when a source is unavailable, and polling/stale freshness with the interval whenever the stream is not live.

#### Scenario: Sources available
- **WHEN** a host card receives fresh SSH host metrics and live inference metrics
- **THEN** its badge names both source paths and indicates live freshness

#### Scenario: Polling fallback
- **WHEN** the portal or host detail receives data via polling
- **THEN** the badge shows `polling` with the active interval and updates if the interval changes

#### Scenario: Degraded source
- **WHEN** SSH or inference data becomes unavailable
- **THEN** the badge shows `degraded` or the missing source, and updates when the source recovers

### Requirement: Unified threshold configuration
Alert thresholds SHALL have one authoritative source in the backend configuration, merged into resolved per-host thresholds and exposed to clients. The web UI SHALL derive warning/danger visual states from those resolved thresholds rather than hardcoded values, and the TUI SHALL use the same resolved thresholds when panel-backed with a parity test.

#### Scenario: Config change propagates
- **WHEN** a threshold is changed in configuration and reloaded
- **THEN** the web UI and panel-backed TUI classify a test metric value at the same level and both reflect the new threshold

#### Scenario: Resolved thresholds exposed
- **WHEN** the overview, portal summary, or threshold endpoint is requested
- **THEN** the resolved warn/danger thresholds (including inverted metrics) are present in the payload

#### Scenario: Parity test
- **WHEN** the parity test runs against a fixture with non-default thresholds
- **THEN** web and TUI classification agree and the test fails if either surface uses a divergent default

### Requirement: Visual regression and accessibility automation
An automated Playwright suite SHALL capture portal and host-detail screenshots for all nine themes on desktop and mobile, run axe accessibility checks, verify zero horizontal overflow at the five widths, and exercise the four data states. Unexpected visual diffs or accessibility violations SHALL fail the check and publish diff artifacts.

#### Scenario: Nine-theme screenshots
- **WHEN** the visual suite runs
- **THEN** it produces theme-specific screenshots for both views and both viewport classes and runs axe with no violations

#### Scenario: Diff gate
- **WHEN** a style change alters a baseline screenshot or introduces an accessibility violation
- **THEN** the automated check fails and makes the diff/artifact available for review

#### Scenario: State coverage
- **WHEN** state snapshot tests run for components with data views
- **THEN** loading, empty, error, and success states are each exercised

### Requirement: 50-host load budget
A synthetic load test SHALL exercise 50 hosts with 80 metrics each at 1-second WebSocket updates for 10 minutes, measuring FPS, client CPU, render time, and memory. The dashboard SHALL sustain at least 30 FPS and stable memory without unbounded growth.

#### Scenario: Sustained synthetic load
- **WHEN** 50 hosts × 80 metrics stream for 10 minutes
- **THEN** FPS stays at or above 30, memory does not grow unboundedly, and client CPU stays within the agreed budget

#### Scenario: Load check failure
- **WHEN** the load test exceeds its FPS, memory, or CPU budget
- **THEN** the automated check fails with the measured metrics
