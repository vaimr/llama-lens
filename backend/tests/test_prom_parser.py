"""TDD для backend/pollers/_prom.py — парсер Prometheus text exposition
(add-gufo-support, design D5, задача 3.1).

Покрытие:
- базовый счётчик без labels;
- имя метрики с ':' (llamacpp:prompt_tokens_total);
- labels: gufo_request_success_total{finished_reason="stop"} 46;
- несколько samples одного семейства (labels-различимые);
- пропуск '#' (HELP/TYPE) и пустых строк;
- дефектные строки молча пропускаются (нет значения / не-число / мусорное
  имя / незакрытые скобки / labels без пар / NaN-значение);
- не-строковый вход → {};
- гистограммные _sum/_count — обычные имена образцов;
- живой фикстур gufo /metrics: все кураторские семейства на месте.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_prom_parser.py -q
"""
from pathlib import Path

from backend.pollers import _prom

FIXTURES = Path(__file__).parent / "fixtures" / "gufo"


def _fixture_text(name):
    return (FIXTURES / name).read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# Базовый разбор
# ---------------------------------------------------------------------------
def test_parse_plain_counter():
    out = _prom.parse("gufo_device_lost_total 0\n")
    assert out == {"gufo_device_lost_total": [({}, 0.0)]}


def test_parse_metric_name_with_colon():
    """Имена метрик могут содержать ':' (llamacpp:* семейства)."""
    out = _prom.parse("llamacpp:prompt_tokens_total 146634\n")
    assert out == {"llamacpp:prompt_tokens_total": [({}, 146634.0)]}


def test_parse_labels():
    """gufo_request_success_total{finished_reason="stop"} 46."""
    out = _prom.parse('gufo_request_success_total{finished_reason="stop"} 46\n')
    assert out == {"gufo_request_success_total": [({"finished_reason": "stop"}, 46.0)]}


def test_parse_multiple_labels():
    out = _prom.parse('gufo_x_total{a="1",b="2"} 3\n')
    assert out == {"gufo_x_total": [({"a": "1", "b": "2"}, 3.0)]}


def test_parse_multiple_samples_same_family():
    text = ('gufo_request_success_total{finished_reason="stop"} 46\n'
            'gufo_request_success_total{finished_reason="length"} 1\n')
    out = _prom.parse(text)
    assert out["gufo_request_success_total"] == [({"finished_reason": "stop"}, 46.0),
                                                 ({"finished_reason": "length"}, 1.0)]


def test_parse_float_and_exponent():
    out = _prom.parse("llamacpp:kv_cache_usage_ratio 0.25\nm 1e-3\n")
    assert out["llamacpp:kv_cache_usage_ratio"] == [({}, 0.25)]
    assert out["m"] == [({}, 0.001)]


def test_parse_ignores_timestamp_third_field():
    out = _prom.parse("gufo_device_lost_total 7 1798582486000\n")
    assert out == {"gufo_device_lost_total": [({}, 7.0)]}


# ---------------------------------------------------------------------------
# Пропуск мусора
# ---------------------------------------------------------------------------
def test_parse_skips_comments_and_blank_lines():
    text = ("# HELP gufo_device_lost_total Confirmed GPU context losses\n"
            "# TYPE gufo_device_lost_total counter\n"
            "\n"
            "   \n"
            "gufo_device_lost_total 0\n")
    out = _prom.parse(text)
    assert list(out.keys()) == ["gufo_device_lost_total"]


def test_parse_malformed_lines_skipped():
    text = (
        "this is not a metric line\n"          # не-числовое значение
        "llamacpp:kv_cache_usage_ratio oops\n"  # не-число
        "gufo_broken{unclosed_labels 5\n"       # незакрытые скобки
        "gufo_no_value\n"                       # нет значения
        "metric{bad} 5\n"                       # labels без пар
        "gufo_nan_total NaN\n"                  # не-конечное значение
        "gufo_ok_total 2\n"                     # единственная валидная
    )
    out = _prom.parse(text)
    assert out == {"gufo_ok_total": [({}, 2.0)]}


def test_parse_non_string_input():
    assert _prom.parse(None) == {}
    assert _prom.parse(123) == {}
    assert _prom.parse({"a": 1}) == {}


def test_parse_empty_text():
    assert _prom.parse("") == {}


# ---------------------------------------------------------------------------
# Гистограммы: _sum/_count — обычные имена образцов
# ---------------------------------------------------------------------------
def test_parse_histogram_sum_count_are_plain_names():
    text = ("gufo_time_to_first_token_seconds_bucket{le=\"0.5\"} 23\n"
            "gufo_time_to_first_token_seconds_sum 119.41525598099996\n"
            "gufo_time_to_first_token_seconds_count 47\n")
    out = _prom.parse(text)
    assert out["gufo_time_to_first_token_seconds_sum"] == [({}, 119.41525598099996)]
    assert out["gufo_time_to_first_token_seconds_count"] == [({}, 47.0)]
    assert out["gufo_time_to_first_token_seconds_bucket"] == [({"le": "0.5"}, 23.0)]


# ---------------------------------------------------------------------------
# Живая фикстура gufo /metrics (захоплена с реального сервера 0.45.0)
# ---------------------------------------------------------------------------
def test_parse_live_gufo_metrics_fixture():
    out = _prom.parse(_fixture_text("metrics.txt"))
    # кураторские семейства присутствуют
    assert out["llamacpp:prompt_tokens_total"] == [({}, 146634.0)]
    assert out["llamacpp:spec_decode_num_drafts_total"] == [({}, 349.0)]
    assert out["llamacpp:spec_decode_num_draft_tokens_total"] == [({}, 1105.0)]
    assert out["llamacpp:spec_decode_num_accepted_tokens_total"] == [({}, 999.0)]
    assert out["llamacpp:kv_cache_usage_ratio"] == [({}, 0.0)]
    assert out["llamacpp:n_tokens_max"] == [({}, 144436.0)]
    assert out["gufo_prefix_cache_queries_total"] == [({}, 4943475.0)]
    assert out["gufo_prefix_cache_hits_total"] == [({}, 4796841.0)]
    assert out["gufo_device_lost_total"] == [({}, 0.0)]
    assert out["gufo_request_preemptions_total"] == [({}, 0.0)]
    assert out["gufo_request_success_total"] == [({"finished_reason": "stop"}, 46.0),
                                                 ({"finished_reason": "length"}, 1.0)]
    # гистограммные sum/count для средних задержек
    assert out["gufo_time_to_first_token_seconds_sum"] == [({}, 119.41525598099996)]
    assert out["gufo_time_to_first_token_seconds_count"] == [({}, 47.0)]
    assert out["gufo_inter_token_latency_seconds_count"] == [({}, 24816.0)]
    assert out["gufo_e2e_request_latency_seconds_count"] == [({}, 47.0)]
    assert out["gufo_request_queue_seconds_count"] == [({}, 47.0)]
    # per-slot счётчики с labels — присутствуют (куратор их игнорирует)
    assert out["gufo_slot_generated_tokens_total"] == [({"slot": "0"}, 24863.0)]


def test_parse_malformed_fixture_keeps_valid_families():
    """metrics_malformed.txt: валидные семейства разобраны, мусор пропущен."""
    out = _prom.parse(_fixture_text("metrics_malformed.txt"))
    assert out["gufo_device_lost_total"] == [({}, 0.0)]
    assert out["llamacpp:prompt_tokens_total"] == [({}, 146634.0)]
    assert out["llamacpp:requests_processing"] == [({}, 0.0)]
    assert out["gufo_request_success_total"] == [({"finished_reason": "stop"}, 46.0),
                                                 ({"finished_reason": "length"}, 1.0)]
    # мусорные строки не дали семейств
    assert "llamacpp:kv_cache_usage_ratio" not in out
    assert "gufo_broken" not in out
    assert "gufo_no_value" not in out