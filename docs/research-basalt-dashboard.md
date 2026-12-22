# Исследование: дашборд basalt 0.10.0 (http://rtx:8080/)

> Research-отчёт для llama-lens. Дата: 2026-12-22. Инстанс: `http://rtx:8080/`, basalt 0.10.0, модель `qwen4-a3b-ud-q4_k_m-35b-rtx` (Qwen4-35B-A3B-NVFP4, 1× RTX 5080, 2 слота).
>
> Метод: только GET-запросы (36 шт.), JS-бандлы дашборда скачаны в `/tmp/basalt-web/` и разобраны grep'ом; `/metrics` и потоки суммаризированы python-скриптами без дампa сырых payload'ов. Каждое утверждение ниже снабжено ссылкой на конкретный endpoint-ответ.

## 1. Точка входа дашборда

`GET /` (`curl -i http://rtx:8080/`) отдаёт **полноценную HTML-страницу** (7936 байт, `Content-Type: text/html`), а не редирект:

- `Server: BaseHTTP/0.6 Python/3.14.10`; CSP-заголовок `frame-ancestors 'self' http://localhost:* ...`.
- `<title>Basalt</title>`, vanilla JS **без бандлера**: 13 отдельных файлов `web/*.js` (app.js 61.5KB, chat.js 52.9KB, marked.js 59.7KB, topbar.js 26.7KB, console-panes.js 26.5KB, monitor.js 22KB, share.js 22.3KB, bench.js 12KB, console-kit.js 7.6KB, i18n.js 5.1KB, lock.js 4.8KB, shell.js 3.3KB, logs.js 0.7KB) + `web/app.css` + шрифты `fonts/geist-*.woff2`.
- i18n: 9 локалей (`web/i18n-{en,ar,es,fr,it,ko,ru,tr,zh}.js`).
- Две страницы-представления в одном HTML (роутинг через `history.pushState`, shell.js): **Console** (`/`) и **Requests** (`/api-monitor`). `GET /api-monitor` возвращает тот же HTML (7936 байт, побайтово тот же shell).
- Разметка Console: hero-блок (Decode / Prefill / Experts-карта) + вкладки `req | stats | slots | hw | logs`; footer — тикер последней строки лога, totals, кнопка Support.

Документация сервера (running.md, секция «The page on its own port»): дашборд можно вынести на отдельный порт флагом `--web-port`; этот порт отдаёт страницу, `/web/*`, шрифты, `/api-monitor`, `/status` и данные страницы (`/api/state/stream`, `/api/logs`, `/api/monitor`).

## 2. Эндпоинты, которые реально вызывает фронтенд дашборда

Извлечены grep'ом по скачанным бандлам (`fetch(`, `new WebSocket`, `EventSource`, строки вида `api/...`). WebSocket и EventSource в коде **нет вообще** — все стримы сделаны через `fetch` + `ReadableStream` (см. §6).

### 2.1 Стримы (SSE-подобные, один на весь shell)

| Endpoint | Механизм |Cadence | Источник в JS |
|---|---|---|---|
| `GET api/state/stream` | fetch + reader, кадры `event: state` / `data: {...}`, разделитель `\n\n` | ~1 кадр/сек + по изменениям (проверка каждые 100 мс — running.md); retry через 2 с | topbar.js:332 (`stream(() => "api/state/stream", ...)`) |
| `GET api/logs/stream?after=<id>&instance=<id>` | тот же `stream()` (topbar.js:24–60), кадры `event: logs` | push по мере появления строк; курсор `after` + `instance` для реконнекта | app.js:684 |

Оба стрима: ключ API передаётся в заголовке `Authorization: Bearer`, никогда в URL (комментарий topbar.js:23). Лимит — **8 одновременных клиентов на SSE-эндпоинт** (running.md, «The stats page»).

### 2.2 Опрос (polling)

| Endpoint | Cadence | Условие | Источник |
|---|---|---|---|
| `GET api/monitor` | **700 мс**, если есть live-запросы, иначе **2000 мс** (`timer = setTimeout(refresh, records.some(live) ? 700 : 2000)`) | только пока открыта вкладка Requests (`active`) | monitor.js:237, 264 |
| `GET api/monitor?id=<id>` | по выбору запроса + повтор, пока запрос live | то же | monitor.js:252 |

### 2.3 POST-эндпоинты (действия пользователя)

| Endpoint | Назначение | Источник |
|---|---|---|
| `POST v1/load`, `POST v1/unload`, `POST sleep`, `POST wake` | управление моделями (body `{model: id}`) | topbar.js:94 |
| `POST api/pricing` | диалог цен (ставки $/M tokens) | app.js:781 |
| `POST api/totals-reset` | сброс session totals | app.js:798 |
| `POST api/monitor/clear` | очистка журнала запросов | monitor.js:302 |
| `POST v1/chat/completions` | чат-drawer и Bench (`stream: true`, `stream_options.include_usage`, `chat_template_kwargs.enable_thinking`, `reasoning_effort`) | chat.js:633, bench.js:130 |

### 2.4 Эндпоинты «Salty» (встроенный ассистент чата)

| Endpoint | Назначение | Источник |
|---|---|---|
| `GET api/salty/config` | конфиг-файл сервера + командная строка (без секретов) | chat.js:291 |
| `GET api/docs/search?q=<query>` | поиск по встроенной документации | chat.js:529 |
| `GET api/docs/read?path=<p>&section=<s>` | чтение раздела документации | chat.js:555 |

`GET api/pricing` без POST → `404 {"error":{"message":"not found"}}` (проверено).

### 2.5 Полный список маршрутов из OpenAPI

`GET /openapi.json` → OpenAPI 3.1.0, title «Basalt», version 0.10.0, **28 путей** (документация рендерится на `/docs` Swagger UI и `/redoc`):

```
GET  /health            GET  /metrics           GET  /props             GET  /slots
GET  /status            GET  /v1/models         GET  /v1/models/{model} GET  /v1/status
POST /tokenize          POST /detokenize        POST /apply-template    POST /api/v1/generate
POST /api/extra/generate/stream                 POST /api/extra/tokencount
POST /v1/chat/completions  POST /v1/completions   POST /v1/messages      POST /v1/messages/count_tokens
POST /v1/responses
POST /v1/load  POST /v1/unload  POST /sleep  POST /wake  POST /pause
POST /v1/vram  POST /v1/trace  POST /v1/cache/clear  POST /v1/answer_now
```

Собственные эндпоинты дашборда (`/api/state/stream`, `/api/logs/stream`, `/api/logs`, `/api/monitor`, `/api/salty/config`, `/api/docs/*`, `/api/pricing`, `/api/totals-reset`, `/api-monitor`, `/openapi.json`, `/docs`, `/redoc`, `/web/*`) в OpenAPI-документ **не входят** — это отдельный слой web-консоли (api.md: «The server answers its own API's OpenAPI 3.1 document at `/openapi.json`»).

## 3. Инвентарь полей: что даёт дашборд сверх текущего скоупа llama-lens

Состояние Console приходит одним объектом из `api/state/stream`. Верхнеуровневые ключи (проверено, последний кадр стрима): `best, conversation, engine, experts_map, gaps, hardware, hardware_static, history, live, models, requests, slots, started, startup, swap, totals`.

Ниже — только то, чего **нет** в текущем скоупе llama-lens (ctx usage, mtp/draft acceptance, slot states, gen/prompt speed, model info уже покрыты через `/slots`, `/props`, `/v1/models`).

### 3.1 `live` — живое состояние движка (не покрыто)

```json
{"state":"generating","phase":"reading the prompt","prompt_tokens":117558,"generated":0,
 "elapsed_s":22.3,"tok_s":75.4,"prefill_tok_s_mean":13094.5,"queued":2,
 "slots":{"total":2,"active":1,"queue_depth":2},
 "queue":[{"api":"openai","model":"...","prompt_tokens":117558,"waited_s":22.3}],
 "kv":{"used_tokens":374179,"capacity_tokens":524288},"preempted":0,"load":null}
```

Ценно: **очередь** (`queued`, `queue[].waited_s` — сколько запрос waited), **KV-пул** (`kv.used_tokens / kv.capacity_tokens` — elastic ceiling 524288 при max_context 262144), **preempted** (вытесненные запросы, их KV-ячейки уехали в RAM), `prefill_tok_s_mean` (средняя скорость чтения промпта), `phase` (человекочитаемая фаза).

### 3.2 `engine` — конфигурация и память движка (не покрыто)

Ключи (полный список из кадра): `model, max_context, version, commit, quant, context, spec, mtp_max, lookup, batch_slots, slot_cache, continuous, engine, eos_ids, text_prompt, gpus, kv, kv_resident, expert_slots, expert_cache_mib, expert_slots_primary, expert_cache_primary_mib, vram_free_mib, cvec, arena_mib, pool_workers, pcie_frac, conversation_cache_mib, conversation_cache_slots, conversation_cache_min_free_mib, conversation_cache_min_tokens, tail_role_token, vram_elastic, ram_experts_mib, kv_room, media_cache, elastic_kv_ceiling, batch_slots_asked, batch_slots_granted, running, preempted, preemptions, preempted_slots, spill, expert_total, logit_bias`.

Живые значения: `spec: 8, mtp_max: 8, lookup: 3, quant: "NVFP4", kv: "int8", expert_slots: 4173, expert_total: 10240, expert_cache_mib: 11540, arena_mib: 17320, ram_experts_mib: 17320, vram_free_mib: 596, pcie_frac: "0.55", pool_workers: 7, kv_room: "cuda0:6291456000:524288"`.

Ценно: **разбивка VRAM/RAM по слоям** (expert cache vs arena vs KV), `spill` (выгрузка весов на RAM/SSD — дашборд рисует предупреждение «weights on SSD → slower decode», app.js:344–352), `preemptions` (счётчик вытеснений), `conversation_cache_*` (парковка диалогов).

### 3.3 `hardware` / `hardware_static` — телеметрия железа из API (дублирует SSH-поллер)

`hardware.gpus[0]` (текущие значения): `util: 100, mem_used: 16019357696, mem_total: 17094934528, temp: 60, power: 221.4, power_limit: 360.0, pcie_gen: 5, pcie_width: 16, pcie_rx_mb, pcie_tx_mb, sm_clock: 2767, mem_clock: 14801, throttle: "", mem_used_peak, expert_slots: 4173, h2d_gbps: null, vram_parts: {experts: 7386169344, kv: 4586471424, other: 4046716928}`.

Плюс `cpu: 28.7, cpu_ccd, ram_used, ram_total, ram_parts, disk_read_mb, disk_hist[60]`; `hardware_static`: `gpus[{index,name,bus}], cpu_name, cores, threads, driver, cuda`.

**Уникальное относительно SSH-поллера llama-lens**: `vram_parts` (сколько VRAM занимают experts / kv / other по отдельности), `power_limit`, `throttle`, `mem_used_peak`, `pcie_rx/tx_mb`, `disk_hist`. Остальное — дубликат того, что уже собирает `ssh_host.py` (D7 это учитывает).

### 3.4 `history` — серверные гистограммы за 60 секунд (не покрыто)

`history.tok_s[60]`, `history.prefill_tok_s_mean[60]`, `history.slot_tok_s[slotId][60]`, `history.gpus[0].{util,power,temp,mem_used,pcie_rx_mb,pcie_tx_mb}[60]` — по 60 точек на ряд (проверено длиной массивов). Дашборд рисует 60-секундные чарты Decode/Prefill. Для llama-lens малополезно: свои ring-буферы уже дают 1 час истории.

### 3.5 `totals` — агрегаты с момента старта (не покрыто)

```json
{"since":1797954243,"requests":380,"prompt":35741808,"reused":24787007,"written":946361,
 "prompt_ms":833679.7,"decode_ms":5581914.8,
 "cost_input_per_million":0,"cost_output_per_million":0,"cost_cache_write_per_million":0,
 "cost_cache_hit_per_million":0,"cost_usd":0.0}
```

Ценно: **авторитетные счётчики с момента старта** (requests, prompt/reused/written tokens, время чтения/генерации) — кросс-чек для `stats.py`, который сейчас считает дельты `/slots`. `reused/prompt` = 69% — готовая метрика hit-rate префикс-кэша. `cost_*` — заготовки тарификации (ставки задаются через `POST api/pricing`).

### 3.6 `best` — рекорды с момента старта (не покрыто)

```json
{"decode":{"tok_s":158.4,"id":"r_0332","time":1797961855.97,"output_tokens":456},
 "prefill":{"tok_s":19345.9,"id":"r_0319","time":1797961590.12,"read_tokens":161341}}
```

### 3.7 `conversation` — кэш парковки диалогов (не покрыто; пуст на момент замера)

Поля из console-panes.js:230–236: `parked, bytes, evictions, refused, restored, restored_ms`. На живом инстансе `{}` (conversation cache выключен: `engine.conversation_cache_mib: 0`).

### 3.8 `gaps` — диагностика пауз декодирования (не покрыто)

```json
{"v":1,"enabled":false,"bar_ms":50.0,"gap_max_ms":1038.7,
 "counts":{"window_gpu":0,"cpu_offload":633,"kv":0,"emit":0,"idle":0,"command":745,"other":0},
 "last":[{"slot":1,"card":null,"t":1797962634.46,"gap_ms":461.8,"cause":"command","site":"batch_window"},...],
 "decode_busy_s":...,"decode_tokens":...,"engine_start":...,"slots":...}
```

Ценно: причины пауз декодирования (`cause`: command / cpu_offload / kv / emit / idle) — готовая диагностика «почему скорость проседает».

### 3.9 `experts_map` — карта размещения экспертов (визуализация)

`{kind:"experts", total:10240, window_s:1, tier[576], routed[576], recent[576]}` — 576 срезов весов, каждый с уровнем размещения (VRAM/RAM/SSD). Дашборд рисует heat-map и «пробег» forward-pass'а. Для мониторинга малополезно (сырые массивы), но это **единственный источник**, показывающий, где физически живут эксперты.

### 3.10 `models[]` — расширенный статус моделей (частично покрыто)

Отличия от `/v1/models`: `status: {value: "loaded"|"loading"|"unloaded"|"failed", error}`, `asleep`, `parked_mib` (модель выгружена в RAM), `running`, `queued`, `source: "preset"`, `reasoning: {supported_efforts: ["xhigh","high","low","none"], default_effort}`, `kv: {supported: ["fp16","int8","nvfp4","k8v4","k8v5"], default, experimental}`, `basalt: {gpus, gpu_ids, kv, slots, video}`.

### 3.11 `requests[]` — журнал последних запросов в state-стриме (не покрыто)

12 записей, поля: `id, path, slot, time, duration_s, finish, prompt_tokens, reused, output_tokens, prompt_ms, decode_tok_s, hit_rate, pcie_share, ssd_share, drafts_offered, drafts_accepted, ttft_s, draft_len`. Пример: `{"id":"r_0380","duration_s":64.6,"prompt_tokens":65279,"output_tokens":1501,"decode_tok_s":121.9,"hit_rate":0.542,"drafts_offered":1655,"drafts_accepted":1069,"ttft_s":52.38,"draft_len":3.47}`.

### 3.12 `startup` / `swap` / `started`

`startup: {state:"ready", total:1, checked:1, failed:[]}` — проверка пресетов моделей при старте; `swap: null`; `started: 1797961583` (unix-время старта сервера).

## 4. `/metrics`: JSON и Prometheus-формат

### 4.1 JSON (`GET /metrics`)

**25 273 байта** — не «сотни КБ», как предположение D7. Верхнеуровневые ключи совпадают с state-стримом минус `slots`: `best, conversation, engine, experts_map, gaps, hardware, hardware_static, history, live, models, requests, started, startup, swap, totals`. `experts_map` сейчас содержит массивы по **576** элементов (не 10k+, как записано в design.md — вероятно, payload менялся между версиями или нагрузкой).

### 4.2 Prometheus (`GET /metrics?format=prometheus`, либо `Accept: text/plain`)

**19 443 байта, 50 семейств метрик** (проверено `grep -c "^# HELP"`), все с префиксом `basalt_`, per-model метрики несут лейбл `model_name`. Поддержка `GET /metrics?model=NAME` (configuration/models.md). Полный список семейств:

- **Запросы/слоты**: `requests_running`, `requests_waiting`, `request_slots`, `requests_preempted`, `preemptions_total`, `preemption_seconds_total`, `requests_finished_total{finished_reason}`, `queue_refused_total{reason}` (из docs), `request_queue_time_seconds` (histogram), `time_to_first_token_seconds` (histogram), `request_duration_seconds` (histogram), `time_per_output_token_seconds` (histogram).
- **KV-кэш**: `kv_cache_used_tokens`, `kv_cache_capacity_tokens`, `kv_refused_total{reason}`, `gpu_memory_part_bytes{part="kv"}`.
- **GPU/память**: `gpu_memory_used_bytes{gpu,name}`, `gpu_memory_total_bytes{gpu,name}`, `gpu_memory_used_bytes_peak`, `gpu_utilization_ratio`, `gpu_temperature_celsius`, `gpu_power_watts`, `gpu_expert_slots`, `ram_used_bytes`, `ram_total_bytes`, `ram_part_bytes`, `ram_experts_bytes`, `resident_budget_requested_bytes` (из docs).
- **Токены/кэш**: `prompt_tokens_total`, `generation_tokens_total`, `prefix_cache_hit_tokens_total`, `prefix_cache_query_tokens_total`, `prompt_seconds_total`, `decode_seconds_total`, `max_context_tokens`, `model_state{state}` (one-hot: idle/reading/generating/loading/asleep/unloaded).
- **Скорости**: `decode_tokens_per_second`, `prefill_tokens_per_second`.
- **Draft/MTP**: `draft_tokens_total`, `draft_tokens_accepted_total`, **`draft_position_offered_total`**, **`draft_position_accepted_total`** — счётчики по каждой 1-based позиции draft'а (продвинутая аналогика `accept_pos[]` из `/slots`, но в виде монотонных counter'ов).
- **Эксперты**: `experts`, `expert_lookups_total` (по tier'ам).
- **Декод-паузы**: `decode_gaps_over_bar_total` (по cause), `decode_gap_last_ms`, `decode_gap_max_ms`, `engine_decode_busy_seconds_total`, `engine_decode_tokens_total`.
- **High-water marks**: `*_peak` (requests_running_peak, requests_waiting_peak, kv_cache_used_tokens_peak, gpu_memory_used_bytes_peak) — sampled each second.
- Из docs (metrics.md/running.md), появляются при включённом conversation cache: `conversation_parking_refused_total`, `conversation_parking_decisions_total{decision}`, `conversation_cache_locked_bytes`, `conversation_cache_lock_skipped_bytes_total`.

Пример живых значений: `basalt_kv_cache_used_tokens 291061`, `basalt_kv_cache_capacity_tokens 524288`, `basalt_draft_tokens_total 218308`, `basalt_draft_tokens_accepted_total 134346` (acceptance 61.5%), `basalt_prefix_cache_hit_tokens_total 25091856`, `basalt_decode_tokens_per_second 74`.

## 5. Эндпоинты вне текущего скоупа llama-lens (кроме дашбордных)

### 5.1 `GET /status` — живой статус текущего запроса

```json
{"busy":true,"queued":0,"phase":"reading the prompt","prompt_tokens":188392,"generated":0,
 "path":"/v1/chat/completions","max_tokens":32000,"api":"openai","model":"...",
 "run_windows":1073,"run_tokens":2584,"elapsed_s":11.3,"tokens_per_s":232.6,"tokens_per_s_mean":241.4,
 "tool":null,"tail":"","prompt_ms":null,"decode_ms":null,"decoded":null,"passes":null,
 "windows":null,"window_tokens":null,"slot":null,"reused":null,"thread":139777661728448}
```

Один запрос за раз (текущий active), `tokens_per_s_mean` — среднее за весь запрос (в `/slots` `tok_s` — мгновенное).

### 5.2 `GET /v1/status` — richest single-endpoint (не покрыто)

```json
{"service":"basalt","model":"...","loaded":true,"loading":false,"load":null,"asleep":false,
 "auto_load":true,"external_sleep":false,
 "structured_output":{"formats":["json_object","json_schema"],"method":"grammar",
                      "constrained_decoding":true,"stream_buffered":false},
 "engine":"0.10.0","started":1797961583,"uptime_s":1613,"cache_max_tokens":262144,
 "context":{"native":262144,"max_positions":262144,"elastic_kv_ceiling":524288},
 "concurrency":{"serving":2,"requested":2,"running":2,"queued":0,"preempted":0,"preemptions":0},
 "dialects":["/v1/chat/completions","/v1/messages","/v1/responses"],
 "vision":{"enabled":true,"available":true,"error":null},
 "activity":{"requests":421,"in_flight":1,"last_request_at":...}}
```

### 5.3 `GET /health` — эволюция контракта

Текущий ответ содержит поля, отсутствовавшие в записи design.md: **`percent: null`** и **`swap: null`** (прогресс загрузки модели в % — running.md: «`/health` and `/metrics` show the load: `load.percent` and `load.gib`»; при `--health-loading 503` отдаёт 503 с `progress`, `message`, `Retry-After`).

### 5.4 Прочее из OpenAPI/docs

- `/tokenize`, `/detokenize` — токенизатор.
- `/v1/models/{model}` — отдельная модель.
- `/v1/completions`, `/v1/messages` (+ `/count_tokens`), `/v1/responses` — альтернативные API-диалекты (Anthropic/OpenAI Responses).
- Контролы: `/v1/load`, `/v1/unload`, `/sleep`, `/wake`, `/pause` (внешнее владение GPU: `{"unload":true}` → 503 на новые запросы), `/v1/vram` (ресайз tier'а), `/v1/trace`, `/v1/cache/clear`, `/v1/answer_now`.
- Совместимость llama.cpp/KoboldCpp: `/apply-template`, `/api/v1/generate`, `/api/extra/generate/stream`, `/api/extra/tokencount`.
- `GET /api/logs` — JSON-журнал строк (тот же формат кадров, что у `/api/logs/stream`: `{lines:[{id,t,src,lvl,msg}], next, instance_id}`; проверено).
- **Встроенная документация**: `/api/docs/search?q=`, `/api/docs/read?path=` — сервер отдаёт собственные docs (metrics.md, running.md, api.md, console.md, configuration/*.md, sampling и др.). Docs ссылаются на `github.com/jesdga95/basalt` и `basaltllm.com` (about.md) — т.е. у проекта есть публичные материалы, а «no public docs» в контексте задачи верно лишь отчасти: документация **встроена в сервер** и доступна по HTTP.

## 6. Механизмы live-push (SSE/WebSocket)

- **WebSocket нет, EventSource нет** (grep по всем 13 бандлам). Использован кастомный SSE-подобный транспорт: `fetch(path)` → `r.body.getReader()` → парсер кадров `createLogParser` (logs.js): фреймы, разделённые `\n\n`, строки `data: {...}` → `JSON.parse`.
- Два стрима: `api/state/stream` (состояние, ~1 кадр/сек; замер: 7 кадров за 6 с ≈ 26 KB/кадр ≈ 31 KB/с на клиента) и `api/logs/stream` (лог; замер: 65 KB за 5 с под нагрузкой).
- Реконнект: retry через 2 с (topbar.js:52); лог-стрим поддерживает курсор `?after=<id>&instance=<id>`, детект рестарта сервера по смене `instance_id`, флаг `dropped` при потере строк из bounded-буфера.
- Shared publisher: «a shared publisher serves all clients without per-client snapshot queues, and reconnecting clients receive its latest snapshot»; лимит 8 клиентов на эндпоинт (running.md).
- Ключ API — только в заголовке `Authorization: Bearer` (никогда в URL); при 401 дашборд показывает lock-screen.

## 7. Рекомендации для llama-lens

### 7.1 Что стоит принять (по возрастанию сложности)

1. **`/v1/status` как источник для model-card и live-карточки** (~2–4 ч). Один дешёвый GET на slow-цикл (30 с) даёт: `concurrency.{running,queued,preempted,preemptions}`, `context.{native,elastic_kv_ceiling}`, `uptime_s`, `vision`, `structured_output`, `asleep/auto_load/external_sleep`, `activity.requests`. Это напрямую обогащает D5 (live-task view) и модельную карточку; не конфликтует ни с одним решением.
2. **`totals` + `best` из state-стрима или `/metrics` JSON** (~2–3 ч). Авторитетные счётчики с момента старта (`requests, prompt, reused, written, prompt_ms, decode_ms, since`) — кросс-чек/дополнение к дельта-счётчику `stats.py`; `best.decode/prefill` — готовые рекорды для карточки модели. Источник: `/metrics` JSON (25 KB, один вызов на slow-цикл) — без стримов.
3. **`/health.percent` / `load.percent`** (~1 ч). Прогресс загрузки модели в существующую offline/loading-ветку поллера (сейчас basalt-хост не показывает процент загрузки).
4. **Prometheus-формат `/metrics?format=prometheus` как опциональный источник** (~4–6 ч, см. §7.2).
5. **`gaps` (decode-паузы по cause)** — будущий change (~4–8 ч): готовая диагностика просадок скорости (`cause: command/cpu_offload/kv/emit/idle`), которой нигде больше нет.
6. **`conversation` cache-статистика** — будущий change (D7 уже отложил): `parked/bytes/evictions/refused/restored`.

### 7.2 Конфликт с D7 (no `/metrics` polling)

D7 обоснован двумя тезисами: (а) «payload — сотни КБ на вызов», (б) hardware-секция дублирует SSH-поллер.

- Тезис (а) **устарел для текущего инстанса**: `GET /metrics` = 25 273 байта, `?format=prometheus` = 19 443 байта (замерено). `experts_map` — 576-элементные массивы, а не 10k+. Однако payload растёт с числом моделей/запросей в `requests[]` и может меняться между версиями — опора на «25 KB» как на гарантию рискованна.
- Тезис (б) остаётся в силе: `hardware.*` дублирует `ssh_host.py`.
- **Вывод**: D7 для текущего change сохраняем (скоуп и так покрыт `/slots`+`/props`+`/v1/models`+`/health`). Но Prometheus-формат — единственный кандидат, который стоит рассмотреть в будущем change'е: он (1) в 1.3 раза меньше JSON-варианта, (2) стандартный формат (готовый импорт в любой monitoring stack без парсера кастомного JSON), (3) содержит то, чего `/slots` не даёт в принципе: **`draft_position_offered/accepted_total`** (acceptance по позициям draft'а как counter'ы — лучше для алертов, чем дельты `/slots`), **TTFT/queue/duration/TPOT-гистограммы**, **`prefix_cache_hit/query_tokens_total`** (hit-rate), **preemption-счётчики**, **`*_peak` high-water marks**, **`decode_gaps_over_bar_total{cause}`**. Компромисс: опрашивать `?format=prometheus` раз в `slow_interval` (30 с), а не в `interval` (1 с), и не трогать hardware-часть.

### 7.3 Что НЕ брать

- **State-стрим как источник для поллера**: ~26 KB/кадр × 1 кадр/с на хост — дороже текущего `/slots`-опроса; llama-lens и так строит свои ring-буферы на 1 час, серверные `history.*` — только 60 с.
- **`api/monitor` (журнал запросов с транскриптами)**: это поверхность отладки запросов (полные prompt/response/reasoning), не метрики; polling 700 мс/2 с — лишняя нагрузка; `timings.draft_n/draft_n_accepted` дублируются в `/slots` (`drafts_offered/drafts_accepted`).
- **`experts_map`**: визуализация, не телеметрия.
- **`api/docs/*`, `api/salty/config`, чат/bench/pricing**: функциональность дашборда, не мониторинга.

### 7.4 Попутные находки, влияющие на design.md

1. Запись «`/metrics` → experts_map arrays of 10k+ elements» и «hundreds of KB per call» (D7) расходится с живым замером (576 элементов, 25 KB) — стоит перепроверить перед будущим revisit'ом D7.
2. Контракт `/health` в design.md неполон: есть `percent`, `swap` (замер `GET /health`).
3. У basalt есть встроенная HTTP-документация (`/api/docs/search`, `/api/docs/read`, `/openapi.json`, `/docs`) — «no public docs» стоит уточнить: docs встроены в сервер; about.md ссылается на github.com/jesdga95/basalt.
4. `/v1/status` в design.md не упомянут вовсе — при том что это самый информативный дешёвый endpoint (см. §7.1.1).

---

### Приложение: сводка запросов (36 GET, все read-only)

| # | Endpoint | Результат |
|---|---|---|
| 1 | `GET /` | HTML 7936 B, title Basalt |
| 2–14 | `GET /web/{i18n,logs,topbar,share,bench,lock,marked,chat,console-kit,console-panes,app,monitor,shell}.js` | 13 бандлов, 305 KB суммарно |
| 15 | `GET /api/state/stream` (6 с) | 7 кадров `event: state`, 183 KB |
| 16 | `GET /api/logs/stream` (5 с) | кадры `event: logs`, 65 KB |
| 17 | `GET /api/monitor` | `{capacity:100, in_flight:2, requests:[78]}` |
| 18 | `GET /api/monitor?id=2ec44b954d00` | транскрипт: input/output/reasoning/tools/tool_calls/timings/usage |
| 19 | `GET /metrics` | JSON 25 273 B |
| 20 | `GET /api/salty/config` | command_line + config (без секретов) |
| 21 | `GET /api/docs/search?q=basalt` | results[{path,heading,snippet}] |
| 22 | `GET /api/pricing` | 404 (POST-only) |
| 23 | `GET /api-monitor` | тот же HTML shell |
| 24 | `GET /api/docs/read?path=configuration/sampling.md` | 15 961 B |
| 25 | `GET /api/docs/search?q=metrics+dashboard+stream` | подсказки по metrics.md/running.md/api.md |
| 26 | `GET /api/docs/read?path=metrics.md` | 6 921 B |
| 27–28 | `GET /api/docs/read?path=running.md` | 16 069 B (stats page, web-port) |
| 29 | `GET /api/docs/read?path=api.md` | 3 127 B |
| 30 | `GET /status` | живой статус запроса |
| 31 | `GET /metrics?format=prometheus` | 19 443 B, 50 семейств |
| 32 | `GET /openapi.json` | OpenAPI 3.1.0, 28 путей |
| 33 | `GET /api/docs/read?path=console.md` | 9 676 B |
| 34 | `GET /api/logs` | JSON-журнал `{lines,next,instance_id}` |
| 35 | `GET /v1/status` | concurrency/context/vision/structured_output/activity |
| 36 | `GET /health` | + поля `percent`, `swap` |