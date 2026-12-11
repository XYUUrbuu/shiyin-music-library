# -*- coding: utf-8 -*-
"""
构建本地音乐库网页的数据层。
只读取 D:\\歌曲 下的音乐文件, 把标签、封面、音频特征写入 songs.json 与 covers/。
不会删除或修改任何原始音频文件。
"""
import os, re, sys, json, math, time, hashlib, datetime, unicodedata

ROOT = r"D:\歌曲"
WEB = os.path.join(ROOT, "音乐库网页")
COVERS = os.path.join(WEB, "covers")
# 打包成 EXE 后导入本模块时, 不能往只读资源目录里建文件夹
if not getattr(sys, "frozen", False):
    os.makedirs(COVERS, exist_ok=True)

AUDIO_EXT = {".mp3", ".flac", ".ogg", ".aac", ".m4a", ".wav", ".wma", ".ape"}

# ---------------------------------------------------------------- 格式识别
def sniff(path):
    """返回 (真实格式, mime)。以文件头为准, 不信任扩展名。"""
    try:
        with open(path, "rb") as f:
            head = f.read(64)
    except Exception:
        return "unknown", "application/octet-stream"
    if head[:3] == b"ID3":
        try:
            size = 0
            for b in head[6:10]:
                size = (size << 7) | (b & 0x7F)
            with open(path, "rb") as f:
                f.seek(10 + size)
                audio = f.read(8)
        except Exception:
            audio = b""
        if audio[:4] == b"fLaC":
            return "flac", "audio/flac"
        return "mp3", "audio/mpeg"
    if head[:4] == b"fLaC":
        return "flac", "audio/flac"
    if head[:4] == b"OggS":
        return "ogg", "audio/ogg"
    if head[:2] == b"\xff\xfb" or head[:2] == b"\xff\xf3" or head[:2] == b"\xff\xf2":
        return "mp3", "audio/mpeg"
    if head[:4] in (b"\x00\x00\x00\x18", b"\x00\x00\x00\x20"):
        return "m4a", "audio/mp4"
    if head[:4] == b"RIFF":
        return "wav", "audio/wav"
    if head[:4] == b"FORM":
        return "ape", "audio/x-ape"
    # 文本型(歌词文件被误命名为音频)
    try:
        head.decode("utf-8")
        if head[:1] in (b"[", b"["):
            return "lrc", "text/plain"
    except Exception:
        pass
    ext = os.path.splitext(path)[1].lower().lstrip(".")
    return (ext or "unknown"), "audio/mpeg"

# ---------------------------------------------------------------- 标签读取
def _first(v):
    if v is None:
        return ""
    if isinstance(v, (list, tuple)):
        return str(v[0]).strip() if len(v) else ""
    return str(v).strip()

def read_tags(path, fmt):
    out = {"title": "", "artist": "", "album": "", "genre": "", "year": "",
           "cover": None, "cover_mime": ""}
    try:
        if fmt == "mp3":
            from mutagen.id3 import ID3, ID3NoHeaderError
            try:
                t = ID3(path)
            except ID3NoHeaderError:
                return out
            g = lambda k: _first(t.get(k))
            out["title"] = g("TIT2")
            out["artist"] = g("TPE1")
            out["album"] = g("TALB")
            out["genre"] = g("TCON")
            yr = g("TDRC") or g("TYER")
            out["year"] = yr[:4] if yr else ""
            for k in t.keys():
                if k.startswith("APIC"):
                    pic = t[k]
                    out["cover"] = pic.data
                    out["cover_mime"] = pic.mime or "image/jpeg"
                    break
        elif fmt == "flac":
            from mutagen.flac import FLAC
            t = FLAC(path)
            g = lambda k: _first(t.get(k))
            out["title"] = g("title")
            out["artist"] = g("artist")
            out["album"] = g("album")
            out["genre"] = g("genre")
            out["year"] = g("date")[:4]
            if t.pictures:
                p = t.pictures[0]
                out["cover"] = p.data
                out["cover_mime"] = p.mime or "image/jpeg"
        elif fmt == "ogg":
            from mutagen.oggvorbis import OggVorbis
            t = OggVorbis(path)
            g = lambda k: _first(t.get(k))
            out["title"] = g("title")
            out["artist"] = g("artist")
            out["album"] = g("album")
            out["genre"] = g("genre")
            out["year"] = g("date")[:4]
            mb = t.get("metadata_block_picture")
            if mb:
                try:
                    from mutagen.flac import Picture
                    pic = Picture(mb[0])
                    out["cover"] = pic.data
                    out["cover_mime"] = pic.mime or "image/jpeg"
                except Exception:
                    pass
    except Exception:
        pass
    return out

# ---------------------------------------------------------------- 文件名解析
def parse_filename(stem):
    """返回 (歌手猜测, 歌名猜测)。'A+-+B' 一律是 歌手+-+歌名。"""
    stem = re.sub(r"\s*[\(\[【]?l\d+\w*[\)\]】]?\s*$", "", stem)
    stem = re.sub(r"\s*\[mqm\]\s*$", "", stem)
    stem = stem.strip()
    if "+-+" in stem:
        a, b = stem.split("+-+", 1)
        return a.strip(" -+"), b.strip(" -+")
    for sep in (" - ", "-", " – ", " — "):
        if sep in stem:
            parts = stem.split(sep)
            if len(parts) >= 2:
                return parts[0].strip(), sep.join(parts[1:]).strip()
    return "", stem

TITLE_MARK = re.compile(r"[《》【】]|（.*?）|\(.*?\)|\[.*?\]|纯音乐|伴奏|DJ|Remix|remix|Live|live|版")

# 无标签文件的人工校正表: 文件名 -> (歌手, 歌名, 专辑)
# 这些文件既没有 ID3 也没有 Vorbis 标签, 文件名顺序又是"歌名-歌手"和"歌手-歌名"混用,
# 靠通用规则容易颠倒, 这里逐个写死最稳妥。
MANUAL_FIX = {
    "A Thousand Miles-Josh Vietti.mp3": ("Josh Vietti", "A Thousand Miles", ""),
    "Bar Bar Bar (DJ版) - 全球时尚.mp3": ("全球时尚", "Bar Bar Bar (DJ版)", ""),
    "China-E-Fine予你.mp3": ("Fine予你", "China", ""),
    "Falling U-T-ara.mp3": ("U-T-ara", "Falling", ""),
    "Sweety-樱花草.mp3": ("Sweety", "樱花草", ""),
    "Unslept-未來電波基地.mp3": ("未來電波基地", "Unslept", ""),
    "melodic minor-明洋.mp3": ("明洋", "melodic minor", ""),
    "世界上的另一个我-DJ大大怪.mp3": ("DJ大大怪", "世界上的另一个我", ""),
    "写在风中的信-Piano&Justin.mp3": ("Piano&Justin", "写在风中的信", ""),
    "加薪舞 - 嗨皮牛耶.mp3": ("嗨皮牛耶", "加薪舞", ""),
    "只对你有感觉.mp3": ("未知歌手", "只对你有感觉", ""),
    "我们-乐柠组合.mp3": ("乐柠组合", "我们", ""),
    "我真的特别爱你为什么你会流泪 - 夏以岛.mp3": ("夏以岛", "我真的特别爱你为什么你会流泪", ""),
    "打上花火-Daoko_米津玄師.mp3": ("Daoko/米津玄師", "打上花火", ""),
    "星茶会（纯钢琴版）-ClannyDango.mp3": ("ClannyDango", "星茶会（纯钢琴版）", ""),
    "杨丞琳_匿名的好友-《海派甜心》电视剧插曲.mp3": ("杨丞琳", "匿名的好友", "《海派甜心》电视剧插曲"),
    "林俊杰 - 只对你说 (莎朗嘿唷).mp3": ("林俊杰", "只对你说 (莎朗嘿唷)", ""),
    "梁博 - 日落大道 (Live).mp3": ("梁博", "日落大道 (Live)", ""),
    "略略略 - 鸳鸯戏 (哎_小情郎你莫愁) (0.9x).mp3": ("鸳鸯戏", "略略略", ""),
    "红色高跟鞋 (Live) - 乐颜.mp3": ("乐颜", "红色高跟鞋 (Live)", ""),
    "自娱自乐 (赛马娘0_97x版) - 辰夜.mp3": ("辰夜", "自娱自乐 (赛马娘0_97x版)", ""),
    "行星（PLANET）-谭联耀.mp3": ("谭联耀", "行星（PLANET）", ""),
    "趁你还年轻 - 程琳.mp3": ("程琳", "趁你还年轻", ""),
    "颜人中 - 有些.mp3": ("颜人中", "有些", ""),
    "颜人中+-+有些.mp3": ("颜人中", "有些", ""),
    "情绪回收站(纯音乐)-Penn..mp3": ("Penn", "情绪回收站(纯音乐)", ""),
    "恋愛サーキュレーション (双声道版)-花澤香菜_釘宮理恵.mp3": ("花澤香菜/釘宮理恵", "恋愛サーキュレーション (双声道版)", ""),
    "背对背拥抱 (DJ版) - 我真的好想你.flac": ("", "背对背拥抱 (DJ版) - 我真的好想你", ""),
}

def norm_artist(a):
    a = a.strip()
    a = a.replace("+", " & ")
    parts = [p.strip() for p in re.split(r"[,，、&/]| feat\. | ft\. | vs\. | x ", a) if p.strip()]
    return " & ".join(parts)

def base_artist(a):
    """取主歌手, 去掉 feat./& 等附加"""
    return norm_artist(a).split(" & ")[0].strip()

# ---------------------------------------------------------------- 音频特征
def audio_features(path, fmt, seconds=75):
    res = {"tempo": 0.0, "energy": 0.0, "brightness": 0.0, "warm": 0.0,
           "beat": 0.0, "loud": -60.0, "ok": False, "dur": 0.0}
    try:
        import numpy as np, miniaudio
        # miniaudio 用 ANSI 路径打开文件, 中文路径会失败 -> 走内存解码
        with open(path, "rb") as fh:
            blob = fh.read()
        d = miniaudio.decode(blob, output_format=miniaudio.SampleFormat.SIGNED16,
                             nchannels=1, sample_rate=22050)
        x = np.frombuffer(d.samples, dtype=np.int16).astype(np.float32) / 32768.0
        n = len(x)
        res["dur"] = round(n / 22050.0, 1)
        if n < 22050:
            return res
        seg = x[: int(seconds * 22050)]
        if len(seg) < 22050:
            seg = x
        rms = float(np.sqrt((seg ** 2).mean()) + 1e-9)
        res["loud"] = 20 * math.log10(rms + 1e-9)

        hop, win = 1024, 2048
        frames = []
        for i in range(0, len(seg) - win, hop):
            fr = seg[i:i + win] * np.hanning(win)
            frames.append(np.abs(np.fft.rfft(fr)) + 1e-10)
        if not frames:
            return res
        M = np.array(frames)
        freqs = np.fft.rfftfreq(win, 1 / 22050)
        res["brightness"] = float(np.mean((M * freqs).sum(1) / M.sum(1)))
        geo = np.exp(np.log(M).mean(1))
        arith = M.mean(1)
        res["warm"] = float(np.mean(geo / (arith + 1e-10)))

        diff = np.diff(M, axis=0)
        flux = np.sum(np.maximum(diff, 0), axis=1)
        if len(flux) > 64:
            flux = flux - flux.mean()
            ac = np.correlate(flux, flux, mode="full")[len(flux) - 1:]
            sr_hop = 22050 / hop
            lo = max(1, int(sr_hop * 60 / 200))
            hi = min(int(sr_hop * 60 / 60), len(ac) - 1)
            if hi > lo:
                seg_ac = ac[lo:hi]
                idx = int(np.argmax(seg_ac))
                bpm = 60 * sr_hop / (lo + idx)
                while bpm < 70: bpm *= 2
                while bpm > 190: bpm /= 2
                res["tempo"] = round(bpm, 1)
                res["beat"] = float(seg_ac[idx] / (np.linalg.norm(seg_ac) + 1e-9))
        res["ok"] = True
    except Exception:
        pass
    return res

def norm(vals):
    if not vals:
        return []
    lo, hi = min(vals), max(vals)
    if hi - lo < 1e-9:
        return [0.5] * len(vals)
    return [(v - lo) / (hi - lo) for v in vals]

def _shrink_cover(path, max_side=480, quality=86):
    """把封面缩到 480px 并转 JPEG。界面里封面最大显示 300px,
    640-800px 的原图纯属浪费磁盘(289 张能省 30MB)。
    返回实际使用的扩展名(未处理时返回 None)。"""
    try:
        from PIL import Image
        import io
        before = os.path.getsize(path)
        im = Image.open(path)
        if max(im.size) <= max_side and im.format == "JPEG":
            return None
        im = im.convert("RGB")
        im.thumbnail((max_side, max_side), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=quality, optimize=True)
        data = buf.getvalue()
        if len(data) >= before:
            return None
        with open(path, "wb") as f:
            f.write(data)
        # 扩展名可能与实际格式不符, 统一改成 .jpg
        new = os.path.splitext(path)[0] + ".jpg"
        if new != path:
            if os.path.exists(new):
                os.remove(path)
            else:
                os.rename(path, new)
        return "jpg"
    except Exception:
        return None

# ---------------------------------------------------------------- 情绪标签
def mood_of(energy, tempo, bright):
    if energy >= 0.60 and tempo >= 0.57:
        return "燃系上头"
    if tempo >= 0.50:
        return "律动动感"
    if energy <= 0.30:
        return "深夜治愈"
    if energy <= 0.45:
        return "温柔抒情"
    if bright >= 0.55:
        return "轻快明亮"
    return "轻松日常"

MOOD_EMOJI = {"燃系上头": "🔥", "律动动感": "💃", "深夜治愈": "🌙",
              "温柔抒情": "💗", "轻快明亮": "☀️", "轻松日常": "🍃"}

# ---------------------------------------------------------------- 风格标签
JP_KR = ["EXO", "BTS", "TWICE", "BLACKPINK", "Red Velvet", "T-ara", "GFriend",
         "少女时代", "防弹", "IU", "Apink", "SEVENTEEN", "Stray Kids", "aespa",
         "NMIXX", "LE SSERAFIM", "NewJeans", "ITZY", "Day6", "Sunmi", "Somi",
         "Billlie", "Oh My Girl", "LOONA", "fromis", "IVE", "ZEROBASEONE"]
WEST = ["Alan Walker", "Ed Sheeran", "Taylor Swift", "Justin Bieber", "OneRepublic",
        "Ariana Grande", "Avicii", "Carly Rae", "Adele", "Bruno Mars", "Coldplay",
        "Maroon 5", "Justin Timberlake", "Selena", "Shawn", "Billie Eilish",
        "The Weeknd", "Imagine Dragons", "Calvin Harris", "Sia", "Lauv", "Ricky",
        "ROSÉ", "ROSÉ", "Nicky", "Fifth Harmony", "Shawn Mendes", "Zedd", "Marshmello",
        "DJ", "Alan"]
CANTONESE = ["陈奕迅", "陈柏宇", "杨千嬅", "容祖儿", "古巨基", "Twins", "郑中基",
             "谢霆锋", "张敬轩", "张国荣", "刘德华", "张学友", "王菲", "林忆莲",
             "陈慧娴", "莫文蔚", "钟镇涛", "谭咏麟", "周慧敏", "杜德伟", "侧田",
             "卢巧音", "梁汉文", "吴雨霏", "AGA", "Kris", "黄贯中"]
GUOFENG = ["古风", "戏", "君", "相思", "长安", "国风", "古筝", "二胡", "笛",
           "洛天依", "乐正绫", "银临", "司南", "HITA", "檀烧", "五色石南叶",
           "任妙言", "鸾音社", "assen捷", "小曲儿", "双笙", "封茗囧菌", "排骨教主",
           "祖娅纳惜", "六婶", "陈亦洺", "李常超", "叶里", "三无MarBlue", "以冬",
           "忘川彼岸", "霜雪千年", "沈园外", "冬眠", "芒种", "赤伶", "起风了"]
DJS = ["DJ", "dj", "Remix", "remix", "MIX", "Mix", "mix", "蹦迪", "电音", "Electro",
       "House", "house", "Trance", "EDM", "打碟", "加速", "变速", "ReMix", "版"]
SWEET = ["喜欢你", "爱你", "甜甜", "心动", "小幸运", "恋爱", "告白", "吻", "抱抱",
         "宝贝", "喜欢你", "初恋", "心动", "夏天的风", " sweet "]
SAD = ["分手", "失恋", "遗憾", "离开", "后来", "再见", "孤独", "想你", "不分手",
       "一个人", "伤心", "难过", "遗憾", "遗憾", "悲", "哭", "痛", "弃", "陌路"]

def style_tags(song):
    """基于歌手/歌名/专辑关键词打风格标签"""
    tags = []
    a, t, al = song["a"], song["t"], song["al"]
    blob = f"{a} {t} {al}"
    def has(kw):
        return any(kw in blob for kw in kw) if isinstance(kw, (list, tuple)) else kw in blob
    if has(JP_KR):
        tags.append("日韩")
    if has(WEST):
        tags.append("欧美")
    if has(CANTONESE):
        tags.append("粤语")
    if has(GUOFENG):
        tags.append("古风")
    if has(DJS) or "DJ" in blob:
        tags.append("DJ")
    if any(k in blob for k in ("纯音乐", "钢琴", "口琴", "纯钢琴", "伴奏", "轻音乐", "Pianoboy")):
        tags.append("轻音乐")
    if "Live" in blob or "live" in blob:
        tags.append("Live")
    if any(k in blob for k in ("说唱", "Rap", "rap", "嘻哈")):
        tags.append("说唱")
    if "影视" in blob or "电影" in blob or "电视剧" in blob or "主题曲" in blob or "《" in blob:
        tags.append("影视原声")
    if any(k in blob for k in SWEET):
        tags.append("甜歌")
    if any(k in blob for k in SAD):
        tags.append("伤感")
    # 归类: 中日韩 / 欧美 / 纯器乐
    if not any(x in tags for x in ("日韩", "欧美", "粤语", "古风")):
        if re.search(r"[A-Za-z]", a):
            tags.append("欧美")
        elif re.search(r"[一-鿿]", a):
            tags.append("华语")
    if not tags:
        tags.append("华语")
    return list(dict.fromkeys(tags))

# ---------------------------------------------------------------- 主流程
def collect_files(root=ROOT):
    files = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in ("音乐库网页", "VipSongsDownload")]
        for fn in filenames:
            p = os.path.join(dirpath, fn)
            if os.path.splitext(fn)[1].lower() in AUDIO_EXT:
                files.append(p)
    files.sort(key=lambda p: p.lower())
    return files

def build(root=ROOT, web=WEB, covers=COVERS, progress=None, media_base=None,
          cover_base=None):
    """扫描音乐目录并生成网页数据。

    root     音乐根目录(只读)
    web      数据输出目录(songs.json / songs.data.js)
    covers   封面输出目录
    progress 可选的进度回调 progress(done, total, message)
    media_base  写进数据里的音频 URL 前缀, 网页据此拼接播放地址
    cover_base  写进数据里的封面 URL 前缀
    返回生成的数据字典。
    """
    ROOT, WEB, COVERS = root, web, covers   # 局部变量遮蔽模块级常量
    files = collect_files(ROOT)
    if progress:
        progress(0, len(files), "读取音频文件")
    print(f"发现 {len(files)} 个音频文件, 开始分析...", flush=True)

    cache_path = os.path.join(WEB, "_features_cache.json")
    cache = {}
    if os.path.exists(cache_path):
        try:
            with open(cache_path, encoding="utf-8") as f:
                cache = json.load(f)
        except Exception:
            cache = {}

    raw = []
    dirty = False
    for i, path in enumerate(files):
        rel = os.path.relpath(path, ROOT).replace("\\", "/")
        fmt, mime = sniff(path)
        try:
            size = os.path.getsize(path)
        except Exception:
            size = 0
        tags = read_tags(path, fmt)
        stem = os.path.splitext(os.path.basename(path))[0]
        fa, ft = parse_filename(stem)
        key = rel
        if key in cache and cache[key].get("fmt") == fmt:
            feats = cache[key]["feat"]
        else:
            feats = audio_features(path, fmt)
            cache[key] = {"fmt": fmt, "feat": feats}
            dirty = True
        raw.append({
            "file": rel, "fmt": fmt, "mime": mime, "size": size,
            "tag_title": tags["title"], "tag_artist": tags["artist"],
            "album": tags["album"], "genre": tags["genre"], "year": tags["year"],
            "cover": tags["cover"], "cover_mime": tags["cover_mime"],
            "feat": feats, "fn_artist": fa, "fn_title": ft,
        })
        if (i + 1) % 40 == 0:
            print(f"  已分析 {i+1}/{len(files)}", flush=True)
        if progress and (i + 1) % 5 == 0:
            progress(i + 1, len(files), os.path.basename(path))
    if dirty:
        with open(cache_path, "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False)

    # ---------- 第一遍: 建立"已知歌手"集合
    known = set()
    for r in raw:
        if r["tag_artist"]:
            known.add(base_artist(r["tag_artist"]))
        if r["fn_artist"]:
            known.add(base_artist(r["fn_artist"]))
    # m3u8 里出现过的歌手
    pdir = os.path.join(ROOT, "歌单", "Playlists")
    m3u_files = []
    if os.path.isdir(pdir):
        for fn in sorted(os.listdir(pdir)):
            if fn.lower().endswith(".m3u8"):
                m3u_files.append(os.path.join(pdir, fn))
                with open(os.path.join(pdir, fn), encoding="utf-8", errors="ignore") as f:
                    for line in f:
                        line = line.strip()
                        if line and not line.startswith("#"):
                            base = os.path.splitext(os.path.basename(line))[0]
                            fa, ft = parse_filename(base)
                            if fa:
                                known.add(base_artist(fa))
    known.discard("")

    # ---------- 第二遍: 解析歌手/歌名
    def resolve(r):
        fname = os.path.basename(r["file"])
        if fname in MANUAL_FIX:
            a, t, al = MANUAL_FIX[fname]
            return a, t, a, al
        tag_a = base_artist(r["tag_artist"]) if r["tag_artist"] else ""
        tag_t = r["tag_title"].strip()
        fa = base_artist(r["fn_artist"])
        ft = r["fn_title"]
        sep_artist = "+-+" in r["fn_title"] or "+-+" in (r["fn_artist"] or "")
        if tag_a and tag_t:
            return tag_a, tag_t, r["tag_artist"], ""
        if sep_artist:
            return (fa or "未知歌手"), (ft or tag_t), r["fn_artist"], ""
        # 有 "-" 分隔 -> 判定顺序
        if fa and ft:
            fa_known = fa in known
            ft_known = ft in known
            if ft_known and not fa_known:
                return ft, fa, "", ""
            if fa_known:
                return fa, ft, "", ""
            # 形态启发: 带《》或版本标记的一侧更像歌名
            if TITLE_MARK.search(ft) and not TITLE_MARK.search(fa):
                return ft, fa, "", ""
            if TITLE_MARK.search(fa) and not TITLE_MARK.search(ft):
                return fa, ft, "", ""
            # 拉丁字母开头 + 中文歌手名 -> "歌名-歌手" 概率更高
            if re.match(r"^[A-Za-z0-9（(]", ft) and re.search(r"[一-鿿]", fa) and len(fa) <= 6:
                return ft, fa, "", ""
            return fa, ft, "", ""
        if tag_t:
            return (tag_a or "未知歌手"), tag_t, r["tag_artist"], ""
        return (fa or "未知歌手"), (ft or os.path.splitext(os.path.basename(r["file"]))[0]), "", ""

    songs = []
    for r in raw:
        artist, title, full_artist, album_override = resolve(r)
        songs.append({
            "f": r["file"], "fmt": r["fmt"], "mime": r["mime"], "sz": r["size"],
            "t": title, "a": artist, "fa": full_artist or artist,
            "al": album_override or r["album"], "y": r["year"], "g": r["genre"],
            "c": r["cover"], "cm": r["cover_mime"], "feat": r["feat"],
        })

    # ---------- 归一化特征
    loud_n = norm([max(0.0, s["feat"].get("loud", -60) + 48) for s in songs])
    bright_n = norm([s["feat"].get("brightness", 0) for s in songs])
    beat_n = norm([s["feat"].get("beat", 0) for s in songs])
    for i, s in enumerate(songs):
        f = s["feat"]
        t = f.get("tempo", 0)
        tempo_f = (t - 60) / 140 if t else 0.72
        energy = 0.55 * loud_n[i] + 0.45 * min(1.0, max(0.0, tempo_f))
        if not f.get("ok"):
            energy = 0.5
        s["feat"] = {
            "tempo": t, "energy": round(energy * 100),
            "brightness": round(bright_n[i] * 100),
            "beat": round(beat_n[i] * 100),
            "loud": round(f.get("loud", -60), 1),
            "dur": f.get("dur", 0),
        }
        s["mood"] = mood_of(energy, tempo_f, bright_n[i])
        s["tags"] = style_tags(s)

    # ---------- 封面
    song_list = []
    for s in songs:
        cover_rel = ""
        if s.get("c"):
            h = hashlib.md5(s["f"].encode("utf-8")).hexdigest()[:16]
            ext = "png" if "png" in (s.get("cm") or "") else "jpg"
            p = os.path.join(COVERS, f"{h}.{ext}")
            if not os.path.exists(p):
                with open(p, "wb") as f:
                    f.write(s["c"])
                # 原图常有 640-800px, 界面最多用 300px; 压一下省磁盘
                new_ext = _shrink_cover(p)
                if new_ext:
                    ext = new_ext
            cover_rel = f"{h}.{ext}"
        dur = 0
        try:
            import mutagen
            m = mutagen.File(os.path.join(ROOT, s["f"].replace("/", os.sep)), easy=True)
            if m and m.info:
                dur = round(m.info.length or 0)
        except Exception:
            pass
        if not dur:
            dur = round(s["feat"].get("dur", 0))
        # mt = 修改时间(前端据此把"最近加进来的歌"标成 NEW)
        # ct = 创建时间(Windows 的 st_ctime 就是创建时间; macOS 用 st_birthtime),
        #     「全部歌曲」默认排序靠它把有封面的新歌排前面
        try:
            st = os.stat(os.path.join(ROOT, s["f"].replace("/", os.sep)))
            mt = int(st.st_mtime)
            ct = int(getattr(st, "st_birthtime", st.st_ctime))
        except Exception:
            mt = ct = 0
        song_list.append({
            "f": s["f"], "fmt": s["fmt"], "mime": s["mime"], "sz": s["sz"],
            "t": s["t"], "a": s["a"], "fa": s["fa"], "al": s["al"], "y": s["y"],
            "g": s["g"], "c": cover_rel, "d": dur, "m": s["mood"],
            "e": s["feat"]["energy"], "b": s["feat"]["brightness"],
            "bpm": s["feat"]["tempo"], "beat": s["feat"]["beat"],
            "tg": s["tags"], "mt": mt, "ct": ct,
        })

    # ---------- 用户已有歌单
    playlists = []
    for mp in m3u_files:
        name = os.path.splitext(os.path.basename(mp))[0]
        ids = []
        with open(mp, encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                for i, s in enumerate(song_list):
                    if s["f"].replace("/", "\\").lower() == line.replace("/", "\\").lower():
                        ids.append(i)
                        break
        playlists.append({"name": name, "ids": ids})

    artist_cover = {}
    for s in song_list:
        if s["c"] and s["a"] not in artist_cover:
            artist_cover[s["a"]] = s["c"]

    playable = [s for s in song_list if s["fmt"] != "lrc"]
    stats = {
        "count": len(playable),
        "rawCount": len(song_list),
        "artists": len({s["a"] for s in playable}),
        "albums": len({s["al"] for s in playable if s["al"]}),
        "bytes": sum(s["sz"] for s in playable),
        "duration": sum(s["d"] for s in playable),
    }
    out = {
        "generated": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
        "root": ROOT,
        "mediaBase": media_base if media_base is not None else "../",
        "coverBase": cover_base if cover_base is not None else "covers/",
        "stats": stats,
        "songs": song_list,
        "playlists": playlists,
        "artistCover": artist_cover,
    }
    # 后台重建时前端可能正在读这两个文件, 所以先写临时文件再原子替换
    def _atomic_write(path, text):
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        for attempt in range(5):
            try:
                os.replace(tmp, path)
                return
            except OSError:
                if attempt == 4:
                    try:
                        os.remove(tmp)
                    except OSError:
                        pass
                    raise
                time.sleep(0.15)

    _atomic_write(os.path.join(WEB, "songs.json"),
                  json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    # 同步生成 JS 版本, 这样直接双击 index.html(file://)也能用, 不受 fetch 跨域限制
    _atomic_write(os.path.join(WEB, "songs.data.js"),
                  "window.LIBRARY = "
                  + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n")
    _atomic_write(os.path.join(WEB, "artist_cover.json"),
                  json.dumps(artist_cover, ensure_ascii=False))
    print("数据已写入", os.path.join(WEB, "songs.json"))
    print(f"可播放 {stats['count']} 首 / 歌手 {stats['artists']} 位 / 专辑 {stats['albums']} 张 / "
          f"总时长 {stats['duration']//60} 分钟 / 封面 {len(os.listdir(COVERS))} 张")
    return out

def main():
    return build(ROOT, WEB, COVERS)

if __name__ == "__main__":
    main()
