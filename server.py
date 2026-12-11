# -*- coding: utf-8 -*-
"""
拾音 · 私人音乐库 — 本地服务器

为什么需要它?
  1) 有几个文件的扩展名和真实格式不一致(3 个 .mp3 其实是 Ogg,1 个 .aac 其实是 MP3),
     浏览器按扩展名判定类型会播放失败。服务器按文件头魔数返回正确的 Content-Type。
  2) 音频拖动进度条需要支持 HTTP Range 请求, Python 自带的 http.server 不支持。

用法:  python server.py [端口]
只读访问 D:\\歌曲, 不会修改或删除任何文件。
"""
import os, sys, json, socket, mimetypes, webbrowser, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse, quote, parse_qs

ROOT = r"D:\歌曲"
WEB = os.path.join(ROOT, "音乐库网页")
COVERS = os.path.join(WEB, "covers")
# 用户上传的自定义封面: 与自动提取的 covers/ 分开, 重扫曲库不会清理这里
USER_COVER_DIR = os.path.join(WEB, "data", "user-covers")
LIBRARY_PATH = os.path.join(WEB, "songs.json")
DEFAULT_PORT = 8899

try:
    import library_watch
except Exception:
    library_watch = None

try:
    import lyrics_source
except Exception:
    lyrics_source = None

try:
    import wallpaper_source   # 主界面「透见桌面」皮肤(只读当前桌面壁纸)
except Exception:
    wallpaper_source = None

WATCHER = None


def library_version():
    """前端轮询用的小对象: 曲库文件改过没有。"""
    try:
        st = os.stat(LIBRARY_PATH)
        count = 0
        try:
            with open(LIBRARY_PATH, encoding="utf-8") as f:
                count = len(json.load(f).get("songs", []))
        except Exception:
            pass
        return {"ts": int(st.st_mtime * 1000), "count": count,
                "building": bool(WATCHER and WATCHER.building)}
    except Exception:
        return {"ts": 0, "count": 0, "building": False}


def rebuild_library():
    """曲库有变化时重建(热缓存, 只对新歌做音频分析)。"""
    import build_library
    build_library.build(root=ROOT, web=WEB, covers=COVERS)

# 文件头 -> MIME(优先于扩展名)
MAGIC = [
    (b"ID3", "audio/mpeg"),
    (b"\xff\xfb", "audio/mpeg"), (b"\xff\xf3", "audio/mpeg"), (b"\xff\xf2", "audio/mpeg"),
    (b"\xff\xfa", "audio/mpeg"), (b"\xff\xf1", "audio/mpeg"),
    (b"fLaC", "audio/flac"),
    (b"OggS", "audio/ogg"),
    (b"ID3\x03", "audio/mpeg"),
]

def sniff_mime(path):
    try:
        with open(path, "rb") as f:
            head = f.read(16)
    except Exception:
        return "application/octet-stream"
    ext = os.path.splitext(path)[1].lower()
    if head.startswith(b"RIFF") and len(head) >= 12:
        if head[8:12] == b"WEBP": return "image/webp"
        if head[8:12] == b"WAVE": return "audio/wav"
    if len(head) >= 8 and head[4:8] == b"ftyp":
        return "video/mp4" if ext in (".mp4", ".m4v") else "audio/mp4"
    if head.startswith(b"wOF2"): return "font/woff2"
    for sig, mime in MAGIC:
        if head.startswith(sig):
            return mime
    if ext == ".webp": return "image/webp"
    if ext in (".jpg", ".jpeg"): return "image/jpeg"
    if ext == ".png": return "image/png"
    if ext == ".woff2": return "font/woff2"
    if ext == ".woff": return "font/woff"
    if ext == ".mp4": return "video/mp4"
    if ext == ".webm": return "video/webm"
    if ext in (".html", ".htm"): return "text/html; charset=utf-8"
    if ext == ".css": return "text/css; charset=utf-8"
    if ext == ".js": return "application/javascript; charset=utf-8"
    if ext == ".json": return "application/json; charset=utf-8"
    if ext == ".svg": return "image/svg+xml"
    return mimetypes.guess_type(path)[0] or "application/octet-stream"


class Handler(BaseHTTPRequestHandler):
    server_version = "ShiyinMusic/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def handle_one_request(self):
        # 浏览器关闭标签页/音频流中途断开是常态, 不必刷一屏堆栈
        try:
            super().handle_one_request()
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError, TimeoutError):
            self.close_connection = True

    # ---------- 工具 ----------
    def resolve(self, path):
        """把 URL 路径映射到磁盘路径, 阻止越权访问"""
        p = urlparse(path).path
        # HTTP 请求行按 latin-1 解码, 中文路径需要还原成 utf-8
        try:
            p = p.encode("latin-1").decode("utf-8")
        except (UnicodeDecodeError, UnicodeEncodeError):
            pass
        p = unquote(p)
        p = p.replace("\\", "/")
        rel = p.lstrip("/")
        if rel == "":
            rel = "音乐库网页/index.html"
        full = os.path.normpath(os.path.join(ROOT, rel))
        if not full.startswith(os.path.normpath(ROOT)):
            return None
        if os.path.isdir(full):
            idx = os.path.join(full, "index.html")
            if os.path.exists(idx):
                return idx
            return None
        return full if os.path.exists(full) else None

    # ---------- 路由 ----------
    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", ""):
            self.send_response(302)
            self.send_header("Location", "/" + quote("音乐库网页/index.html"))
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/api/version":
            self.send_json(library_version())
            return
        if path == "/api/library":
            self.send_json_file(LIBRARY_PATH)
            return
        if path == "/api/lyrics":
            rel = parse_qs(urlparse(self.path).query).get("f", [""])[0]
            data = (lyrics_source.find(ROOT, os.path.join(WEB, "data"), rel)
                    if lyrics_source else {"ok": False, "text": "", "source": "none"})
            self.send_json(data)
            return
        # 主界面「透见桌面」皮肤: 当前 Windows 桌面壁纸(只读)
        if path == "/api/wallpaper/version":
            self.send_json(wallpaper_source.info() if wallpaper_source else
                           {"ok": False, "id": "none", "color": "#dfe3ee"})
            return
        if path == "/api/wallpaper":
            got = wallpaper_source.read_bytes() if wallpaper_source else None
            if not got:
                self.send_error(404, "No wallpaper")
                return
            data, mime = got
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-Wallpaper-Id", wallpaper_source.info().get("id", ""))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
            return
        full = self.resolve(self.path)
        if not full:
            self.send_error(404, "Not Found")
            return
        self.send_file(full)

    def do_HEAD(self):
        full = self.resolve(self.path)
        if not full:
            self.send_error(404, "Not Found")
            return
        self.send_file(full, head_only=True)

    # ---------- 自定义封面(用户上传) ----------
    def do_POST(self):
        path = urlparse(self.path).path
        if path not in ("/api/cover/save", "/api/cover/delete"):
            self.send_error(404, "Not Found")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}
        except Exception:
            self.send_json({"ok": False, "error": "请求格式不对"})
            return
        if path == "/api/cover/delete":
            name = body.get("file", "")
            import re
            if not isinstance(name, str) or not re.fullmatch(r"u_[0-9a-f]{32}\.jpg", name):
                self.send_json({"ok": False, "error": "文件名不对"})
                return
            full = os.path.join(USER_COVER_DIR, name)
            try:
                if os.path.isfile(full):
                    os.remove(full)
            except Exception:
                pass
            self.send_json({"ok": True})
            return
        # /api/cover/save: dataURL -> 居中裁正方形 JPEG -> 独立目录
        try:
            import base64, hashlib, io, re
            from PIL import Image
            data_url = body.get("dataUrl", "")
            key = body.get("key", "")
            if not isinstance(data_url, str) or "," not in data_url:
                self.send_json({"ok": False, "error": "图片数据不对"})
                return
            raw = base64.b64decode(data_url.split(",", 1)[1])
            if not raw or len(raw) > 20 * 1024 * 1024:
                self.send_json({"ok": False, "error": "图片为空或超过 20MB"})
                return
            im = Image.open(io.BytesIO(raw))
            im.load()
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
            self.send_json({"ok": True, "file": name})
        except Exception as e:
            self.send_json({"ok": False, "error": str(e)})

    # ---------- JSON 响应 ----------
    def send_json(self, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def send_json_file(self, path):
        try:
            with open(path, "rb") as f:
                data = f.read()
        except Exception:
            self.send_error(404, "Not Found")
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    # ---------- 文件响应(支持 Range) ----------
    def send_file(self, full, head_only=False):
        size = os.path.getsize(full)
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


def free_port(start):
    for p in range(start, start + 40):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    return None


def main():
    global WATCHER
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    port = free_port(port)
    if port is None:
        print("找不到可用端口")
        return
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)

    # 后台盯着音乐目录: 往 D:\歌曲 里加歌, 页面几秒后自己就多出来了
    if library_watch is not None:
        WATCHER = library_watch.LibraryWatcher(
            root_getter=lambda: ROOT,
            rebuild=rebuild_library,
            interval=5.0,
            quiet=2.0,
            log=lambda m: print("[watch] " + m, flush=True),
        )
        WATCHER.start()

    url = "http://127.0.0.1:%d/音乐库网页/index.html" % port
    print("=" * 58)
    print("  拾音 · 私人音乐库 已启动")
    print("  " + url)
    print("  新增歌曲会自动出现在列表里(约 10 秒), 按 Ctrl+C 停止")
    print("=" * 58)
    threading.Thread(target=lambda: (time.sleep(1.0), webbrowser.open(url)), daemon=True).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")


if __name__ == "__main__":
    main()
