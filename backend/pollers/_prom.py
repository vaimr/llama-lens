"""Prometheus text exposition парсер (gufo `/metrics`).

Только чтение одного тела: без зависимостей, без реестра метрик.
Формат (https://prometheus.io/docs/specs/datamodeling/): строки
`name{label="v",...} value [timestamp]`, комментарии/HELP/TYPE начинаются
с `#`, имена могут содержать `:` (например `llamacpp:prompt_tokens_total`).
Histogram отдаёт `_sum`/`_count`/`_bucket` как обычные сэмплы разных имён.

`parse` возвращает `{family: [(labels_dict, float_value), ...]}`:
неизвестные семейства просто присутствуют в словаре (куратор их игнорирует),
битые строки пропускаются без исключений.
Совместимо с Python 3.9.
"""
import math
import re
from typing import Any, Dict, List, Optional, Tuple

# один сэмпл: (labels, value)
Sample = Tuple[Dict[str, str], float]

_NAME_START = re.compile(r"[A-Za-z_:]")
_EXEMPLAR = re.compile(r"\s+#")

# экранированные последовательности в значениях лейблов
_UNESCAPE = {"n": "\n", "t": "\t", "\\": "\\", '"': '"'}


def _labels_and_rest(s: str) -> Tuple[Optional[Dict[str, str]], str]:
    """Разобрать `{...}` в начале строки → (лейблы, остальное). None = мусор."""
    if not s.startswith("{"):
        return {}, s
    labels: Dict[str, str] = {}
    i, n = 1, len(s)
    while True:
        while i < n and s[i] in " ,":
            i += 1
        if i >= n:
            return None, s
        k0 = i
        while i < n and s[i] not in "=,}":
            i += 1
        key = s[k0:i].strip()
        if not key or i >= n or s[i] != "=":
            return None, s
        i += 1
        if i >= n or s[i] != '"':
            return None, s
        i += 1
        val = []
        closed = False
        while i < n:
            c = s[i]
            if c == "\\" and i + 1 < n:
                val.append(_UNESCAPE.get(s[i + 1], s[i + 1]))
                i += 2
            elif c == '"':
                closed, i = True, i + 1
                break
            else:
                val.append(c)
                i += 1
        if not closed:
            return None, s
        labels[key] = "".join(val)
        if i < n and s[i] == ",":
            continue
        if i < n and s[i] == "}":
            return labels, s[i + 1:]
        return None, s


def _sample(line: str) -> Optional[Tuple[str, Dict[str, str], float]]:
    """Одна строка сэмпла → (имя, лейблы, значение); мусор → None."""
    i, n = 0, len(line)
    while i < n and (line[i].isalnum() or line[i] in "_:."):
        i += 1
    name = line[:i]
    if not name or not _NAME_START.match(name[0]):
        return None
    labels, rest = _labels_and_rest(line[i:])
    if labels is None:
        return None
    rest = _EXEMPLAR.split(rest.strip(), 1)[0].strip()   # убрать exemplar-хвост
    parts = rest.split()
    if not parts or len(parts) > 2:   # value [+ timestamp]
        return None
    try:
        value = float(parts[0])
    except ValueError:
        return None
    if not math.isfinite(value):      # NaN/±Inf не данные → строка пропускается
        return None
    if len(parts) == 2:
        try:
            float(parts[1])           # необязательный timestamp (игнорируется)
        except ValueError:
            return None               # мусор вместо timestamp → мусорная строка
    return name, labels, value


def parse(text: Any) -> Dict[str, List[Tuple[Dict[str, str], float]]]:
    """Текст exposition-формата → {family: [(labels, value), ...]}. Не бросает."""
    out: Dict[str, List[Tuple[Dict[str, str], float]]] = {}
    if not isinstance(text, str):
        return out
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        s = _sample(line)
        if s is None:
            continue
        out.setdefault(s[0], []).append((s[1], s[2]))
    return out


def single(families: Dict[str, List[Tuple[Dict[str, str], float]]],
           name: str) -> Optional[float]:
    """Значение первого (обычно единственного) сэмпла семейства."""
    samples = families.get(name)
    if not samples:
        return None
    return samples[0][1]


def by_label(families: Dict[str, List[Tuple[Dict[str, str], float]]],
             name: str, label: str) -> Dict[str, float]:
    """Семейство с лейблом → {значение_лейбла: сумма}. Сэмплы без лейбла — мимо."""
    out: Dict[str, float] = {}
    for labels, value in families.get(name) or []:
        key = labels.get(label)
        if key is None:
            continue
        out[key] = out.get(key, 0.0) + value
    return out


def mean(families: Dict[str, List[Tuple[Dict[str, str], float]]],
         family: str) -> Optional[float]:
    """Среднее histogram'а: `<family>_sum` / `<family>_count` (count > 0)."""
    total = single(families, family + "_sum")
    count = single(families, family + "_count")
    if total is None or count is None or count <= 0:
        return None
    return total / count
