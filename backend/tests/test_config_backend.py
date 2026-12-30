"""TDD для поля конфига `llama.backend` (backend/config.py, LlamaCfg).

Запуск из корня репозитория:  python -m pytest backend/tests/test_config_backend.py -q
"""
import pytest

from backend.config import load_config

# Минимальный hosts.yaml: один хост с обязательными полями.
# {llama_extra} вставляется внутрь секции llama: (отступ 6 пробелов).
_HOSTS_TMPL = """\
hosts:
  - id: h1
    name: H1
    llama:
      host: 127.0.0.1
      port: 8080
{llama_extra}    ssh:
      host: 127.0.0.1
      password: secret
"""


def _load(tmp_path, llama_extra=""):
    """Записать hosts.yaml во временный каталог и загрузить конфиг."""
    hosts_file = tmp_path / "hosts.yaml"
    hosts_file.write_text(_HOSTS_TMPL.format(llama_extra=llama_extra),
                          encoding="utf-8")
    return load_config(str(tmp_path), hosts_file=str(hosts_file))


# ---------------------------------------------------------------------------
# Явные значения
# ---------------------------------------------------------------------------
def test_explicit_basalt(tmp_path):
    cfg = _load(tmp_path, "      backend: basalt\n")
    assert cfg.hosts[0].llama.backend == "basalt"


def test_explicit_llamacpp(tmp_path):
    cfg = _load(tmp_path, "      backend: llamacpp\n")
    assert cfg.hosts[0].llama.backend == "llamacpp"


def test_explicit_gufo(tmp_path):
    """add-gufo-support: llama.backend: gufo — легитимное значение
    (явный override вместо именованной секции gufo:)."""
    cfg = _load(tmp_path, "      backend: gufo\n")
    assert cfg.hosts[0].llama.backend == "gufo"


# ---------------------------------------------------------------------------
# Значение по умолчанию
# ---------------------------------------------------------------------------
def test_omitted_backend_defaults_to_auto(tmp_path):
    cfg = _load(tmp_path)
    assert cfg.hosts[0].llama.backend == "auto"


# ---------------------------------------------------------------------------
# Неверное значение отклоняется при загрузке
# ---------------------------------------------------------------------------
def test_invalid_backend_rejected(tmp_path):
    with pytest.raises(ValueError):
        _load(tmp_path, "      backend: vllm\n")


# ---------------------------------------------------------------------------
# Legacy-совместимость: hosts.yaml без ключа backend грузится как раньше
# ---------------------------------------------------------------------------
def test_legacy_hosts_yaml_loads_identically(tmp_path):
    cfg = _load(tmp_path)
    llama = cfg.hosts[0].llama
    assert llama.host == "127.0.0.1"
    assert llama.port == 8080
    assert llama.path == ""
    assert llama.interval == 1.0
    assert llama.slow_interval == 30.0
    assert llama.timeout == 3.0
    assert llama.backend == "auto"