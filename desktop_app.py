# -*- coding: utf-8 -*-
"""
拾音 · 私人音乐库 — 桌面应用

用 WebView2 (pywebview) 开一个独立窗口, 内置一个只读本地 HTTP 服务:
  · 页面资源 (index.html / style.css / app.js / songs.data.js)
  · 封面图片
  · 音频流 (支持 HTTP Range, 可拖动进度条; 按文件头魔数返回正确 MIME)

音乐目录只读, 绝不修改或删除任何原始文件。
"""
import os
import sys
import json
import time
import socket
import threading
import shutil
import mimetypes
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse, quote, parse_qs

try:
    import library_watch
except Exception:          # 打包漏了也不该让应用起不来, 只是没有自动同步
    library_watch = None

try:
    import lyrics_source   # 正在播放界面的歌词读取(只读)
except Exception:
    lyrics_source = None

try:
    import wallpaper_source   # 主界面「透见桌面」皮肤(只读当前桌面壁纸)
except Exception:
    wallpaper_source = None

# ---------------------------------------------------------------- 路径
if getattr(sys, "frozen", False):
    # PyInstaller 打包后: 可执行文件所在目录是"用户目录", _MEIPASS 是只读资源目录
    APP_DIR = os.path.dirname(os.path.abspath(sys.executable))
    RES_DIR = os.path.join(sys._MEIPASS, "web")
else:
    APP_DIR = os.path.dirname(os.path.abspath(__file__))
    RES_DIR = os.path.join(APP_DIR, "web")

# 用户数据目录: 放配置和缓存, 不污染音乐目录
DATA_DIR = os.path.join(APP_DIR, "data")
CONFIG_PATH = os.path.join(DATA_DIR, "config.json")
LIBRARY_PATH = os.path.join(DATA_DIR, "songs.json")
CACHE_DIR = os.path.join(DATA_DIR, "covers")
# 用户上传的自定义封面: 与自动提取的 covers/ 分开存放, 重扫曲库不会清理这里
USER_COVER_DIR = os.path.join(DATA_DIR, "user-covers")
FEATURES_CACHE = os.path.join(DATA_DIR, "_features_cache.json")
# 用户自己攒的东西: 我的歌库 + 听歌时长统计
USERDATA_PATH = os.path.join(DATA_DIR, "userdata.json")

DEFAULT_MUSIC_ROOT = r"D:\歌曲"
APP_TITLE = "拾音 · 私人音乐库"
APP_VERSION = "1.0"

# 后台目录监视线程(见 main), 用来做"往目录里加歌就自动出现"
WATCHER = None


def _watch_log(msg):
    _dbg("[watch] " + msg)
    print("[watch] " + msg, flush=True)


# ---------------------------------------------------------------- 配置
def load_config():
    cfg = {"musicRoot": DEFAULT_MUSIC_ROOT}
    try:
        if os.path.exists(CONFIG_PATH):
            with open(CONFIG_PATH, encoding="utf-8") as f:
                cfg.update(json.load(f))
    except Exception:
        pass
    return cfg


def save_config(cfg):
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------- MIME
MAGIC = [
    (b"ID3", "audio/mpeg"),
    (b"\xff\xfb", "audio/mpeg"), (b"\xff\xf3", "audio/mpeg"), (b"\xff\xf2", "audio/mpeg"),
    (b"\xff\xfa", "audio/mpeg"), (b"\xff\xf1", "audio/mpeg"),
    (b"fLaC", "audio/flac"),
    (b"OggS", "audio/ogg"),
]


def sniff_mime(path):
    """按文件头魔数判定 MIME, 不信任扩展名(有几个文件扩展名是错的)。"""
    try:
        with open(path, "rb") as f:
            head = f.read(16)
    except Exception:
        return "application/octet-stream"
    ext = os.path.splitext(path)[1].lower()
    if head.startswith(b"RIFF") and len(head) >= 12:
        if head[8:12] == b"WEBP":
            return "image/webp"
        if head[8:12] == b"WAVE":
            return "audio/wav"
    if len(head) >= 8 and head[4:8] == b"ftyp":
        return "video/mp4" if ext in (".mp4", ".m4v") else "audio/mp4"
    if head.startswith(b"wOF2"):
        return "font/woff2"
    for sig, mime in MAGIC:
        if head.startswith(sig):
            return mime
    if ext == ".webp":
        return "image/webp"
    if ext in (".jpg", ".jpeg"):
        return "image/jpeg"
    if ext == ".png":
        return "image/png"
    if ext == ".woff2":
        return "font/woff2"
    if ext == ".woff":
        return "font/woff"
    if ext == ".mp4":
        return "video/mp4"
    if ext == ".webm":
        return "video/webm"
    if ext in (".html", ".htm"):
        return "text/html; charset=utf-8"
    if ext == ".css":
        return "text/css; charset=utf-8"
    if ext == ".js":
        return "application/javascript; charset=utf-8"
    if ext == ".json":
        return "application/json; charset=utf-8"
    if ext == ".svg":
        return "image/svg+xml"
    return mimetypes.guess_type(path)[0] or "application/octet-stream"



def _dbg(msg):
    """windowed 模式下 stderr 不可见, 写到日志文件。"""
    if not os.environ.get("SHIYIN_DEBUG"):
        return
    try:
        with open(os.path.join(APP_DIR, "_debug.log"), "a", encoding="utf-8") as f:
            f.write(str(msg) + "\n")
    except Exception:
        pass


# ---------------------------------------------------------------- 运行时状态
class State:
    def __init__(self):
        self.music_root = DEFAULT_MUSIC_ROOT
        self.lock = threading.Lock()

    def set_root(self, p):
        with self.lock:
            self.music_root = os.path.abspath(p)

    def root(self):
        with self.lock:
            return self.music_root


STATE = State()


def safe_join(base, rel):
    """把相对路径拼到 base 下, 并阻止越权访问。"""
    base_n = os.path.normpath(base)
    full = os.path.normpath(os.path.join(base_n, rel.replace("/", os.sep)))
    if full != base_n and not full.startswith(base_n + os.sep):
        return None
    return full


# ---------------------------------------------------------------- HTTP 服务
class Handler(BaseHTTPRequestHandler):
    server_version = "ShiyinMusic/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def handle_one_request(self):
        # 浏览器关标签页/音频流中途断开是常态, 不必刷一屏堆栈
        try:
            super().handle_one_request()
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError, TimeoutError):
            self.close_connection = True

    # ---------- 路由 ----------
    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", ""):
            self.send_response(302)
            self.send_header("Location", "/index.html")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/api/library":
            self.send_json(LIBRARY_PATH)
            return
        if path == "/api/version":
            # 前端每几秒轮询一次, 只回一个几百字节的小对象。
            # 曲库变了(ts 变)再拉 /api/library 全量, 省得反复传 1MB。
            self.send_json_bytes(library_version())
            return
        if path == "/api/config":
            self.send_json_bytes({
                "musicRoot": STATE.root(),
                "version": APP_VERSION,
                "appDir": APP_DIR,
            })
            return
        if path == "/api/lyrics":
            rel = parse_qs(urlparse(self.path).query).get("f", [""])[0]
            data = (lyrics_source.find(STATE.root(), DATA_DIR, rel)
                    if lyrics_source else {"ok": False, "text": "", "source": "none"})
            self.send_json_bytes(data)
            return
        # 主界面「透见桌面」皮肤: 当前 Windows 桌面壁纸(只读)
        if path == "/api/wallpaper/version":
            self.send_json_bytes(wallpaper_source.info() if wallpaper_source else
                                 {"ok": False, "id": "none", "color": "#dfe3ee"})
            return
        if path == "/api/wallpaper":
            got = wallpaper_source.read_bytes() if wallpaper_source else None
            if not got:
                self.send_error(404)
                return
            data, mime = got
            meta = wallpaper_source.info()
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-Wallpaper-Id", meta.get("id", ""))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
            return
        # 库数据 (JS 版, 前端 <script src="songs.data.js"> 直接加载)
        if path == "/songs.data.js":
            js = os.path.join(DATA_DIR, "songs.data.js")
            if os.path.isfile(js):
                return self.send_file(js)
            self.send_error(404)
            return
        # 封面 (自动提取的)
        if path.startswith("/covers/"):
            rel = path[len("/covers/"):]
            full = safe_join(CACHE_DIR, rel)
            if full and os.path.isfile(full):
                return self.send_file(full)
            self.send_error(404)
            return
        # 用户上传的自定义封面 (独立目录, 不会被重扫曲库清理)
        if path.startswith("/user-covers/"):
            rel = path[len("/user-covers/"):]
            full = safe_join(USER_COVER_DIR, rel)
            if full and os.path.isfile(full):
                return self.send_file(full)
            self.send_error(404)
            return
        # 音频 (音乐目录下的文件)
        if path.startswith("/media/"):
            rel = unquote(path[len("/media/"):])
            full = safe_join(STATE.root(), rel)
            if full and os.path.isfile(full):
                return self.send_file(full)
            self.send_error(404)
            return
        # 页面资源
        rel = unquote(path.lstrip("/"))
        full = safe_join(RES_DIR, rel)
        if full and os.path.isfile(full):
            if os.path.basename(full) == "index.html":
                return self.send_index(full)
            return self.send_file(full)
        self.send_error(404)

    def send_index(self, full):
        """发送 index.html, 注入桌面端标记。"""
        try:
            with open(full, "rb") as f:
                html = f.read().decode("utf-8")
        except Exception:
            self.send_error(404)
            return
        marker = '<script>window.__DESKTOP__=true;</script>'
        if "</head>" in html:
            html = html.replace("</head>", marker + "\n</head>", 1)
        else:
            html = marker + html
        data = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_HEAD(self):
        path = urlparse(self.path).path
        rel = unquote(path.lstrip("/"))
        if path.startswith("/media/"):
            rel = unquote(path[len("/media/"):])
            full = safe_join(STATE.root(), rel)
        elif path.startswith("/covers/"):
            full = safe_join(CACHE_DIR, path[len("/covers/"):])
        elif path.startswith("/user-covers/"):
            full = safe_join(USER_COVER_DIR, path[len("/user-covers/"):])
        else:
            full = safe_join(RES_DIR, rel)
        if full and os.path.isfile(full):
            return self.send_file(full, head_only=True)
        self.send_error(404)

    def send_json(self, path):
        try:
            with open(path, "rb") as f:
                data = f.read()
        except Exception:
            self.send_error(404)
            return
        self.send_json_bytes(data)

    def send_json_bytes(self, obj):
        if isinstance(obj, (dict, list)):
            data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        else:
            data = obj
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ---------- 文件响应(支持 Range, 进度条可拖动) ----------
    def send_file(self, full, head_only=False):
        try:
            size = os.path.getsize(full)
        except OSError:
            self.send_error(404)
            return
        ctype = sniff_mime(full)
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        partial = False
        if rng:
            try:
                m = rng.replace("bytes=", "").split("-")
                if m[0]:
                    start = int(m[0])
                    if m[1]:
                        end = int(m[1])
                elif m[1]:
                    start = max(0, size - int(m[1]))
                if start >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", "bytes */%d" % size)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                end = min(end, size - 1)
                partial = True
            except Exception:
                start, end, partial = 0, size - 1, False
        length = end - start + 1
        self.send_response(206 if partial else 200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        if partial:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if head_only:
            return
        try:
            with open(full, "rb") as f:
                f.seek(start)
                remain = length
                while remain > 0:
                    chunk = f.read(min(65536, remain))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remain -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass


def free_port(start=8900):
    """从 8900 起找一个空闲端口。

    刻意避开 8899 —— 那是网页版 server.py 的固定端口,
    两边同时开着也不会互相抢占。
    """
    for p in range(start, start + 60):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    return None


# ---------------------------------------------------------------- 库构建
def _library_outdated(root, data):
    """磁盘上的歌和曲库里记的对不上(加了/删了/改了)就返回 True。

    启动时用它决定要不要重扫: 用户关着应用往目录里丢了几首歌, 再打开就该
    直接看到, 而不是非要手动点"重新扫描"。
    """
    if library_watch is None:
        return False
    old_fp = data.get("fingerprint")
    if not old_fp:
        return True                      # 老数据没记指纹, 重扫一次顺手补上
    try:
        fp, _count = library_watch.scan_fingerprint(root)
    except Exception:
        return False
    return fp != old_fp


def ensure_library(cfg, on_progress=None, force=False):
    """确保 songs.json / 封面 就绪。数据放在 APP_DIR/data, 不写进音乐目录。

    force=True 时跳过"复用已有数据"和"迁移网页版数据"两个分支,
    强制真正重新扫描音乐目录(重新扫描按钮走这条路)。
    """
    root = cfg["musicRoot"]
    os.makedirs(CACHE_DIR, exist_ok=True)

    # 已构建过、根目录没变、磁盘上的文件也和曲库对得上 -> 直接用
    if not force and os.path.exists(LIBRARY_PATH):
        try:
            with open(LIBRARY_PATH, encoding="utf-8") as f:
                old = json.load(f)
            same_root = (os.path.normcase(old.get("root", ""))
                         == os.path.normcase(os.path.abspath(root)))
            if same_root and not _library_outdated(root, old):
                old = _shrink_covers(old)
                _patch_library(old)
                return old
        except Exception:
            pass

    # 迁移网页版的数据目录(如果之前在同一台机器上跑过网页版)
    legacy = os.path.join(root, "音乐库网页")
    if not force and os.path.exists(os.path.join(legacy, "songs.json")) and not os.path.exists(LIBRARY_PATH):
        try:
            shutil.copy2(os.path.join(legacy, "songs.json"), LIBRARY_PATH)
            if os.path.exists(os.path.join(legacy, "_features_cache.json")):
                shutil.copy2(os.path.join(legacy, "_features_cache.json"), FEATURES_CACHE)
            legacy_covers = os.path.join(legacy, "covers")
            if os.path.isdir(legacy_covers):
                for fn in os.listdir(legacy_covers):
                    src = os.path.join(legacy_covers, fn)
                    dst = os.path.join(CACHE_DIR, fn)
                    if not os.path.exists(dst):
                        shutil.copy2(src, dst)
            with open(LIBRARY_PATH, encoding="utf-8") as f:
                data = json.load(f)
            if os.path.normcase(data.get("root", "")) == os.path.normcase(os.path.abspath(root)):
                data = _shrink_covers(data)
                if library_watch is not None:
                    try:
                        data["fingerprint"] = library_watch.scan_fingerprint(root)[0]
                    except Exception:
                        pass
                _patch_library(data)
                return data
        except Exception:
            pass

    # 重新扫描
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import build_library

    data = build_library.build(
        root=root,
        web=DATA_DIR,
        covers=CACHE_DIR,
        progress=on_progress,
        media_base="/media/",
        cover_base="/covers/",
    )
    # 记下构建时的目录指纹, 下次启动/重启时据此判断曲库是不是过期了
    if library_watch is not None:
        try:
            data["fingerprint"] = library_watch.scan_fingerprint(root)[0]
        except Exception:
            pass
    # build_library 写的是 songs.json / songs.data.js, 但 JS 版需要包一层 window.LIBRARY
    _write_library(data)
    return data


def rebuild_from_watch():
    """监视线程发现目录变化后调用。

    走完整的 build(热缓存命中已有文件, 只有新歌才真的解码), 这样歌手名解析、
    情绪标签、统计数字、自动歌单全都跟着一起更新, 不会出现"新歌加进去了但
    歌手页没有它"这种半更新状态。
    """
    cfg = load_config()
    root = cfg.get("musicRoot") or DEFAULT_MUSIC_ROOT
    if not os.path.isdir(root):
        _watch_log("音乐目录不见了: %s" % root)
        return
    STATE.set_root(root)
    ensure_library(cfg, force=True)
    _watch_log("曲库已重建")


def _shrink_covers(data):
    """把封面缩到 480px 转 JPEG, 顺带修正扩展名。返回处理后的数据。"""
    changed = False
    for s in data.get("songs", []):
        c = s.get("c")
        if not c:
            continue
        # 老数据里 c 可能是 "covers/xxx.jpg", 新数据是 "xxx.jpg"
        rel = c[len("covers/"):] if c.startswith("covers/") else c
        p = os.path.join(CACHE_DIR, rel.replace("/", os.sep))
        if not os.path.isfile(p):
            continue
        try:
            from PIL import Image
            import io
            before = os.path.getsize(p)
            im = Image.open(p)
            if max(im.size) <= 480 and im.format == "JPEG":
                s["c"] = rel
                continue
            im = im.convert("RGB")
            im.thumbnail((480, 480), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=86, optimize=True)
            data_bytes = buf.getvalue()
            if len(data_bytes) >= before:
                s["c"] = rel
                continue
            with open(p, "wb") as f:
                f.write(data_bytes)
            new = os.path.splitext(p)[0] + ".jpg"
            if new != p:
                if os.path.exists(new):
                    os.remove(p)
                else:
                    os.rename(p, new)
                rel = os.path.basename(new)
                changed = True
            s["c"] = rel
        except Exception as e:
            _dbg("封面压缩失败: %s %s" % (c, e))
            continue
    if changed:
        # artistCover 里也可能有同一个封面
        covers = set()
        for s in data.get("songs", []):
            if s.get("c"):
                covers.add(s["c"])
        for k, v in list(data.get("artistCover", {}).items()):
            base = os.path.basename(v or "")
            if base in covers:
                data["artistCover"][k] = base
    return data


def _patch_library(data):
    """给已有数据补上新字段(老版本网页版生成的数据缺 mediaBase/coverBase)。"""
    data.setdefault("mediaBase", "/media/")
    data.setdefault("coverBase", "/covers/")
    # 老数据的封面路径是 "covers/xxx.jpg", 新的是 "xxx.jpg" + coverBase 前缀
    for s in data.get("songs", []):
        c = s.get("c")
        if c and c.startswith("covers/"):
            s["c"] = c[len("covers/"):]
    for k, v in list(data.get("artistCover", {}).items()):
        if v and v.startswith("covers/"):
            data["artistCover"][k] = v[len("covers/"):]
    _write_library(data)


def _write_library(data):
    """写出 songs.json + songs.data.js。

    走"临时文件 + 原子替换": 后台重建和前端请求会同时发生, 直接覆盖的话
    /api/library 可能读到写了一半的 JSON。Windows 上目标文件正被读时
    os.replace 会失败, 所以重试几次。
    """
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    for path, head in ((LIBRARY_PATH, ""),
                       (os.path.join(DATA_DIR, "songs.data.js"), "window.LIBRARY = ")):
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            if head:
                f.write(head)
            f.write(payload)
            if head:
                f.write(";\n")
        for attempt in range(5):
            try:
                os.replace(tmp, path)
                break
            except OSError:
                if attempt == 4:
                    os.remove(tmp)
                    raise
                time.sleep(0.15)


def library_version():
    """给前端轮询用的轻量版本号: 文件修改时间 + 曲目数。"""
    try:
        st = os.stat(LIBRARY_PATH)
        count = 0
        try:
            with open(LIBRARY_PATH, encoding="utf-8") as f:
                count = len(json.load(f).get("songs", []))
        except Exception:
            count = 0
        return {
            "ts": int(st.st_mtime * 1000),
            "count": count,
            "building": bool(WATCHER and WATCHER.building),
        }
    except Exception:
        return {"ts": 0, "count": 0, "building": bool(WATCHER and WATCHER.building)}


# ---------------------------------------------------------------- 系统标题栏配色
# WebView2 只画网页, 最上面那条标题栏是 Windows 画的; 浅色系统下它是白的,
# 深色唱片机页一开就很突兀。这里用 DWM 把标题栏染成页面主色(Win11 支持
# DWMWA_CAPTION_COLOR / TEXT_COLOR), 传空颜色则恢复系统默认。
_DWM_DARK_MODE = 20
_DWM_CAPTION_COLOR = 35
_DWM_TEXT_COLOR = 36
_DWM_COLOR_DEFAULT = 0xFFFFFFFF


def _main_hwnd():
    if sys.platform != "win32":
        return None
    try:
        import ctypes
        u32 = ctypes.windll.user32
        u32.FindWindowW.argtypes = [ctypes.c_wchar_p, ctypes.c_wchar_p]
        u32.FindWindowW.restype = ctypes.c_void_p
        return u32.FindWindowW(None, APP_TITLE)
    except Exception as e:
        _dbg("[titlebar] FindWindowW: %r" % (e,))
        return None


def _hex_rgb(value):
    v = str(value or "").strip().lstrip("#")
    if len(v) == 3:
        v = "".join(c * 2 for c in v)
    if len(v) != 6:
        return None
    try:
        return int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16)
    except ValueError:
        return None


def apply_titlebar(bg_hex, fg_hex):
    """bg_hex 为空 = 恢复系统默认(白色标题栏)。返回读回值方便验收。"""
    if sys.platform != "win32":
        return {"ok": False, "error": "not windows"}
    try:
        import ctypes
        hwnd = _main_hwnd()
        if not hwnd:
            return {"ok": False, "error": "window not found"}
        h = ctypes.c_void_p(hwnd)
        dwm = ctypes.windll.dwmapi
        bg = _hex_rgb(bg_hex)
        fg = _hex_rgb(fg_hex) or ((255, 255, 255) if bg else (0, 0, 0))
        # COLORREF = 0x00BBGGRR
        cap = _DWM_COLOR_DEFAULT if not bg else (bg[2] << 16) | (bg[1] << 8) | bg[0]
        txt = _DWM_COLOR_DEFAULT if not bg else (fg[2] << 16) | (fg[1] << 8) | fg[0]
        lum = (0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) if bg else 255
        dark = ctypes.c_int(1 if lum < 128 else 0)
        # 20 是 Win11 / 新 Win10 的沉浸式深色, 19 是老 Win10 的同一个属性
        for idx in (_DWM_DARK_MODE, 19):
            dwm.DwmSetWindowAttribute(h, idx, ctypes.byref(dark), 4)
        ccap, ctxt = ctypes.c_uint(cap), ctypes.c_uint(txt)
        hr1 = dwm.DwmSetWindowAttribute(h, _DWM_CAPTION_COLOR, ctypes.byref(ccap), 4)
        hr2 = dwm.DwmSetWindowAttribute(h, _DWM_TEXT_COLOR, ctypes.byref(ctxt), 4)
        read = ctypes.c_uint()
        hr3 = dwm.DwmGetWindowAttribute(h, _DWM_CAPTION_COLOR, ctypes.byref(read), 4)
        return {"ok": hr1 == 0 and hr2 == 0, "caption": bg_hex or "default",
                "hr": [hr1, hr2], "readback": hex(read.value) if hr3 == 0 else None}
    except Exception as e:
        _dbg("[titlebar] DWM failed: %r" % (e,))
        return {"ok": False, "error": str(e)}


# ---------------------------------------------------------------- JS API
class DesktopApi:
    """暴露给前端 window.DESKTOP_API。"""

    def __init__(self, window_holder):
        # window_holder 是一个 dict, 键为 "win"; 用 _window() 取真实窗口对象
        self.win = window_holder
        self.cfg = load_config()

    def _window(self):
        """从 holder 中取出窗口对象(还没创建时返回 None)。"""
        holder = self.win
        if isinstance(holder, dict):
            return holder.get("win")
        return holder

    # ---- 下载: 弹系统"另存为", 然后复制文件 ----
    def save_song(self, rel_path, filename):
        try:
            src = safe_join(STATE.root(), rel_path)
            if not src or not os.path.isfile(src):
                return {"ok": False, "error": "源文件不存在"}
            win = self._window()
            if win is None:
                return {"ok": False, "error": "窗口未就绪"}
            # 预填文件名, 去掉不合法的盘符字符
            default = filename or os.path.basename(src)
            default = "".join(c for c in default if c not in '\\/:*?"<>|')
            # 默认落在用户「下载」目录, 避免和音乐库里的原文件重名冲突
            default_dir = os.path.join(os.path.expanduser("~"), "Downloads")
            if not os.path.isdir(default_dir):
                default_dir = os.path.dirname(src)
            result = win.create_file_dialog(
                webview.FileDialog.SAVE,
                directory=default_dir,
                save_filename=default,
            )
            if not result:
                return {"ok": False, "cancelled": True}
            dest = result[0] if isinstance(result, (tuple, list)) else result
            shutil.copy2(src, dest)
            return {"ok": True, "path": dest}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ---- 自定义封面: 选图片 -> 返回 dataURL 供前端预览 ----
    def choose_cover_image(self):
        """弹系统"打开图片"对话框, 读成 data:image/...;base64,... 返回。"""
        try:
            win = self._window()
            if win is None:
                return {"ok": False, "error": "窗口未就绪"}
            result = win.create_file_dialog(
                webview.FileDialog.OPEN,
                allow_multiple=False,
                file_types=("图片文件 (*.jpg;*.jpeg;*.png;*.gif;*.webp;*.bmp)", "所有文件 (*.*)"),
            )
            if not result:
                return {"ok": False, "cancelled": True}
            src = result[0] if isinstance(result, (tuple, list)) else result
            if not os.path.isfile(src):
                return {"ok": False, "error": "文件不存在"}
            ext = os.path.splitext(src)[1].lower()
            mime = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
                    ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp"}.get(ext)
            if not mime:
                return {"ok": False, "error": "不支持的图片格式"}
            import base64
            with open(src, "rb") as f:
                raw = f.read()
            if len(raw) > 20 * 1024 * 1024:
                return {"ok": False, "error": "图片太大(上限 20MB)"}
            data_url = "data:%s;base64,%s" % (mime, base64.b64encode(raw).decode("ascii"))
            return {"ok": True, "dataUrl": data_url, "path": src}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ---- 自定义封面: 保存 base64 图片到独立目录, 返回文件名 ----
    def save_cover_image(self, data_url, key):
        """key 是歌曲相对路径 / 歌库 id; 用它的 hash 做文件名, 稳定去重。
        统一裁成 640px 正方形 JPEG, 省空间又让封面统一。"""
        try:
            import base64, hashlib, re, io
            if not isinstance(data_url, str) or "," not in data_url:
                return {"ok": False, "error": "图片数据不对"}
            raw = base64.b64decode(data_url.split(",", 1)[1])
            if not raw or len(raw) > 20 * 1024 * 1024:
                return {"ok": False, "error": "图片数据过大或为空"}
            from PIL import Image
            im = Image.open(io.BytesIO(raw))
            im.load()
            # 居中裁成正方形
            w, h = im.size
            side = min(w, h)
            im = im.crop(((w - side) // 2, (h - side) // 2,
                          (w + side) // 2, (h + side) // 2)).convert("RGB")
            im.thumbnail((640, 640), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=88, optimize=True)
            digest = hashlib.md5(str(key).encode("utf-8")).hexdigest()
            name = "u_" + digest + ".jpg"
            os.makedirs(USER_COVER_DIR, exist_ok=True)
            with open(os.path.join(USER_COVER_DIR, name), "wb") as f:
                f.write(buf.getvalue())
            return {"ok": True, "file": name}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ---- 自定义封面: 恢复默认时删掉图片文件 ----
    def delete_cover_image(self, name):
        try:
            import re
            if not isinstance(name, str) or not re.fullmatch(r"u_[0-9a-f]{32}\.jpg", name):
                return {"ok": False, "error": "文件名不对"}
            full = os.path.join(USER_COVER_DIR, name)
            if os.path.isfile(full):
                os.remove(full)
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ---- 选择音乐目录 ----
    def choose_music_root(self):
        try:
            win = self._window()
            if win is None:
                return {"ok": False, "error": "窗口未就绪"}
            result = win.create_file_dialog(webview.FileDialog.FOLDER, directory=STATE.root())
            if not result:
                return {"ok": False, "cancelled": True}
            path = result[0] if isinstance(result, (tuple, list)) else result
            self.cfg["musicRoot"] = os.path.abspath(path)
            save_config(self.cfg)
            return {"ok": True, "path": self.cfg["musicRoot"]}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ---- 打开音乐文件夹 ----
    def open_music_root(self):
        try:
            root = STATE.root()
            if os.path.isdir(root):
                os.startfile(root)
                return {"ok": True}
            return {"ok": False, "error": "目录不存在"}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ---- 应用信息 ----
    def get_info(self):
        return {
            "version": APP_VERSION,
            "musicRoot": STATE.root(),
            "appDir": APP_DIR,
            "desktop": True,
        }

    # ---- 轻量偏好(倍速等), 跟随 config.json 持久化 ----
    # WebView2 每次启动都是全新会话, localStorage 留不住, 所以桌面版走这里。
    def get_prefs(self):
        prefs = self.cfg.get("prefs")
        if not isinstance(prefs, dict):
            prefs = {}
        return {"ok": True, "prefs": prefs}

    def set_pref(self, key, value):
        try:
            prefs = self.cfg.get("prefs")
            if not isinstance(prefs, dict):
                prefs = {}
            prefs[str(key)] = value
            self.cfg["prefs"] = prefs
            save_config(self.cfg)
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ---- 系统标题栏跟随页面配色(只有桌面版有系统标题栏) ----
    def set_titlebar_color(self, bg="", fg=""):
        return apply_titlebar(bg, fg)

    # ---- 我的歌库 + 听歌时长 (userdata.json) ----
    def get_userdata(self):
        try:
            if os.path.exists(USERDATA_PATH):
                with open(USERDATA_PATH, encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    return {"ok": True, "data": data}
        except Exception as e:
            return {"ok": False, "error": str(e), "data": {}}
        return {"ok": True, "data": {}}

    def save_userdata(self, data):
        try:
            if not isinstance(data, dict):
                return {"ok": False, "error": "数据格式不对"}
            os.makedirs(DATA_DIR, exist_ok=True)
            # 先写临时文件再原子替换, 避免写一半断电把歌库弄丢
            tmp = USERDATA_PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, USERDATA_PATH)
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ---- 重新扫描音乐库 ----
    def rescan(self):
        try:
            cfg = load_config()
            root = cfg.get("musicRoot") or DEFAULT_MUSIC_ROOT
            STATE.set_root(root)

            def on_progress(done, total, msg):
                try:
                    win = self._window()
                    if win is None:
                        return
                    pct = int(done * 100 / total) if total else 0
                    win.evaluate_js(
                        "window.__scanProgress && window.__scanProgress(%d, %s)"
                        % (pct, json.dumps(msg, ensure_ascii=False))
                    )
                except Exception:
                    pass

            # 和监视线程共用一把锁: 手动点"重新扫描"时不能让它同时再建一遍
            lock = WATCHER.lock if WATCHER else None
            if lock:
                lock.acquire()
            try:
                # 扫描前把旧数据清掉, 保证走完整重建流程
                for p in (LIBRARY_PATH, os.path.join(DATA_DIR, "songs.data.js")):
                    if os.path.exists(p):
                        os.remove(p)
                # force=True: 跳过"复用旧数据/迁移网页版数据", 真正重新扫描
                ensure_library(cfg, on_progress=on_progress, force=True)
            finally:
                if lock:
                    lock.release()
            # 刚建完, 让监视器把当前状态当成新起点, 别又触发一次
            if WATCHER:
                WATCHER.baseline()
            return {"ok": True}
        except Exception as e:
            import traceback
            traceback.print_exc()
            return {"ok": False, "error": str(e)}


# ---------------------------------------------------------------- 入口
def main():
    global webview
    import webview as _webview
    webview = _webview

    os.makedirs(DATA_DIR, exist_ok=True)
    cfg = load_config()
    # 首次运行: 音乐目录不存在则回退到默认
    if not os.path.isdir(cfg.get("musicRoot", "")):
        cfg["musicRoot"] = DEFAULT_MUSIC_ROOT
    STATE.set_root(cfg["musicRoot"])
    save_config(cfg)

    # 确保库数据可用(在后台线程做, 避免卡住启动)
    err = []
    t = threading.Thread(target=lambda: err.append(_safe_ensure(cfg)), daemon=True)
    t.start()
    t.join(timeout=180)

    if not os.path.exists(LIBRARY_PATH):
        _write_placeholder_library()

    # 调试模式: 开启 WebView2 DevTools 端口, 便于自动化测试
    if os.environ.get("SHIYIN_DEBUG"):
        try:
            webview.settings["REMOTE_DEBUGGING_PORT"] = int(
                os.environ.get("SHIYIN_DEBUG_PORT", "9333")
            )
        except Exception:
            pass

    port = free_port()
    if port is None:
        print("找不到可用端口")
        return
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    url = "http://127.0.0.1:%d/index.html" % port
    holder = {}

    api = DesktopApi(holder)
    win = webview.create_window(
        APP_TITLE,
        url=url,
        js_api=api,
        width=1360,
        height=880,
        min_size=(900, 620),
        background_color="#0e0f14",
    )
    holder["win"] = win

    # 后台盯着音乐目录: 用户往 D:\歌曲 里丢新歌, 这里几秒内发现并重建曲库,
    # 前端轮询 /api/version 看到变化会自己刷新, 不用手动点"重新扫描"。
    global WATCHER
    if library_watch is not None:
        def _on_ready():
            try:
                w = holder.get("win")
                if w is not None:
                    w.evaluate_js("window.__libraryUpdated && window.__libraryUpdated()")
            except Exception:
                pass

        WATCHER = library_watch.LibraryWatcher(
            root_getter=lambda: STATE.root(),
            rebuild=rebuild_from_watch,
            on_ready=_on_ready,
            interval=5.0,
            quiet=2.0,
            log=_watch_log,
        )
        WATCHER.start()

    webview.start()
    httpd.shutdown()


def _safe_ensure(cfg):
    try:
        ensure_library(cfg)
    except Exception as e:
        print("构建库失败:", e, file=sys.stderr)


def _write_placeholder_library():
    """音乐目录为空时的兜底数据, 保证界面能起来。"""
    data = {
        "generated": "", "root": STATE.root(),
        "mediaBase": "/media/", "coverBase": "/covers/",
        "stats": {"count": 0, "rawCount": 0, "artists": 0, "albums": 0, "bytes": 0, "duration": 0},
        "songs": [], "playlists": [], "artistCover": {},
    }
    with open(LIBRARY_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)


if __name__ == "__main__":
    main()
