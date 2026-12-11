# -*- coding: utf-8 -*-
"""
把桌面应用打包成单个 EXE。

    python build_exe.py

产物: dist/拾音音乐库.exe  (双击即可运行, 不需要装 Python)
"""
import os
import sys
import shutil
import subprocess
import time

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, "dist")
BUILD = os.path.join(HERE, "_build")
APP_NAME = "拾音音乐库"

# PyInstaller 会把 web/ 整个塞进 _MEIPASS/web
WEB_DIR = os.path.join(HERE, "web")


def clean():
    """清理上一次的构建产物。

    注意: dist/ 下还有运行时数据(data\covers 等),整体删会把用户的
    曲库数据一起清掉, 所以这里只精确删除 exe / spec / 构建中间目录。
    """
    if os.path.isdir(BUILD):
        shutil.rmtree(BUILD, ignore_errors=True)
    exe = os.path.join(DIST, APP_NAME + ".exe")
    if os.path.exists(exe):
        os.remove(exe)
    spec = os.path.join(HERE, f"{APP_NAME}.spec")
    if os.path.exists(spec):
        os.remove(spec)


def build():
    if not os.path.isdir(WEB_DIR):
        print("缺少 web/ 资源目录")
        return 1

    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",                 # 单文件 EXE
        "--windowed",                # 不弹黑窗口
        "--name", APP_NAME,
        "--icon", os.path.join(HERE, "app.ico"),
        "--distpath", DIST,
        "--workpath", BUILD,
        "--specpath", HERE,
        # 隐藏导入: pywebview 的 Windows 后端靠这些
        "--hidden-import", "webview.platforms.edgechromium",
        "--hidden-import", "clr",
        "--hidden-import", "clr_loader",
        # 重新扫描音乐库需要音频特征提取
        "--hidden-import", "numpy",
        "--hidden-import", "miniaudio",
        "--hidden-import", "mutagen",
        # 封面压缩 (Pillow)
        "--hidden-import", "PIL",
        "--hidden-import", "PIL.Image",
        # 排除用不到的重型依赖, 大幅减小体积
        "--exclude-module", "tkinter",
        "--exclude-module", "matplotlib",
        "--exclude-module", "pytest",
        "--exclude-module", "scipy",
        "--exclude-module", "pandas",
        "--exclude-module", "IPython",
        "--exclude-module", "notebook",
        # web 资源
        "--add-data", f"{WEB_DIR}{os.pathsep}web",
        # 重新扫描用的库构建模块
        "--add-data", f"{os.path.join(HERE, 'build_library.py')}{os.pathsep}.",
        # 目录监视线程: 往音乐目录加歌后自动更新曲库
        "--add-data", f"{os.path.join(HERE, 'library_watch.py')}{os.pathsep}.",
        # 正在播放界面: 读同名 LRC / 内嵌歌词标签
        "--add-data", f"{os.path.join(HERE, 'lyrics_source.py')}{os.pathsep}.",
        # 主界面「透见桌面」皮肤: 只读当前 Windows 桌面壁纸
        "--add-data", f"{os.path.join(HERE, 'wallpaper_source.py')}{os.pathsep}.",
        # 主程序
        os.path.join(HERE, "desktop_app.py"),
    ]
    print("执行:", " ".join(cmd[:8]), "...")
    t = time.time()
    r = subprocess.run(cmd, cwd=HERE)
    if r.returncode != 0:
        print("打包失败, 返回码", r.returncode)
        return r.returncode
    print(f"打包完成, 用时 {time.time()-t:.0f} 秒")

    exe = os.path.join(DIST, APP_NAME + ".exe")
    if os.path.exists(exe):
        print("产物:", exe)
        print("体积: %.1f MB" % (os.path.getsize(exe) / 1048576))
    return 0


if __name__ == "__main__":
    clean()
    sys.exit(build())
