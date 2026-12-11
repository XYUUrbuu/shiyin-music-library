# -*- coding: utf-8 -*-
"""
给「热门歌手」区抓真实歌手头像。

数据源: 网易云音乐公开艺人搜索接口(只读), 取艺人方形头像, 统一裁成 256px JPEG。
只有名字精确命中(含官方别名)才采用; 搜不到 / 名字对不上 / 是平台默认灰头像的,
一律留空, 前端会继续用原来的歌曲封面 —— 绝不拿不相干的照片乱配。

用法:
    python fetch_artist_photos.py            # 全量(曲库里所有歌手)
    python fetch_artist_photos.py --limit 30  # 只处理前 30 位

产物(只写应用自己的目录, 不碰 D:\\歌曲 里的任何音乐文件):
    data/artist-photos/<md5>.jpg     网页版 / file:// 用
    web/data/artist-photos/*.jpg     桌面版内嵌副本(build_exe.py 会打进 EXE)
    artist_photos.js                 歌手名 -> 文件名映射
    web/artist_photos.js             同上, 内嵌副本
"""
import os
import re
import sys
import json
import time
import hashlib
import shutil
import threading
import unicodedata
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed

_TLS = threading.local()
_CASCADES = ("haarcascade_frontalface_default.xml",
             "haarcascade_frontalface_alt2.xml",
             "haarcascade_profileface.xml")

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "data", "artist-photos")
WEB_OUT_DIR = os.path.join(HERE, "web", "data", "artist-photos")
MAP_JS = os.path.join(HERE, "artist_photos.js")
WEB_MAP_JS = os.path.join(HERE, "web", "artist_photos.js")

SEARCH_API = "https://music.163.com/api/search/get?s={q}&type=100&limit=8"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Referer": "https://music.163.com/",
    "Accept": "application/json, image/avif, image/webp, image/apng, */*",
}

# 曲库里的写法和平台艺人名不一致时, 补几个查询词
ALIASES = {
    "G.E.M. 邓紫棋": ["邓紫棋"],
    "F.I.R.飞儿乐团": ["F.I.R.", "飞儿乐团"],
    "LBI利比": ["LBI利比", "利比"],
    "1个球": ["1个球"],
    "阿YueYue": ["阿YueYue"],
    "bôa": ["boa"],
}
# 这些不是真实歌手, 不该配照片
BLACKLIST = {"未知歌手", "未知", "unknown", "群星", "various artists", "纯音乐", "无"}


def norm(s):
    """归一后比较: 全角转半角、忽略大小写和标点空格。"""
    s = unicodedata.normalize("NFKC", str(s or "")).lower()
    return re.sub(r"[\s·・.\-_'\"()（）\[\]【】,，、&+!！:：]+", "", s)


def get(url, timeout=12, retries=2, raw=False):
    for i in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = r.read()
            return data if raw else json.loads(data.decode("utf-8", "replace"))
        except Exception:
            if i >= retries:
                return None
            time.sleep(0.35 * (i + 1))
    return None


def load_artist_names():
    """两个曲库快照取并集, 按歌曲数降序(热门在前)。"""
    counts = {}
    for rel in ("songs.json", os.path.join("dist", "data", "songs.json")):
        p = os.path.join(HERE, rel)
        if not os.path.isfile(p):
            continue
        try:
            with open(p, encoding="utf-8") as f:
                for s in json.load(f).get("songs", []):
                    n = (s.get("a") or "").strip()
                    if n:
                        counts[n] = max(counts.get(n, 0), 1)
        except Exception:
            pass
    # 用主快照算真实首数做排序
    main = {}
    p = os.path.join(HERE, "songs.json")
    if os.path.isfile(p):
        try:
            with open(p, encoding="utf-8") as f:
                for s in json.load(f).get("songs", []):
                    n = (s.get("a") or "").strip()
                    if n:
                        main[n] = main.get(n, 0) + 1
        except Exception:
            pass
    for n, c in main.items():
        counts[n] = c
    return sorted(counts, key=lambda n: (-counts.get(n, 0), n))


def queries_for(name):
    qs = [name] + list(ALIASES.get(name, []))
    return list(dict.fromkeys(qs))


def find_artist(name):
    """返回 (候选图片URL列表, 平台艺人名)。只认艺人名精确命中, 别名/相似名一律不用。"""
    qset = {norm(q) for q in queries_for(name) if norm(q)}
    if not qset or norm(name) in {norm(x) for x in BLACKLIST}:
        return [], None
    for q in queries_for(name):
        data = get(SEARCH_API.format(q=urllib.parse.quote(q)))
        if not data:
            continue
        artists = (data.get("result") or {}).get("artists") or []
        for a in artists:
            if norm(a.get("name", "")) not in qset:
                continue
            urls = [u for u in (a.get("picUrl"), a.get("img1v1Url"))
                    if isinstance(u, str) and u.startswith("https://")]
            if urls:
                return list(dict.fromkeys(urls)), a.get("name", "")
    return [], None


def detect_face(im):
    """返回最大人脸框; 没装 cv2 / 没检出就返回 None(不影响主流程)。"""
    try:
        import cv2
        import numpy as np
        cs = getattr(_TLS, "cs", None)
        if cs is None:
            cs = [cv2.CascadeClassifier(cv2.data.haarcascades + n) for n in _CASCADES]
            _TLS.cs = cs
        gray = cv2.cvtColor(np.array(im), cv2.COLOR_RGB2GRAY)
        m = max(28, int(min(im.size) / 14))
        best = None
        for c in cs:
            for (x, y, w, h) in c.detectMultiScale(gray, 1.08, 4, minSize=(m, m)):
                if best is None or w * h > best[2] * best[3]:
                    best = (int(x), int(y), int(w), int(h))
        return best
    except Exception:
        return None


def crop_photo(im):
    """有脸就裁到头肩特写, 没有脸(虚拟歌手 / 动漫头像)就居中方形裁剪。"""
    from PIL import Image
    w, h = im.size
    face = detect_face(im)
    if face:
        x, y, fw, fh = face
        cx, cy = x + fw / 2, y + fh / 2
        side = min(float(min(w, h)), max(float(min(w, h)) * 0.38, max(fw, fh) * 2.15))
    else:
        cx, cy, side = w / 2, h / 2, float(min(w, h))
    left = min(max(0.0, cx - side / 2), w - side)
    top = min(max(0.0, cy - side / 2), h - side)
    box = (int(left), int(top), int(left + side), int(top + side))
    return im.crop(box).resize((256, 256), Image.LANCZOS), bool(face)


def process(name):
    urls, matched = find_artist(name)
    if not urls:
        return name, None
    from PIL import Image, ImageOps
    import io
    best = None
    for url in urls[:2]:
        full = url + ("&" if "?" in url else "?") + "param=600y600"
        data = get(full, timeout=20, raw=True)
        if not data or len(data) < 3000:
            continue
        try:
            im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
            if min(im.size) < 100:
                continue
            cropped, has_face = crop_photo(im)
            cand = (has_face, cropped, url, hashlib.md5(data).hexdigest())
            if best is None:
                best = cand
            if has_face:
                best = cand
                break
        except Exception:
            continue
    if not best:
        return name, None
    try:
        fn = hashlib.md5(name.encode("utf-8")).hexdigest()[:12] + ".jpg"
        best[1].save(os.path.join(OUT_DIR, fn), "JPEG", quality=86, optimize=True)
        return name, {"file": fn, "url": best[2], "matched": matched,
                      "md5": best[3], "face": best[0]}
    except Exception:
        return name, None


def main():
    limit = 0
    if "--limit" in sys.argv:
        try:
            limit = int(sys.argv[sys.argv.index("--limit") + 1])
        except Exception:
            limit = 0
    os.makedirs(OUT_DIR, exist_ok=True)
    names = load_artist_names()
    if limit > 0:
        names = names[:limit]
    all_names = list(names)

    # 默认增量: 已经有照片的歌手不重复抓, 重跑只补新增 / 上次没命中的。
    # 想全部重抓就加 --force。
    existing = {}
    if "--force" not in sys.argv and os.path.isfile(MAP_JS):
        try:
            txt = open(MAP_JS, encoding="utf-8").read()
            old = json.loads(txt[txt.index("{"):txt.rindex("}") + 1])
            existing = {k: v for k, v in old.items()
                        if isinstance(v, str) and
                        os.path.isfile(os.path.join(OUT_DIR, v))}
        except Exception:
            existing = {}
    todo = [n for n in names if n not in existing]
    print("曲库歌手 %d 位, 已有照片 %d 位, 本次处理 %d 位" %
          (len(names), len(existing), len(todo)), flush=True)
    names = todo

    results = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(process, n): n for n in names}
        done = 0
        for fut in as_completed(futs):
            n, r = fut.result()
            done += 1
            if r:
                results[n] = r
            if done % 25 == 0:
                print("  进度 %d/%d, 命中 %d" % (done, len(names), len(results)), flush=True)

    # 平台默认灰头像: 很多不同歌手会共用同一张图, 按 URL / 内容去重剔除
    for key in ("url", "md5"):
        c = Counter(r[key] for r in results.values())
        dup = {k for k, v in c.items() if v >= 3}
        if dup:
            for n in [n for n, r in results.items() if r[key] in dup]:
                try:
                    os.remove(os.path.join(OUT_DIR, results[n]["file"]))
                except OSError:
                    pass
                results.pop(n, None)
            print("  剔除共用默认头像: %d 张" % len(dup), flush=True)

    mapping = dict(existing)
    mapping.update({n: r["file"] for n, r in sorted(results.items())})
    js = ("/* 歌手照片映射 —— 由 fetch_artist_photos.py 生成, 请勿手改。\n"
          "   只收录名字精确命中的真实歌手头像; 未收录的歌手沿用歌曲封面。 */\n"
          "window.ARTIST_PHOTOS = " +
          json.dumps(mapping, ensure_ascii=False, indent=2) + ";\n")
    with open(MAP_JS, "w", encoding="utf-8") as f:
        f.write(js)

    # 桌面版读 _MEIPASS/web, 网页版/file:// 读项目根目录, 两边都要有一份
    os.makedirs(WEB_OUT_DIR, exist_ok=True)
    for fn in os.listdir(OUT_DIR):
        if fn.lower().endswith(".jpg"):
            shutil.copy2(os.path.join(OUT_DIR, fn), os.path.join(WEB_OUT_DIR, fn))
    shutil.copy2(MAP_JS, WEB_MAP_JS)

    hot = all_names[:22]
    hit_hot = [n for n in hot if n in mapping]
    print("\n完成: 已有照片 %d / %d 位(本次新增 %d); 热门前 22 命中 %d/22" %
          (len(mapping), len(all_names), len(results), len(hit_hot)), flush=True)
    noface = [n for n, r in results.items() if not r.get("face")]
    print("人脸裁切: 命中人脸 %d, 居中裁剪 %d" %
          (len(results) - len(noface), len(noface)), flush=True)
    miss_hot = [n for n in hot if n not in mapping]
    if miss_hot:
        print("热门中沿用原封面: " + "、".join(miss_hot), flush=True)
    print("照片目录: " + OUT_DIR, flush=True)
    print("映射文件: " + MAP_JS, flush=True)


if __name__ == "__main__":
    main()
