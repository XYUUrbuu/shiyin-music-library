# -*- coding: utf-8 -*-
"""
音乐目录变更监视。

不依赖 watchdog(打包进 EXE 多一层依赖, 跨平台行为也不一致), 只定时把目录
stat 一遍算指纹 —— 385 首歌 stat 一次十几毫秒, 五秒一轮对 CPU 几乎无感。

流程: 指纹变了 -> 等文件拷完(防抖) -> 调上层重建曲库 -> 通知前端刷新。
原始音频文件只读, 这里不会碰它们。
"""
import os, hashlib, threading, time

AUDIO_EXT = {".mp3", ".flac", ".ogg", ".aac", ".m4a", ".wav", ".wma", ".ape"}

# 这些目录里不会有歌, 但可能有几千个文件, 遍历它们纯属浪费
SKIP_DIRS = {"音乐库网页", "covers", "$RECYCLE.BIN", "System Volume Information",
             "node_modules", "__pycache__"}


def scan_fingerprint(root):
    """返回 (指纹, 音频文件数)。

    指纹只看 相对路径 + 大小 + 修改时间, 不打开文件 —— 快, 且足以发现
    新增/删除/替换(重命名也算一次删除加一次新增)。
    """
    items = []
    root = os.path.abspath(root)
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames
                       if d not in SKIP_DIRS and not d.startswith(".")]
        for fn in filenames:
            if os.path.splitext(fn)[1].lower() not in AUDIO_EXT:
                continue
            p = os.path.join(dirpath, fn)
            try:
                st = os.stat(p)
            except OSError:
                continue
            rel = os.path.relpath(p, root).replace("\\", "/")
            items.append("%s|%d|%d" % (rel, st.st_size, int(st.st_mtime)))
    items.sort()
    digest = hashlib.md5("\n".join(items).encode("utf-8", "replace")).hexdigest()
    return digest, len(items)


class LibraryWatcher(threading.Thread):
    """后台线程: 盯着音乐目录, 有变化就重建曲库。

    root_getter  返回当前音乐目录(用户可能在设置里换过)
    rebuild      无参回调, 真正重建曲库(上层负责 ensure_library / build)
    on_ready     重建完成后的回调(桌面版用它推前端刷新)
    interval     多少秒查一次
    quiet        发现变化后等多久, 确认文件不再变动(拷大文件要时间)
    """

    def __init__(self, root_getter, rebuild, on_ready=None,
                 interval=5.0, quiet=2.0, log=None):
        super().__init__(daemon=True)
        self.root_getter = root_getter
        self.rebuild = rebuild
        self.on_ready = on_ready
        self.interval = interval
        self.quiet = quiet
        self.log = log or (lambda m: None)
        self.lock = threading.Lock()      # 与手动"重新扫描"互斥
        self.building = False
        self._stop = threading.Event()
        self._fp = None

    # ---- 生命周期 ----
    def stop(self):
        self._stop.set()

    def baseline(self):
        """把当前状态记为起点, 启动时不触发一次无谓的重建。"""
        try:
            self._fp = scan_fingerprint(self.root_getter())[0]
        except Exception:
            self._fp = None

    def run(self):
        self.baseline()
        while not self._stop.wait(self.interval):
            try:
                self.poll_once()
            except Exception as e:
                self.log("监视线程出错: %s" % e)

    # ---- 单轮检查 ----
    def poll_once(self):
        """检查一次。返回 True 表示本轮做了重建。"""
        try:
            root = self.root_getter()
        except Exception:
            return False
        fp, count = scan_fingerprint(root)
        if self._fp is None:
            self._fp = fp
            return False
        if fp == self._fp:
            return False

        # 防抖: 正在往目录里拷歌时, 大小会一路变。等到连续一次没变化再动手,
        # 否则会对着半个文件分析, 特徵和对不上。
        prev = fp
        while not self._stop.wait(self.quiet):
            fp2, count = scan_fingerprint(root)
            if fp2 == prev:
                break
            prev = fp2

        self.log("检测到曲库变化(%d 个音频文件), 开始重建" % count)
        with self.lock:
            self.building = True
            try:
                self.rebuild()
            except Exception as e:
                self.log("重建失败: %s" % e)
            finally:
                self.building = False
        self._fp = prev
        if self.on_ready:
            try:
                self.on_ready()
            except Exception:
                pass
        return True
