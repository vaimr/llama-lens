"""TDD для секции конфига `basalt:` (backend/config.py, _build_host/_build_llama).

Секция `basalt:` — нормализованный алиас `llama:`: та же схема полей, но
парсится в тот же LlamaCfg с принудительным backend="basalt".

Покрытие:
- полная секция basalt: (host/port/path/interval/slow_interval/timeout) +
  backend == "basalt";
- минимальная секция basalt: — значения по умолчанию (port 8080, interval 1.0,
  slow_interval 30.0, timeout 3.0, path "");
- ключ backend внутри basalt: → ValueError (тип задаётся именем секции);
- llama: и basalt: одновременно (не None) → ValueError;
- llama: null + basalt: → basalt выигрывает (None = секция отсутствует);
- регрессия: ни llama:, ни basalt: → пустой LlamaCfg как раньше;
- скаляр вместо маппинга в секции → ValueError.

Запуск из корня репозитория:
    python -m pytest backend/tests/test_config_basalt_section.py -q
"""
import pytest

from backend.config import load_config

# Минимальный hosts.yaml: один хост; {section} — секция inference-сервера
# (llama:/basalt:, отступ 4 пробела) или пустая строка.
_HOSTS_TMPL = """\
hosts:
  - id: h1
    name: H1
{section}    ssh:
      host: 127.0.0.1
      password: secret
"""


def _load(tmp_path, section=""):
    """Записать hosts.yaml с заданной секцией и загрузить конфиг."""
    hosts_file = tmp_path / "hosts.yaml"
    hosts_file.write_text(_HOSTS_TMPL.format(section=section),
                          encoding="utf-8")
    return load_config(str(tmp_path), hosts_file=str(hosts_file))


# Секции для тестов (отступ 4 пробела = уровень ключа хоста).
_BASALT_FULL = (
    "    basalt:\n"
    "      host: 10.0.0.5\n"
    "      port: 9090\n"
    "      path: v1/bs\n"
    "      interval: 2.0\n"
    "      slow_interval: 60.0\n"
    "      timeout: 5.0\n"
)
_BASALT_MIN = "    basalt:\n      host: 10.0.0.5\n"
_BASALT_WITH_BACKEND = (
    "    basalt:\n"
    "      host: 10.0.0.5\n"
    "      backend: basalt\n"
)
_LLAMA_AND_BASALT = (
    "    llama:\n"
    "      host: 10.0.0.5\n"
    "    basalt:\n"
    "      host: 10.0.0.5\n"
)
_LLAMA_NULL_BASALT = (
    "    llama: null\n"
    "    basalt:\n"
    "      host: 10.0.0.5\n"
)


# ---------------------------------------------------------------------------
# Секция basalt: парсится как llama-секция с backend="basalt"
# ---------------------------------------------------------------------------
def test_basalt_section_full_fields(tmp_path):
    """Все поля секции basalt: honored; backend принудительно basalt."""
    cfg = _load(tmp_path, _BASALT_FULL)
    llama = cfg.hosts[0].llama
    assert llama.host == "10.0.0.5"
    assert llama.port == 9090
    assert llama.path == "v1/bs"
    assert llama.interval == 2.0
    assert llama.slow_interval == 60.0
    assert llama.timeout == 5.0
    assert llama.backend == "basalt"


def test_basalt_section_defaults(tmp_path):
    """Минимальная секция basalt: (только host) — дефолты как у llama:."""
    cfg = _load(tmp_path, _BASALT_MIN)
    llama = cfg.hosts[0].llama
    assert llama.host == "10.0.0.5"
    assert llama.port == 8080
    assert llama.path == ""
    assert llama.interval == 1.0
    assert llama.slow_interval == 30.0
    assert llama.timeout == 3.0
    assert llama.backend == "basalt"


# ---------------------------------------------------------------------------
# Ошибки конфигурации
# ---------------------------------------------------------------------------
def test_basalt_section_rejects_backend_key(tmp_path):
    """backend внутри basalt: → ValueError: тип задаётся именем секции."""
    with pytest.raises(ValueError):
        _load(tmp_path, _BASALT_WITH_BACKEND)


def test_llama_and_basalt_together_rejected(tmp_path):
    """llama: и basalt: одновременно (не None) → ValueError."""
    with pytest.raises(ValueError):
        _load(tmp_path, _LLAMA_AND_BASALT)


def test_basalt_section_must_be_mapping(tmp_path):
    """basalt: со скаляром вместо маппинга → ValueError."""
    with pytest.raises(ValueError):
        _load(tmp_path, "    basalt: not-a-mapping\n")


def test_llama_section_must_be_mapping(tmp_path):
    """llama: со скаляром вместо маппинга → ValueError (не AttributeError)."""
    with pytest.raises(ValueError):
        _load(tmp_path, "    llama: not-a-mapping\n")


# ---------------------------------------------------------------------------
# None = секция отсутствует
# ---------------------------------------------------------------------------
def test_llama_null_with_basalt_section(tmp_path):
    """llama: null + basalt: → basalt выигрывает, ошибки нет."""
    cfg = _load(tmp_path, _LLAMA_NULL_BASALT)
    llama = cfg.hosts[0].llama
    assert llama.host == "10.0.0.5"
    assert llama.backend == "basalt"


# ---------------------------------------------------------------------------
# Регрессия: поведение без секций не изменилось
# ---------------------------------------------------------------------------
def test_no_section_keeps_empty_llama_cfg(tmp_path):
    """Ни llama:, ни basalt: → пустой LlamaCfg (host="", backend="auto")."""
    cfg = _load(tmp_path)
    llama = cfg.hosts[0].llama
    assert llama.host == ""
    assert llama.port == 8080
    assert llama.backend == "auto"