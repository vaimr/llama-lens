"""TDD для секции конфига `gufo:` (backend/config.py, _build_host/_build_llama).

Секция `gufo:` — нормализованный алиас `llama:`: та же схема полей, но
парсится в тот же LlamaCfg с принудительным backend="gufo" (add-gufo-support,
design D9).

Покрытие:
- полная секция gufo: (host/port/path/interval/slow_interval/timeout) +
  backend == "gufo";
- минимальная секция gufo: — значения по умолчанию;
- ключ backend внутри gufo: → ValueError (тип задаётся именем секции);
- gufo: + llama: / gufo: + basalt: → ValueError (взаимоисключение обобщено);
- llama: null + gufo: → gufo выигрывает (None = секция отсутствует);
- скаляр вместо маппинга в секции → ValueError;
- регрессия: ни одной секции → пустой LlamaCfg как раньше;
- config/hosts.example.yaml: gufo-пример грузится через load_config() и
  резолвится в backend == "gufo".

Запуск из корня репозитория:
    python -m pytest backend/tests/test_config_gufo_section.py -q
"""
import re
from pathlib import Path

import pytest

from backend.config import load_config

# Минимальный hosts.yaml: один хост; {section} — секция inference-сервера
# (llama:/basalt:/gufo:, отступ 4 пробела) или пустая строка.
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
_GUFO_FULL = (
    "    gufo:\n"
    "      host: 10.0.0.7\n"
    "      port: 9090\n"
    "      path: v1/gufo\n"
    "      interval: 2.0\n"
    "      slow_interval: 60.0\n"
    "      timeout: 5.0\n"
)
_GUFO_MIN = "    gufo:\n      host: 10.0.0.7\n"
_GUFO_WITH_BACKEND = (
    "    gufo:\n"
    "      host: 10.0.0.7\n"
    "      backend: gufo\n"
)
_LLAMA_AND_GUFO = (
    "    llama:\n"
    "      host: 10.0.0.7\n"
    "    gufo:\n"
    "      host: 10.0.0.7\n"
)
_BASALT_AND_GUFO = (
    "    basalt:\n"
    "      host: 10.0.0.7\n"
    "    gufo:\n"
    "      host: 10.0.0.7\n"
)
_LLAMA_NULL_GUFO = (
    "    llama: null\n"
    "    gufo:\n"
    "      host: 10.0.0.7\n"
)


# ---------------------------------------------------------------------------
# Секция gufo: парсится как llama-секция с backend="gufo"
# ---------------------------------------------------------------------------
def test_gufo_section_full_fields(tmp_path):
    """Все поля секции gufo: honored; backend принудительно gufo."""
    cfg = _load(tmp_path, _GUFO_FULL)
    llama = cfg.hosts[0].llama
    assert llama.host == "10.0.0.7"
    assert llama.port == 9090
    assert llama.path == "v1/gufo"
    assert llama.interval == 2.0
    assert llama.slow_interval == 60.0
    assert llama.timeout == 5.0
    assert llama.backend == "gufo"


def test_gufo_section_defaults(tmp_path):
    """Минимальная секция gufo: (только host) — дефолты как у llama:."""
    cfg = _load(tmp_path, _GUFO_MIN)
    llama = cfg.hosts[0].llama
    assert llama.host == "10.0.0.7"
    assert llama.port == 8080
    assert llama.path == ""
    assert llama.interval == 1.0
    assert llama.slow_interval == 30.0
    assert llama.timeout == 3.0
    assert llama.backend == "gufo"


# ---------------------------------------------------------------------------
# Ошибки конфигурации
# ---------------------------------------------------------------------------
def test_gufo_section_rejects_backend_key(tmp_path):
    """backend внутри gufo: → ValueError: тип задаётся именем секции."""
    with pytest.raises(ValueError):
        _load(tmp_path, _GUFO_WITH_BACKEND)


def test_llama_and_gufo_together_rejected(tmp_path):
    """llama: и gufo: одновременно (не None) → ValueError."""
    with pytest.raises(ValueError):
        _load(tmp_path, _LLAMA_AND_GUFO)


def test_basalt_and_gufo_together_rejected(tmp_path):
    """basalt: и gufo: одновременно → ValueError."""
    with pytest.raises(ValueError):
        _load(tmp_path, _BASALT_AND_GUFO)


def test_gufo_section_must_be_mapping(tmp_path):
    """gufo: со скаляром вместо маппинга → ValueError."""
    with pytest.raises(ValueError):
        _load(tmp_path, "    gufo: not-a-mapping\n")


# ---------------------------------------------------------------------------
# None = секция отсутствует
# ---------------------------------------------------------------------------
def test_llama_null_with_gufo_section(tmp_path):
    """llama: null + gufo: → gufo выигрывает, ошибки нет."""
    cfg = _load(tmp_path, _LLAMA_NULL_GUFO)
    llama = cfg.hosts[0].llama
    assert llama.host == "10.0.0.7"
    assert llama.backend == "gufo"


# ---------------------------------------------------------------------------
# Регрессия: поведение без секций не изменилось
# ---------------------------------------------------------------------------
def test_no_section_keeps_empty_llama_cfg(tmp_path):
    """Ни llama:, ни basalt:, ни gufo: → пустой LlamaCfg (host="", backend="auto")."""
    cfg = _load(tmp_path)
    llama = cfg.hosts[0].llama
    assert llama.host == ""
    assert llama.port == 8080
    assert llama.backend == "auto"


# ---------------------------------------------------------------------------
# Имя процесса по умолчанию — по движку (gufo-хосты: comm "gufo")
# ---------------------------------------------------------------------------
def test_gufo_default_process_name(tmp_path):
    """gufo: без process.name → "gufo" (gufo-рантайм не порождает llama-server)."""
    cfg = _load(tmp_path, _GUFO_MIN)
    assert cfg.hosts[0].process_name == "gufo"


def test_gufo_explicit_process_name_wins(tmp_path):
    """Явный process.name на gufo-хосте сохраняется (свой comm/обёртка)."""
    cfg = _load(tmp_path, _GUFO_MIN + "    process:\n      name: gufo-serve\n")
    assert cfg.hosts[0].process_name == "gufo-serve"


def test_non_gufo_default_process_name_unchanged(tmp_path):
    """llama:/basalt:/без секций → прежнее "llama-server"."""
    assert _load(tmp_path).hosts[0].process_name == "llama-server"
    for section in ("    llama:\n      host: 10.0.0.7\n",
                    "    basalt:\n      host: 10.0.0.7\n"):
        cfg = _load(tmp_path, section)
        assert cfg.hosts[0].process_name == "llama-server"
    # явное имя на llama-хосте, разумеется, тоже в силе
    cfg = _load(tmp_path, "    llama:\n      host: 10.0.0.7\n"
                          "    process:\n      name: my-llama\n")
    assert cfg.hosts[0].process_name == "my-llama"


# ---------------------------------------------------------------------------
# config/hosts.example.yaml: gufo-пример грузится и резолвится
# ---------------------------------------------------------------------------
def _uncomment_gufo_block(text: str):
    """Вырезать закомментированный gufo-пример из hosts.example.yaml.

    Блок начинается со строки '# - id: gufo...' и продолжается до первой
    не-комментарной строки; каждая строка разкомментируется снятием '# '
    после отступа (отступы сохраняются).
    """
    lines = text.splitlines()
    out = []
    started = False
    for line in lines:
        if not started:
            if re.match(r"^\s*#\s*- id: gufo", line):
                started = True
                out.append(re.sub(r"^(\s*)#\s?", r"\1", line))
            continue
        if re.match(r"^\s*#", line):
            out.append(re.sub(r"^(\s*)#\s?", r"\1", line))
        else:
            break
    return out


def test_example_file_gufo_host_loads(tmp_path):
    """hosts.example.yaml: gufo-пример через load_config() → backend == "gufo"."""
    example = Path(__file__).resolve().parents[2] / "config" / "hosts.example.yaml"
    text = example.read_text(encoding="utf-8")
    block = _uncomment_gufo_block(text)
    assert block, "gufo-пример не найден в config/hosts.example.yaml"
    hosts_file = tmp_path / "hosts.yaml"
    hosts_file.write_text("hosts:\n" + "\n".join(block) + "\n", encoding="utf-8")
    cfg = load_config(str(tmp_path), hosts_file=str(hosts_file))
    assert len(cfg.hosts) == 1
    llama = cfg.hosts[0].llama
    assert llama.backend == "gufo"
    assert llama.port == 8080
    # gufo 主机进程名缺省 gufo（与示例显式值一致）
    assert cfg.hosts[0].process_name == "gufo"
    # gufo логируется в файл: пример обязан нести log.source: file + path
    assert cfg.hosts[0].log.source == "file"
    assert cfg.hosts[0].log.path