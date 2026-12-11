# -*- coding: utf-8 -*-
"""
歌词来源 —— 给「正在播放」界面用。只读，绝不写入/改动音乐目录。

按优先级找:
  1. 歌曲同目录同名 .lrc  (常见下载器会把歌词和音频放一起)
  2. data/lyrics/<歌名>.lrc  (用户手工放置, 应用自己的数据目录)
  3. 同目录里去掉空格/括号后同名的 .lrc (宽松匹配)
  4. 音频文件内嵌的歌词标签 (ID3 USLT / Vorbis lyrics / MP4 ©lyr 等)

LRC 文件编码很杂: 简体中文多为 GBK/GB18030, 也有 UTF-8 BOM、繁体 Big5,
这里统一转成 UTF-8 文本再由前端解析时间轴。
"""
import os
import re
import threading

_CACHE = {}
_LOCK = threading.Lock()
_EMPTY = {"ok": False, "text": "", "source": "none"}


def _decode(raw):
    if raw.startswith(b"\xff\xfe") or raw.startswith(b"\xfe\xff"):
        try:
            return raw.decode("utf-16")
        except Exception:
            pass
    for enc in ("utf-8-sig", "utf-8", "gb18030", "big5"):
        try:
            return raw.decode(enc)
        except (UnicodeDecodeError, UnicodeError):
            continue
    return raw.decode("utf-8", "ignore")


def _embedded(path):
    """从音频标签里取内嵌歌词。mutagen 缺失时静默跳过。"""
    try:
        from mutagen import File
        m = File(path, easy=False)
        if not m or not getattr(m, "tags", None):
            return ""
        t = m.tags
        # ID3: USLT 可能有多帧(不同语言)
        try:
            for fr in t.getall("USLT"):
                txt = str(getattr(fr, "text", "") or "").strip()
                if len(txt) > 8:
                    return txt
        except Exception:
            pass
        for key in ("lyrics", "LYRICS", "\u00a9lyr", "WM/Lyrics", "USLT"):
            try:
                v = t.get(key)
                if not v:
                    continue
                if isinstance(v, (list, tuple)):
                    v = v[0] if v else ""
                txt = str(getattr(v, "text", v) or "").strip()
                if len(txt) > 8:
                    return txt
            except Exception:
                pass
        # 兜底: 有些标签键名带前后缀
        try:
            for key in t.keys():
                k = str(key).lower()
                if "lyric" not in k and "uslt" not in k:
                    continue
                v = t[key]
                if isinstance(v, (list, tuple)):
                    v = v[0] if v else ""
                txt = str(getattr(v, "text", v) or "").strip()
                if len(txt) > 8:
                    return txt
        except Exception:
            pass
    except Exception:
        pass
    return ""


def _norm(name):
    return re.sub(r"[\s_\-()\[\]{}·.、,，+＋]", "", name).lower()


def find(root, data_dir, rel):
    """rel 是曲库里的相对文件名。返回 {ok, text, source}。"""
    rel = str(rel or "").replace("\\", "/").lstrip("/")
    if not rel or ".." in rel.split("/"):
        return dict(_EMPTY)
    root_n = os.path.normpath(root)
    full = os.path.normpath(os.path.join(root_n, rel.replace("/", os.sep)))
    if not full.startswith(root_n + os.sep):
        return dict(_EMPTY)

    with _LOCK:
        hit = _CACHE.get(full)
    if hit:
        return dict(hit)                       # 只缓存命中, 后来补放 lrc 也能立刻生效
    if not os.path.isfile(full):
        return dict(_EMPTY)

    stem = os.path.splitext(full)[0]
    base = os.path.splitext(os.path.basename(full))[0]
    cands = [stem + ".lrc", stem + ".LRC", stem + ".Lrc"]
    if data_dir:
        cands.append(os.path.join(data_dir, "lyrics", base + ".lrc"))
    try:
        folder = os.path.dirname(full)
        for fn in os.listdir(folder):
            if not fn.lower().endswith(".lrc"):
                continue
            if _norm(os.path.splitext(fn)[0]) == _norm(base):
                p = os.path.join(folder, fn)
                if p not in cands:
                    cands.append(p)
    except Exception:
        pass

    res = dict(_EMPTY)
    for p in cands:
        try:
            if not p or not os.path.isfile(p) or os.path.getsize(p) > 2_000_000:
                continue
            with open(p, "rb") as f:
                txt = _decode(f.read())
            if txt.strip():
                res = {"ok": True, "text": txt, "source": "lrc"}
                break
        except Exception:
            continue
    if not res["ok"]:
        tag = _embedded(full)
        if tag:
            res = {"ok": True, "text": tag, "source": "tag"}

    if res["ok"]:
        with _LOCK:
            _CACHE[full] = res
    return dict(res)
