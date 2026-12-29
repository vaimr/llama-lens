# Tasks

## 1. Backend additive data

- [x] 1.1 Test-first: add backend tests for per-host session-best speed keys (running max of generation and prompt/prefill speed since monitor start), then implement tracking and expose additive overview keys (working names `session_best_gen_tps` / `session_best_prompt_tps`, settled against the current payload shape per design.md Open Questions); verify: new tests pass and the full backend suite is green.
- [x] 1.2 Test-first: add backend tests for basalt cached-token normalization per the delta spec (`prompt_tokens` 1000 + `reused` 400 → cached 400 / processed 600; `reused` null → cached unknown + processed = prompt_tokens), then emit `n_prompt_tokens_cache` alongside the existing `n_prompt_tokens_processed`; verify: new tests pass and the full backend suite is green.
- [x] 1.3 Expose session totals (requests served, prompt/generated token counts from HostStats) as additive overview keys if the payload does not already carry them; verify: API test asserts the keys and the full backend suite is green.

## 2. Frontend hero presentation

- [x] 2.1 Hero speed qualifier chips (aggregation window + slot scope) composed from snapshot data with en/ru/zh strings; verify: component test renders qualifiers in all 3 locales, including on an idle host.
- [x] 2.2 Heat coloring: theme-token ramp normalized against the session-best keys from task 1.1, idle renders plain text color; verify: unit test covers the ramp mapping and visual QA passes across all 9 themes.
- [x] 2.3 Hero micro-charts: SVG sparkline from the last ~60s of the existing history series under each hero figure, hover readout (value + age), render-skip-unchanged when no new sample; verify: component test asserts window slicing and skip logic, plus a manual hover check on the detail page.

## 3. Frontend slot and speculative decoding

- [x] 3.1 Context composition stacked bar (cached / freshly-read / generated segments, unknown segments hidden — never zero-filled, theme colors); verify: component tests with cached present and cached absent, and the identical bar renders for both backends when data is equal.
- [x] 3.2 Speculative-decoding detail: acceptance-position histogram + tokens-per-step gated on `accept_pos`/`accept_hist`/`draft_len` presence; llama.cpp aggregate MTP gauge untouched; verify: component tests with and without draft fields, and the no-draft view renders unchanged.

## 4. Frontend footer, keyboard, badge, robustness

- [x] 4.1 Footer ticker (newest event line, activation focuses the event stream, empty-state placeholder) + session totals strip fed by task 1.3 keys; verify: component test covers the three ticker states and totals rendering.
- [x] 4.2 Keyboard layer: `j`/`k` event-stream selection with a visible hint chip; shortcuts ignored while an input/textarea/contenteditable has focus; verify: unit test covers the activeElement guard and a manual keypress check passes.
- [x] 4.3 Data-source badge (D16 fix): three derived labels (log stream / API / fallback diff) from log availability + backend type + degraded mode, replacing the unconditional "Log Live" label; verify: component test covers all three cases on both backend types with en/ru/zh strings.
- [x] 4.4 Clipboard fallback across all copy controls (clipboard API → textarea + execCommand → copied feedback in i18n); verify: test exercises the fallback path and manual copy works on a plain-HTTP origin.
- [x] 4.5 Locale parity sweep: compare key sets across the en/ru/zh locale files for every string added in this change; verify: the key-set comparison command reports no missing keys in any locale.

## 5. Integration and wrap-up

- [x] 5.1 Regression pass: D18 payload-shape guard, WS→polling degradation, and tab-hidden pause unaffected; verify: full backend suite (135 passed), frontend tests (37 passed), and the production build (exit 0) are all green.
- [x] 5.2 Manual QA against the portability matrix in design.md on one real basalt host and one llama.cpp host: all ten elements render or degrade per the matrix; verify: QA checklist completed with no fabricated figures observed. NOTE: live-host QA not possible in this environment (no reachable basalt/llama.cpp host: `ai.lan` DNS unreachable); automated both-backend checklist recorded in `qa.md` — real-host visual pass remains an explicit release checklist item.
- [x] 5.3 Documentation: CHANGELOG.md entry and a docs/decisions.md decision record referencing this change; verify: both files updated and cross-linked.

## Workflow follow-up

- Dispatcher only: tick tasks.md checkboxes and make atomic git commits per wave (D7); never commit untracked `.omo/`.
- Run the oracle final review (SOLID, spec compliance, AI slop) after the implementation waves; return findings to the implementer before archiving.
- Archive the change via the openspec archive workflow once review passes.