# QA — unified-dashboard-design (task 5.2)

## Environment status

Live-host visual QA is now available for **basalt** (`http://rtx:8080/`,
basalt 0.10.0, model `qwen4-a3b-ud-q4_k_m-35b-rtx`), using a temporary
gitignored `config/hosts.yaml` and a local llama-lens server on port 8123.
A real **llama.cpp** host is still not reachable from this environment
(`ai.lan` DNS fails), so the llama.cpp column remains covered by the synthetic
both-backend component/backend tests below.

Evidence collected during the live basalt pass (browser + API):

- Overview API returned live `llama` fields, slots, synthesized `llama.log`,
  `session_best_*`, `stats`, `push_interval`, and additive basalt
  `status` / `telemetry` blocks.
- Host detail page rendered all sections; no raw i18n keys (`enginePanel.`,
  `modelInfo.`, `hostDetail.`) appeared in the DOM body text.
- Hero qualifiers: `last 1 s`, `1/2 slots busy`.
- Hero heat color during active generation: computed `rgb(255, 176, 66)` from
  the theme ramp (idle host returns plain text color).
- 3 SVG micro-charts and 3 contextual `.ctx-bar .ctx-seg` segments rendered.
- Slot speculative detail: acceptance-by-position, draft acceptance history,
  and tokens/step (`4.22`) rendered.
- Footer ticker + session totals rendered; `j / k navigate` hint visible.
- Data-source badge read `API`; clicking a copy control changed `Copy` →
  `Copied`.

## Automated checks (current)

- Full backend suite (`python3 -m pytest backend/tests -q`) — **144 passed**.
- Frontend component/unit suite (`cd frontend && npm test`) — **44 passed**
  (7 files), covering the 10 matrix rows on synthetic snapshots for both
  backend shapes.
- Production build (`cd frontend && npm run build`) — exit 0.
- Locale parity (`cd frontend && npm run check:locales`) — **361 keys** in
  en, ru, zh.

## Portability matrix checklist

| # | Element | Automated evidence (synthetic both-backend data) | Live basalt host | Live llama.cpp host |
|---|---------|---------------------------------------------------|------------------|---------------------|
| 1 | Hero qualifiers | `presentation.test.js` (en/ru/zh, idle host, log vs API window, missing slots); `presentation.js::composeSpeedQualifiers`; always rendered | Verified: `last 1 s`, `1/2 slots busy` rendered on active and idle host | not run (no host) |
| 2 | Heat coloring | `presentation.test.js` (ratio mapping, idle/unknown → plain, contrast ≥3 across all 9 themes); backend `test_overview_additive.py` session-best | Verified active: computed `rgb(255, 176, 66)`; idle: plain text | not run |
| 3 | Micro-charts | `presentation.test.js` (60s slice, timestamp memo skip, hover value+age); 1Hz render-skip via `createSparkMemo` | Verified: 3 SVG sparklines rendered from live history | not run |
| 4 | Stacked context bar | `slotTable.test.js` (present/absent cached never zero-filled, identical bar for equal backend data); `test_basalt_cached_tokens.py` | Verified: 3 segments (cached / prompt read / generated) rendered per active slot | not run |
| 5 | Spec detail | `slotTable.test.js` (position histogram + tokens/step when fields present, no-draft view unchanged, aggregate MTP untouched) | Verified: acceptance by position, history, tokens/step `4.22` rendered | not run |
| 6 | Footer ticker + totals | `detailFooter.test.js` (three ticker states, totals from `stats`, hidden when absent); `test_overview_stats.py` | Verified: live event ticker and totals strip rendered | not run |
| 7 | Keyboard layer | `keyboard.test.js` (j/k selection, bounds, input/textarea/contenteditable guard, hint chip) | Verified: `j / k navigate` hint rendered | not run |
| 8 | Data-source badge | `llamaStateCard.test.js` (log / API / fallback on both backend types × en/ru/zh) | Verified: `API` badge on basalt live task card | not run |
| 9 | Clipboard fallback | `copyButton.test.js` (Clipboard API, reject → textarea+execCommand, localized copied feedback, controls on model path + task id) | Partial: clicking copy changed `Copy` → `Copied` on localhost; plain-HTTP fallback covered by unit test | manual plain-HTTP copy not run |
| 10 | Locale parity | `npm run check:locales` → 361 keys present in en, ru, zh | n/a (frontend-only) | n/a (frontend-only) |

## Degradation rules observed in tests

- No fabricated figures: unknown `n_prompt_tokens_cache` hides the cached
  segment instead of rendering 0; no draft fields → no histogram/tokens-per-step;
  idle/unknown speeds → plain text color, not a heat color; absent `stats` →
  totals strip hidden; absent events → placeholder, not an empty ticker line.
- Never-degrade rows (1, 2 idle, 6 empty, 7, 9, 10) render on an idle host.
