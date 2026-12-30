"""modalities 归一化（basalt / gufo 共用）。

两种服务器形状都出现过：
- /props 的 dict 形式：{"vision": true, "video": false, "audio": false}
  （basalt、gufo 0.45）；
- /v1/models 的 architecture.input_modalities 列表形式：["text", "image", ...]。
列表按 OpenAI modalities 词表判断（image → 视觉）。

llama.cpp 的 /props 解析（内联列表判断）保持原样，不走这里。
兼容 Python 3.9。
"""
from typing import Any, Dict


def modalities(m: Any) -> Dict[str, bool]:
    """任意形状的 modalities → {vision, video, audio}（缺字段 = False）。"""
    if isinstance(m, dict):
        return {"vision": bool(m.get("vision")),
                "video": bool(m.get("video")),
                "audio": bool(m.get("audio"))}
    if isinstance(m, list):
        return {"vision": "image" in m, "video": "video" in m, "audio": "audio" in m}
    return {"vision": False, "video": False, "audio": False}
