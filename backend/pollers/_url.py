"""HTTP 采集器共用：host:port → http://host:port（IPv6 字面量加方括号）。"""


def base_url(host: str, port: int) -> str:
    h = host
    if ":" in h and not h.startswith("["):  # IPv6 字面量需要方括号
        h = "[%s]" % h
    return "http://%s:%d" % (h, port)