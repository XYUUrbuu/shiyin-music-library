# -*- coding: utf-8 -*-
"""
当前 Windows 桌面壁纸读取(只读), 给主界面「透见桌面」皮肤用。

为什么不让浏览器直接"透明":
  WebView2 / 浏览器窗口本身是不透明的, 强行 frameless 会丢掉标题栏和窗口拖拽。
  这里改由后端读出系统当前显示的那张壁纸, 前端铺满窗口并让卡片玻璃化,
  看起来就是桌面透过来了; 换壁纸、幻灯片轮播都会自动跟着变。

只读系统 API / 注册表 / 壁纸文件, 不写任何文件, 也不碰音乐目录。
非 Windows 或读不到时返回 ok=False, 前端会退化为纯色玻璃背景。
"""
import os
import sys
import time
import hashlib

_CACHE = {"at": 0.0, "info": None}
_CACHE_TTL = 1.5          # 秒; 前端轮询壁纸版本时不必每次都调系统 API
SPI_GETDESKWALLPAPER = 0x0073


def _registry_value(hive, subkey, name):
    try:
        import winreg
        with winreg.OpenKey(hive, subkey) as k:
            return winreg.QueryValueEx(k, name)[0]
    except Exception:
        return ""


def _win_paths():
    """按可靠性依次找当前壁纸文件: 系统 API → 注册表 → 主题缓存。"""
    paths = []

    if sys.platform == "win32":
        try:
            import ctypes
            u32 = ctypes.windll.user32
            u32.SystemParametersInfoW.argtypes = [
                ctypes.c_uint, ctypes.c_uint, ctypes.c_void_p, ctypes.c_uint
            ]
            u32.SystemParametersInfoW.restype = ctypes.c_int
            buf = ctypes.create_unicode_buffer(1024)
            if u32.SystemParametersInfoW(SPI_GETDESKWALLPAPER, 1024, buf, 0):
                if buf.value.strip():
                    paths.append(buf.value.strip())
        except Exception:
            pass

    try:
        import winreg
        p = _registry_value(winreg.HKEY_CURRENT_USER,
                            r"Control Panel\Desktop", "WallPaper")
        if p:
            paths.append(str(p).strip())
    except Exception:
        pass

    # Windows 主题 / 幻灯片: 注册表里可能只有这个无扩展名的缓存文件
    appdata = os.environ.get("APPDATA", "")
    if appdata:
        theme_dir = os.path.join(appdata, "Microsoft", "Windows", "Themes")
        paths.append(os.path.join(theme_dir, "TranscodedWallpaper"))
        cached = os.path.join(theme_dir, "CachedFiles")
        try:
            for fn in sorted(os.listdir(cached)):
                paths.append(os.path.join(cached, fn))
        except Exception:
            pass

    out, seen = [], set()
    for p in paths:
        try:
            p = os.path.normpath(os.path.expandvars(p))
            if p.lower() in seen:
                continue
            seen.add(p.lower())
            if os.path.isfile(p) and os.path.getsize(p) > 128:
                out.append(p)
        except Exception:
            continue
    return out


def _background_color():
    """桌面设成纯色时没有壁纸文件, 读系统配色当底色。格式是 'R G B'。"""
    try:
        import winreg
        raw = _registry_value(winreg.HKEY_CURRENT_USER,
                              r"Control Panel\Colors", "Background")
        parts = str(raw).split()
        if len(parts) >= 3:
            r, g, b = (max(0, min(255, int(x))) for x in parts[:3])
            return "#%02x%02x%02x" % (r, g, b)
    except Exception:
        pass
    return "#dfe3ee"


def image_mime(head):
    """按文件头判定图片类型: 主题缓存文件往往没有扩展名。"""
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith(b"BM"):
        return "image/bmp"
    if head.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head.startswith((b"II*\x00", b"MM\x00*")):
        return "image/tiff"
    return ""


def _probe(path):
    try:
        st = os.stat(path)
        with open(path, "rb") as f:
            head = f.read(16)
        mime = image_mime(head)
        if not mime:
            return None
        ident = hashlib.md5(
            ("%s|%d|%d" % (path, st.st_size, int(st.st_mtime))).encode("utf-8")
        ).hexdigest()[:16]
        return {"path": path, "mime": mime, "size": st.st_size, "id": ident}
    except Exception:
        return None


def info():
    """壁纸元信息。前端先轮询这个, id 变了才重新下载图片。"""
    now = time.time()
    if _CACHE["info"] is not None and now - _CACHE["at"] < _CACHE_TTL:
        return dict(_CACHE["info"])

    color = _background_color()
    found = None
    for p in _win_paths():
        found = _probe(p)
        if found:
            break

    data = ({"ok": True, "id": found["id"], "mime": found["mime"],
             "size": found["size"], "color": color, "desktop": True}
            if found else
            {"ok": False, "id": "solid:" + color, "mime": "",
             "size": 0, "color": color, "desktop": sys.platform == "win32"})
    _CACHE["at"] = now
    _CACHE["info"] = data
    return dict(data)


def read_bytes(max_size=30 * 1024 * 1024):
    """返回 (图片字节, MIME), 读不到就返回 None。只读取, 不缓存到磁盘。"""
    for p in _win_paths():
        probe = _probe(p)
        if not probe or probe["size"] > max_size:
            continue
        try:
            with open(p, "rb") as f:
                return f.read(), probe["mime"]
        except Exception:
            continue
    return None
