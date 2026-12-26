# Design

## Context

The host detail page already owns all data needed for the approved 1–8 borrowings:
`llama.telemetry` for recent requests/queue state, `llama.log.last_prefill` for
the llama.cpp prefill fallback, `host_metrics.process` for process counters,
`llama.slots` for task/slot counters, and the existing keyboard/clipboard
helpers. The work is therefore presentation-layer only.

Constraints:

- Keep llama.cpp support intact and unified with basalt.
- Render only fields the backend actually supplied.
- Preserve the 9-theme CSS token system.
- No new runtime dependencies.
- Every new user-visible string in `en`, `ru`, and `zh`.

## Goals / Non-Goals

**Goals:**

- Make hero numbers the dominant visual object on the detail page.
- Make navigation and recent-request exploration fast on desktop and mobile.
- Reduce secondary glow and fixed-color borders through theme tokens.
- Keep all new UI additive and data-driven.

**Non-Goals:**

- No backend payload changes.
- No new request polling, filtering on the server, or request persistence.
- No copying of basalt's fixed palette.
- No new keyboard dependency.

## Decisions

### D-1. Hero hierarchy is presentation-only

`BarCard` and `GaugeCard` grow their numeric figures with responsive
`clamp()`/tabular numerals and thinner labels. Glow moves from fixed rgba
values to theme-token derived shadows and is removed from normal values. No
props or payload fields change.

Rejected: copying basalt's fixed hero color ramp — it would break the existing
9-theme system.

### D-2. Sticky tabs are anchored section navigation

The detail page keeps its existing sections but gives them stable DOM ids. A
new `DetailTabs` component renders anchors in the visual order Overview,
Tasks, Model & Slots, Engine & Telemetry, GPU, System Resources, Processes,
Trends. Counters are attached only where data exists:

- Tasks: active slot count when a slot array is present.
- Model & Slots: slot count when slots are present.
- Engine & Telemetry: recent-request count when requests are present.
- GPU: GPU count when GPUs are present.
- Processes: process count when process entries are present.

The tab bar sticks below the top bar and scrolls horizontally on narrow
screens. Keyboard numbers `1..N` activate the same anchors.

Rejected: replacing sections with a filtered single-pane tab router — too large
a behavioral change and would hide hardware/trend context.

### D-3. Request explorer uses frontend classification only

Basalt exposes a `finish` field for completed requests. The explorer classifies
lifecycle as:

- active when finish is absent or explicitly active/running/pending/queued;
- error when finish matches error/fail/abort/cancel/timeout/reject;
- ok for any other terminal finish.

This is intentionally conservative: missing finish is active, not success. The
explorer owns search and `All / Active / Errors` filters. The selected request
id is lifted to the host detail page so the `c` shortcut can copy it.

Rejected: backend request lifecycle normalization — basalt's curated telemetry
already contains the needed field, and frontend classification keeps this
change presentation-only.

### D-4. Last-request strip prefers telemetry, falls back to log prefill

`LastRequestBar` renders parts independently from the newest telemetry request
when present. If no request exists, it uses `log.last_prefill` for llama.cpp
hosts. Prompt count, read time, cache percentage, output, decode rate and TTFT
are each gated on their own field. No placeholder is shown for an absent value.

### D-5. Help overlay is scoped to detail view

`shortcutAction` maps `?`, `Escape`, `c`, and numeric tab shortcuts. EventFeed
keeps ownership of `j`/`k` but gains an `enabled` prop so the help overlay can
disable background navigation while it is open. The footer legend is static but
clickable into the help overlay.

Rejected: global application shortcuts — risk of collisions and no value on the
portal.

### D-6. Restrained accents via CSS tokens

`global.css` defines `--accent`, `--accent-soft`, `--accent-border`,
`--hairline`, and `--hairline-strong` derived from existing theme tokens. New
and touched styles use those fallbacks instead of fixed rgba values. Default
bar glow and hero glow are reduced while themes can still override behavior.

Rejected: adding a new theme — the request was to tune existing themes, not
introduce another skin.

### D-7. Queue empty state is API-known only

The queue block is shown only when queue state is known: a numeric queued count
or queue array is present. If that state is explicitly zero, it renders
"Queue is empty". If neither field exists, the block remains hidden.

### Portability matrix

| Element | basalt data | llama.cpp data | Degradation |
|---------|-------------|----------------|-------------|
| Hero size/glow | existing hero fields | same | no data dependency |
| Sticky tabs | counters from snapshot | same counters | counters absent means no badge |
| Request explorer | `telemetry.requests` | absent | hidden entirely |
| Last-request strip | newest telemetry request | `log.last_prefill` | hidden when neither source exists |
| Keyboard help | frontend | frontend | always available on detail page |
| Queue empty line | `queued: 0` or queue array | absent | hidden when queue state is unknown |
| Responsive controls | frontend | frontend | tabs/controls wrap |

## Risks / Trade-offs

- [Sticky tabs may overlap top bars across themes] → tabs use the existing
  `--chrome-top` token plus top-bar height and are tested by component-level
  behavior; visual QA remains part of release checklist.
- [`finish` classification may be heuristic] → conservative rule: unknown means
  active, explicit error patterns mean error, all other terminal states mean
  completed.
- [Help overlay could block event navigation] → EventFeed receives `enabled`
  and ignores shortcuts while help is open.
- [CSS `color-mix` may be unsupported in older browsers] → touched styles keep
  fallback declarations where possible and visual degradation is conservative.

## Migration Plan

Deploy frontend build normally. No config, backend, or data migration. Rollback
reverts frontend presentation changes only.

## Open Questions

- None blocking implementation. Live visual QA across all 9 themes remains
  recommended before release.
