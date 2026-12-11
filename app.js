/* ============================================================
   拾音 · 私人音乐库  —  应用逻辑
   ============================================================ */
(function () {
  "use strict";

  const LIB = window.LIBRARY || { songs: [], playlists: [], stats: {}, artistCover: {} };
  const SONGS = LIB.songs || [];
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  /* ---------------------------------------------------- 运行环境探测 */
  // 桌面版: pywebview 异步注入 window.pywebview.api, 就绪后触发 pywebviewready
  // 这里的 DESKTOP_API 是一个包装层, 统一提供 Promise 化的调用
  const DESKTOP_API = {
    ready: false,
    _api: null,
    call(method, ...args) {
      if (!this._api) return Promise.reject(new Error("桌面接口未就绪"));
      return this._api[method](...args);
    },
  };
  // 音频 / 封面前缀。网页版用 "../" 指向音乐目录, 桌面版走本地 HTTP 服务
  const MEDIA_BASE = LIB.mediaBase || "../";
  const COVER_BASE = LIB.coverBase || "";

  /* 热门歌手用真实艺人头像(fetch_artist_photos.py 生成的映射)。
     路径用相对页面地址: 网页版 / file:// 读到 音乐库网页/data/artist-photos/,
     桌面版读到 _MEIPASS/web/data/artist-photos/, 三种运行方式都通用。
     映射里没有的歌手、或照片加载失败, 一律退回原来的歌曲封面。 */
  const ARTIST_PHOTOS = window.ARTIST_PHOTOS || {};
  const ARTIST_PHOTO_BASE = "data/artist-photos/";
  const artistPhotoUrl = (name) =>
    ARTIST_PHOTOS[name] ? ARTIST_PHOTO_BASE + ARTIST_PHOTOS[name] : "";

  /* ---------------------------------------------------- 工具 */
  const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
  const audioUrl = (s) => MEDIA_BASE + encPath(s.f);
  const coverUrl = (c) => (c ? COVER_BASE + c : "");
  // 用户上传的自定义封面目录: 桌面版走本地 HTTP 路由, 网页版/file:// 走相对路径
  const USER_COVER_BASE = window.__DESKTOP__ ? "/user-covers/" : "data/user-covers/";
  const coverKeySong = (f) => "song:" + f;
  const coverKeyLib = (id) => "lib:" + id;
  let coverVer = 0;
  const customCoverFile = (key) => (MY.customCovers && MY.customCovers[key]) || "";
  const customCoverUrl = (key) => {
    const name = customCoverFile(key);
    if (!name) return "";
    // file:// 直开没有后端, 封面以 dataURL 形式存本地, 直接放行
    if (name.slice(0, 5) === "data:") return name;
    return USER_COVER_BASE + name + (coverVer ? "?v=" + coverVer : "");
  };
  // 一首歌最终展示的封面 URL: 自定义优先, 否则用曲库自动提取的
  const songCoverUrl = (s) => (s ? (customCoverUrl(coverKeySong(s.f)) || coverUrl(s.c)) : "");
  const libCoverUrl = (lib) => (lib ? customCoverUrl(coverKeyLib(lib.id)) : "");
  const fmtTime = (sec) => {
    if (!sec && sec !== 0) return "--:--";
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const mm = h > 0 ? String(m).padStart(2, "0") : m;
    return (h > 0 ? h + ":" : "") + mm + ":" + String(s).padStart(2, "0");
  };
  const fmtSize = (b) => {
    if (!b) return "—";
    const u = ["B", "KB", "MB", "GB"];
    let i = 0, v = b;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return v.toFixed(v < 10 && i > 0 ? 1 : 0) + " " + u[i];
  };
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /* ---------------------------------------------------- 状态 */
  const state = {
    list: SONGS.slice(),
    queue: [],
    qIndex: -1,
    playing: false,
    shuffle: false,
    repeat: 0,          // 0=顺序 1=单曲 2=列表循环
    rate: 1,            // 播放速度
    view: "list",
    sort: "default",
    filters: { query: "", mood: "", tag: "", artist: "", playlist: "", lib: "" },
    page: 1,
    perPage: 60,
  };

  const MOOD_EMOJI = {
    "燃系上头": "🔥", "律动动感": "💃", "深夜治愈": "🌙",
    "温柔抒情": "💗", "轻快明亮": "☀️", "轻松日常": "🍃"
  };
  const MOODS = ["深夜治愈", "温柔抒情", "轻松日常", "轻快明亮", "律动动感", "燃系上头"];

  /* ---------------------------------------------------- 艺术家索引 */
  const artistStats = new Map();
  SONGS.forEach((s) => {
    const a = artistStats.get(s.a) || { name: s.a, count: 0, cover: "", ids: [] };
    a.count++;
    a.ids.push(s);
    if (!a.cover && s.c) a.cover = s.c;
    artistStats.set(s.a, a);
  });
  const artistList = Array.from(artistStats.values()).sort((x, y) => y.count - x.count);
  const artistSongCount = (name) => (artistStats.get(name) || { count: 0 }).count;
  const SONG_BY_FILE = new Map(SONGS.map((s) => [s.f, s]));

  /* ---------------------------------------------------- 我的歌库 / 听歌时长 数据 */
  // 歌库按文件相对路径(s.f)存歌, 不存索引 —— 重扫曲库后依然对得上。
  const USER_KEY = "sy.userdata";
  const MY = {
    libraries: [],                                             // [{id, name, songs:[], created}]
    listened: { total: 0, days: {}, plays: 0, lastAt: "" },     // 秒 · 时长统计专用
    // 逐首歌的播放次数, 与 listened 平级且互不引用:
    // 排行榜只读这里, 时长统计只读 listened, 任一边清空/损坏都不影响另一边。
    songPlays: {},                                             // { 文件名: { n: 次数, last: 最近播放时间戳 } }
    // 用户上传的自定义封面: { "song:<文件相对路径>": "u_xxx.jpg", "lib:<歌库id>": "u_xxx.jpg" }
    // 图片存在独立目录 user-covers/, 这里只记文件名; 与时长/次数各自独立。
    customCovers: {},
    // 绝区零 3.4 配队终端独立持久化字段(角色池/专武影画/信号搜索保底与记录), 与曲库/歌库/时长完全隔离
    zzz: null,
  };
  let userLoaded = false;
  let userDirty = false;
  let saveUserTimer = 0;

  function todayKey(d) {
    const t = d || new Date();
    return t.getFullYear() + "-" +
      String(t.getMonth() + 1).padStart(2, "0") + "-" +
      String(t.getDate()).padStart(2, "0");
  }

  function newLibId() {
    return "lib_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  // 把磁盘/本地存储里的东西洗一遍, 防止旧数据或手改文件把页面搞崩
  function normalizeUserData(raw) {
    const out = {
      libraries: [],
      listened: { total: 0, days: {}, plays: 0, lastAt: "" },
      songPlays: {},
      customCovers: {},
      zzz: null,
    };
    if (raw && Array.isArray(raw.libraries)) {
      const seenNames = new Set();
      raw.libraries.forEach((l) => {
        if (!l || typeof l !== "object") return;
        const name = String(l.name || "").trim().slice(0, 30) || "未命名歌库";
        if (seenNames.has(name)) return;
        seenNames.add(name);
        const songs = Array.isArray(l.songs)
          ? Array.from(new Set(l.songs.filter((x) => typeof x === "string")))
          : [];
        out.libraries.push({
          id: String(l.id || newLibId()),
          name,
          songs,
          created: Number(l.created) || Date.now(),
        });
      });
    }
    const L = raw && raw.listened;
    if (L && typeof L === "object") {
      out.listened.total = Math.max(0, Number(L.total) || 0);
      out.listened.plays = Math.max(0, Number(L.plays) || 0);
      out.listened.lastAt = typeof L.lastAt === "string" ? L.lastAt : "";
      if (L.days && typeof L.days === "object") {
        Object.keys(L.days).forEach((k) => {
          const v = Number(L.days[k]);
          if (isFinite(v) && v > 0 && /^\d{4}-\d{2}-\d{2}$/.test(k)) out.listened.days[k] = v;
        });
      }
    }

    // 逐歌播放次数: 单独解析, 不碰 listened。兼容「纯数字」与 {n,last} 两种写法。
    // 旧版本没有这个字段, 拿到的是空对象 —— 排行榜会自动显示引导空态。
    const P = raw && raw.songPlays;
    if (P && typeof P === "object" && !Array.isArray(P)) {
      const pairs = [];
      Object.keys(P).forEach((f) => {
        if (!f || typeof f !== "string" || f.length > 500) return;
        const v = P[f];
        const isObj = v && typeof v === "object";
        const n = Math.floor(Number(isObj ? v.n : v) || 0);
        const last = Math.max(0, Number(isObj ? v.last : 0) || 0);
        if (isFinite(n) && n > 0) pairs.push([f, { n: Math.min(999999, n), last }]);
      });
      // 曲库增删多年后别让文件无限膨胀: 只留次数最多的 2000 首
      pairs.sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last);
      pairs.slice(0, 2000).forEach(([f, v]) => { out.songPlays[f] = v; });
    }

    // 自定义封面映射: 只收合法键(song:/lib:)和合法文件名(u_<hex>.jpg), 防止脏数据
    const C = raw && raw.customCovers;
    if (C && typeof C === "object" && !Array.isArray(C)) {
      Object.keys(C).forEach((k) => {
        if (!/^(song:|lib:)/.test(k) || k.length > 520) return;
        const v = C[k];
        if (typeof v === "string" &&
            (/^u_[0-9a-f]{32}\.jpg$/.test(v) ||
             (/^data:image\/(jpeg|png|gif|webp|bmp);base64,/.test(v) && v.length <= 3 * 1024 * 1024))) {
          out.customCovers[k] = v;
        }
      });
    }

    // 绝区零配队终端数据: 独立清洗, 任何损坏不影响音乐库数据
    const Z = raw && raw.zzz;
    if (Z && typeof Z === "object" && !Array.isArray(Z)) {
      const zOut = {
        selected: Array.isArray(Z.selected)
          ? Array.from(new Set(Z.selected.filter((x) => typeof x === "string" && x.length <= 40))).slice(0, 128)
          : [],
        investments: {},
        count: [1, 2, 3].includes(Number(Z.count)) ? Number(Z.count) : 2,
        mode: Z.mode === "variants" ? "variants" : "split",
        gacha: { featured: "remielle", pity: 0, total: 0, history: [] },
      };
      if (Z.investments && typeof Z.investments === "object" && !Array.isArray(Z.investments)) {
        Object.keys(Z.investments).forEach((id) => {
          if (typeof id !== "string" || id.length > 40) return;
          const v = Z.investments[id];
          if (!v || typeof v !== "object") return;
          const weapon = Boolean(v.weapon);
          const weaponStars = Math.min(5, Math.max(1, Math.round(Number(v.weaponStars) || 1)));
          const cinema = Math.min(6, Math.max(0, Math.round(Number(v.cinema) || 0)));
          if (weapon || cinema) zOut.investments[id] = { weapon, weaponStars, cinema };
        });
      }
      const G = Z.gacha;
      if (G && typeof G === "object" && !Array.isArray(G)) {
        if (typeof G.featured === "string" && G.featured.length <= 40) zOut.gacha.featured = G.featured;
        zOut.gacha.pity = Math.min(39, Math.max(0, Math.round(Number(G.pity) || 0)));
        zOut.gacha.total = Math.max(0, Math.round(Number(G.total) || 0));
        if (Array.isArray(G.history)) {
          zOut.gacha.history = G.history
            .filter((h) => h && typeof h === "object" && typeof h.id === "string" && ["S", "A", "B"].includes(h.rarity))
            .slice(0, 24)
            .map((h) => ({ id: h.id, name: String(h.name || ""), rarity: h.rarity, ts: Number(h.ts) || Date.now() }));
        }
      }
      out.zzz = zOut;
    }
    return out;
  }

  function applyUserData(raw) {
    const d = normalizeUserData(raw);
    MY.libraries = d.libraries;
    MY.listened = d.listened;
    MY.songPlays = d.songPlays;
    MY.customCovers = d.customCovers;
    MY.zzz = d.zzz;
    userLoaded = true;
  }

  function saveUser(immediate) {
    userDirty = true;
    clearTimeout(saveUserTimer);
    const run = () => {
      if (!userDirty) return;
      userDirty = false;
      // songPlays / customCovers / zzz 均与 listened 平级写入, 互不干扰
      const payload = {
        version: 1,
        libraries: MY.libraries,
        listened: MY.listened,
        songPlays: MY.songPlays,
        customCovers: MY.customCovers,
      };
      if (MY.zzz) payload.zzz = MY.zzz;
      try { localStorage.setItem(USER_KEY, JSON.stringify(payload)); } catch (e) { }
      try {
        const api = window.pywebview && window.pywebview.api;
        if (api && api.save_userdata) api.save_userdata(payload).catch(() => { });
      } catch (e) { }
    };
    if (immediate) run();
    else saveUserTimer = setTimeout(run, 600);
  }

  function loadUserData() {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(USER_KEY) || "null"); } catch (e) { }
    applyUserData(local);
    renderMine();
    renderListenStat();
    if (statsOpen) renderStatsPage();

    if (!window.__DESKTOP__) return;
    // 桌面版以 data/userdata.json 为准(WebView2 每次启动是全新会话, localStorage 留不住)
    const pull = () => {
      try {
        const api = window.pywebview && window.pywebview.api;
        if (!api || !api.get_userdata) return;
        api.get_userdata().then((res) => {
          let data = res && res.data;
          if (!data || typeof data !== "object" || !Object.keys(data).length) return;
          // songPlays / customCovers / zzz 是后续新增的字段: 旧文件里没有时, 别把本次会话刚记的冲掉
          if (!data.songPlays && Object.keys(MY.songPlays || {}).length) {
            data = Object.assign({}, data, { songPlays: MY.songPlays });
          }
          if (!data.customCovers && Object.keys(MY.customCovers || {}).length) {
            data = Object.assign({}, data, { customCovers: MY.customCovers });
          }
          if (!data.zzz && MY.zzz) {
            data = Object.assign({}, data, { zzz: MY.zzz });
          }
          applyUserData(data);
          if (MY.zzz && window.ShiyinZZZ && window.ShiyinZZZ.syncFromUserData) {
            window.ShiyinZZZ.syncFromUserData(MY.zzz);
          }
          renderMine();
          renderListenStat();
          if (statsOpen) renderStatsPage();
          if (state.filters.lib && !MY.libraries.some((l) => l.id === state.filters.lib)) {
            state.filters.lib = "";
          }
          applyFilters();
        }).catch(() => { });
      } catch (e) { }
    };
    if (window.pywebview && window.pywebview.api) pull();
    else window.addEventListener("pywebviewready", pull, { once: true });
  }


  /* ---------------------------------------------------- 每日推荐 */
  /** 本地日期序号, 每天 0 点 +1, 作为"今日推荐"的唯一随机种子 */
  function dayIndex(d) {
    const t = d || new Date();
    return Math.floor(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 86400000);
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /**
   * 今日推荐
   * ------------------------------------------------------------------
   * 种子只跟"本地日期"有关, 不掺 Math.random(), 于是:
   *   · 同一天里刷新多少次、重开多少次, 六首都一样(不会每次刷新就乱跳);
   *   · 日期一变种子就变, 整库重新洗一遍, 明天的六首和今天基本不重叠。
   * 洗牌刻意做成"纯随机", 不加品质权重 —— 权重哪怕只占 5%, 落在最前面的
   * 那几个名额也会被固定的几十首歌常年盘踞, 六首又变回"每天那几首换顺序"。
   * 观感靠两条软约束保证:
   *   · 分层: 有封面的完整歌曲优先, 缺封面的垫底;
   *   · 去重: 同一位歌手最多一首, 同一种情绪最多两首。
   */
  const DP_CAP = 28;
  let _dp = { day: -1, list: [] };

  function buildDaily(day, cap) {
    const rnd = mulberry32((day * 2654435761) >>> 0);
    const rich = [], spare = [];
    SONGS.forEach((s) => {
      if (s.fmt === "lrc") return;
      const o = { s: s, v: rnd() };
      (s.c && s.d >= 45 ? rich : spare).push(o);
    });
    rich.sort((a, b) => b.v - a.v);
    spare.sort((a, b) => b.v - a.v);
    const pool = rich.concat(spare);
    const out = [], seenArtist = {}, moodCount = {};
    for (let i = 0; i < pool.length && out.length < cap; i++) {
      const s = pool[i].s;
      if (seenArtist[s.a]) continue;
      if ((moodCount[s.m] || 0) >= 2) continue;
      seenArtist[s.a] = 1;
      moodCount[s.m] = (moodCount[s.m] || 0) + 1;
      out.push(s);
    }
    // 约束太紧(某个情绪/歌手不够用时)兜底补齐
    for (let i = 0; i < pool.length && out.length < cap; i++) {
      if (out.indexOf(pool[i].s) < 0) out.push(pool[i].s);
    }
    return out;
  }

  function dailyPicks(n) {
    const day = dayIndex();
    if (_dp.day !== day) _dp = { day: day, list: buildDaily(day, DP_CAP) };
    const want = Math.max(1, Math.min(n || DP_CAP, _dp.list.length));
    return _dp.list.slice(0, want);
  }

  /* ---------------------------------------------------- 自动歌单 */
  const PLAYLIST_DEFS = [
    { id: "night", name: "深夜治愈", emoji: "🌙", desc: "低能量慢节奏，给睡不着的夜晚一点安静",
      pick: (s) => (s.m === "深夜治愈" || s.m === "温柔抒情" || (s.e < 42 && s.bpm < 108)) },
    { id: "burn", name: "燃系开嗨", emoji: "🔥", desc: "高能量快节奏，跑步健身首选",
      pick: (s) => s.e >= 63 || s.m === "燃系上头" },
    { id: "dance", name: "律动舞曲", emoji: "💃", desc: "跟着节拍摇摆，DJ 混音版集中区",
      pick: (s) => s.tg.includes("DJ") || s.m === "律动动感" },
    { id: "daily", name: "轻快日常", emoji: "☀️", desc: "明亮不累，通勤做家务的背景音",
      pick: (s) => s.m === "轻快明亮" || s.m === "轻松日常" },
    { id: "west", name: "欧美电子", emoji: "🎧", desc: "Alan Walker / Avicii 那一挂的音色",
      pick: (s) => s.tg.includes("欧美") && (s.tg.includes("DJ") || s.e > 58) },
    { id: "cn", name: "华语热歌", emoji: "🎤", desc: "华语流行里传唱度最高的一批",
      pick: (s) => s.tg.includes("华语") && !s.tg.includes("古风") && !s.tg.includes("轻音乐") },
    { id: "classic", name: "经典华语", emoji: "💎", desc: "周杰伦 / 林俊杰 / 陈奕迅 的黄金年代",
      pick: (s) => ["周杰伦", "林俊杰", "陈奕迅", "蔡依林", "孙燕姿", "张韶涵", "王力宏",
        "五月天", "张国荣", "陈奕迅", "毛不易", "李荣浩", "陶喆", "方大同", "薛之谦",
        "邓紫棋", "张杰", "胡歌", "吴克群", "潘玮柏", "萧敬腾", "梁静茹"].includes(s.a) },
    { id: "guofeng", name: "古风国风", emoji: "🏮", desc: "戏腔与古筝，一字一句都是戏",
      pick: (s) => s.tg.includes("古风") },
    { id: "sweet", name: "甜心时刻", emoji: "💗", desc: "恋爱与心动的安全区",
      pick: (s) => s.tg.includes("甜歌") },
    { id: "sad", name: "失恋疗伤", emoji: "💔", desc: "一个人会单曲循环的那些歌",
      pick: (s) => s.tg.includes("伤感") },
    { id: "piano", name: "钢琴轻音乐", emoji: "🎹", desc: "纯钢琴与口琴，适合读书和工作",
      pick: (s) => s.tg.includes("轻音乐") },
    { id: "ost", name: "影视原声", emoji: "🎬", desc: "电影电视剧里的那几个瞬间",
      pick: (s) => s.tg.includes("影视原声") },
    { id: "jp", name: "日韩现场", emoji: "🎏", desc: "韩语日语现场，青春限定",
      pick: (s) => s.tg.includes("日韩") },
    { id: "cant", name: "粤语经典", emoji: "🌃", desc: "粤语歌的黄金年代",
      pick: (s) => s.tg.includes("粤语") },
    { id: "rap", name: "说唱现场", emoji: "🎙️", desc: "flow 不停，节奏自己会走",
      pick: (s) => s.tg.includes("说唱") },
  ];

  function buildPlaylists() {
    const out = [];
    PLAYLIST_DEFS.forEach((def) => {
      const songs = SONGS.filter((s) => s.fmt !== "lrc" && def.pick(s));
      if (songs.length < 3) return;
      out.push({ id: def.id, name: def.name, emoji: def.emoji, desc: def.desc, songs });
    });
    (LIB.playlists || []).forEach((pl) => {
      const songs = pl.ids.map((i) => SONGS[i]).filter(Boolean);
      if (songs.length) out.push({ id: "user_" + pl.name, name: pl.name, emoji: "📂", desc: "我在文件夹里自建的歌单", songs, user: true });
    });
    return out;
  }
  const PLAYLISTS = buildPlaylists();

  /* ---------------------------------------------------- 相似推荐 */
  function similarSongs(song, n) {
    const vec = (s) => [s.e / 100, s.b / 100, Math.min(1, (s.bpm || 80) / 160)];
    const a = vec(song);
    return SONGS.filter((s) => s !== song && s.fmt !== "lrc")
      .map((s) => {
        const b = vec(s);
        let d = Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] - b[2]) * 0.8);
        if (s.a === song.a) d -= 0.55;
        if (s.tg.some((t) => song.tg.includes(t))) d -= 0.18;
        if (s.al && s.al === song.al) d -= 0.1;
        return { s, d };
      })
      .sort((x, y) => x.d - y.d)
      .slice(0, n || 8)
      .map((o) => o.s);
  }

  /* ---------------------------------------------------- 渲染: 顶栏 */
  function renderStats() {
    const st = LIB.stats || {};
    const libHours = Math.floor((st.duration || 0) / 3600);
    const libMins = Math.round(((st.duration || 0) % 3600) / 60);
    // 第三个胶囊显示"用户自己听了多久", 不是曲库总时长
    $("#statPills").innerHTML = `
      <div class="stat-pill"><b>${st.count || 0}</b><span>首歌曲</span></div>
      <div class="stat-pill"><b>${st.artists || 0}</b><span>位歌手</span></div>
      <div class="stat-pill listen" id="pillListen" data-open-stats role="button" tabindex="0"
           title="点击查看每天听了多久">
        <b>${fmtListenShort(MY.listened.total)}</b><span>听歌时长</span>
      </div>`;
    $("#footStats").innerHTML =
      `<b>${st.count || 0}</b> 首歌曲 · <b>${st.artists || 0}</b> 位歌手 · <b>${st.albums || 0}</b> 张专辑 · 共 <b>${fmtSize(st.bytes || 0)}</b>` +
      ` · 曲库总时长 <b>${libHours}h${libMins ? " " + libMins + "m" : ""}</b>`;
    const d = new Date();
    $("#todayLabel").textContent = `${d.getMonth() + 1}月${d.getDate()}日`;
    $("#brandSub").textContent = `${st.count || 0} 首 · ${st.artists || 0} 位歌手`;
    // 胶囊刚生成, 用当前累计值填一次(网页版读本地存储是同步的, 桌面版随后会被异步数据刷新)
    renderListenStat();
  }

  /* ---------------------------------------------------- 渲染: Hero */
  function coverOf(s) {
    const url = songCoverUrl(s);
    if (!url) return "";
    // 只替换 img 自己: 早先写 parentNode.innerHTML 会把同级的 .hover-play 一起冲掉,
    // 封面加载失败后就再没有可点的播放层了
    return `<img loading="lazy" src="${esc(url)}" alt="" onerror="this.outerHTML='<div class=\\'ph\\'>♪</div>'">`;
  }
  function renderHero() {
    const picks = dailyPicks();
    const desc = $("#heroDesc");
    if (desc) desc.textContent = `每天零点换成新的一批 —— 随机抽自 ${SONGS.length} 首曲库，`
      + `同一位歌手、同一种情绪都不重样。`;
    const cards = picks.slice(0, 6).map((s, i) => `
      <div class="hc" data-play="${esc(s.f)}">
        <div class="hc-img">${coverOf(s) || '<div class="ph">♪</div>'}<div class="hc-idx">0${i + 1}</div><span class="hc-play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg></span></div>
        <div class="hc-cap"><h4>${esc(s.t)}</h4><p>${esc(s.a)}</p></div>
      </div>`).join("");
    $("#heroCards").innerHTML = cards;
    $$("#heroCards .hc").forEach((el) => {
      el.addEventListener("click", () => {
        const s = SONGS.find((x) => x.f === el.dataset.play);
        if (s) startQueue(picks, s);
      });
    });
    const total = picks.length;
    const avgE = picks.length ? Math.round(picks.reduce((a, s) => a + s.e, 0) / picks.length) : 0;
    $("#heroMeta").innerHTML = `
      <div class="hm-item"><b>${total}</b><span>首连播</span></div>
      <div class="hm-item"><b>${avgE}</b><span>平均能量</span></div>
      <div class="hm-item"><b>${fmtTime(picks.reduce((a, s) => a + (s.d || 0), 0))}</b><span>连播时长</span></div>
      <div class="hm-item"><b>${new Set(picks.map((s) => s.a)).size}</b><span>位歌手</span></div>`;
  }

  // 应用一直开着跨过零点时, 自动换一批今日推荐(否则得重启才变)
  setInterval(() => {
    if (_dp.day === dayIndex()) return;
    renderHero();
    const d = new Date();
    $("#todayLabel").textContent = `${d.getMonth() + 1}月${d.getDate()}日`;
    if (statsOpen) renderStatsPage();   // 跨零点后统计页也要换到新的一天
  }, 30000);

  /* ---------------------------------------------------- 渲染: 歌单 */
  function renderPlaylists() {
    $("#railPlaylists").innerHTML = PLAYLISTS.map((pl) => {
      const cov = pl.songs.filter((s) => songCoverUrl(s)).slice(0, 4);
      const mos = cov.length
        ? cov.map((s) => `<img loading="lazy" src="${esc(songCoverUrl(s))}" alt="">`).join("")
        : `<div class="mosaic-ph lg">${pl.emoji}</div>`;
      return `<div class="pl-card" data-pl="${esc(pl.id)}">
        <div class="pl-mosaic">${mos}
          <button class="pl-play" data-play-pl="${esc(pl.id)}" title="播放歌单">
            <svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>
          </button>
        </div>
        <div class="pl-body">
          <h4>${pl.emoji} ${esc(pl.name)}</h4>
          <p>${esc(pl.desc)}</p>
          <div class="pl-tags"><span class="pl-tag">${pl.songs.length} 首</span>
          <span class="pl-tag">${fmtTime(pl.songs.reduce((a, s) => a + (s.d || 0), 0))}</span></div>
        </div>
      </div>`;
    }).join("");

    $$("#railPlaylists .pl-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-play-pl]")) return;
        const pl = PLAYLISTS.find((x) => x.id === card.dataset.pl);
        if (pl) { filterByPlaylist(pl.id); }
      });
    });
    $$("#railPlaylists [data-play-pl]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pl = PLAYLISTS.find((x) => x.id === btn.dataset.playPl);
        if (pl) startQueue(pl.songs.slice(), pl.songs[0]);
      });
    });
  }

  /* ---------------------------------------------------- 渲染: 我的歌库 */
  function libSongs(lib) {
    return (lib.songs || []).map((f) => SONG_BY_FILE.get(f)).filter(Boolean);
  }

  function renderMine() {
    const el = $("#railMine");
    if (!el) return;

    const cards = MY.libraries.map((lib) => {
      const items = libSongs(lib);
      const own = libCoverUrl(lib);
      const cov = items.filter((s) => songCoverUrl(s)).slice(0, 4);
      const total = items.reduce((a, s) => a + (s.d || 0), 0);
      const mos = own
        ? `<img class="lib-own-cover" loading="lazy" src="${esc(own)}" alt="">`
        : cov.length
          ? cov.map((s) => `<img loading="lazy" src="${esc(songCoverUrl(s))}" alt="">`).join("")
          : `<div class="mosaic-ph lg">${items.length ? "♫" : "★"}</div>`;
      const on = detailOpen && detailState.type === "lib" && detailState.id === lib.id;
      return `<div class="pl-card lib-card${on ? " active" : ""}" data-lib="${esc(lib.id)}">
        <div class="pl-mosaic">${mos}
          ${items.length ? `<button class="pl-play" data-play-lib="${esc(lib.id)}" title="播放这个歌库">
            <svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>
          </button>` : ""}
          <div class="libcard-tools">
            <button data-lib-cover="${esc(lib.id)}" title="${own ? "更换封面" : "设置封面"}">
              <svg viewBox="0 0 24 24"><path d="M3 5h18v14H3z"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-6 7"/></svg>
            </button>
            <button data-lib-rename="${esc(lib.id)}" title="重命名">
              <svg viewBox="0 0 24 24"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>
            </button>
            <button data-lib-del="${esc(lib.id)}" title="删除歌库">
              <svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg>
            </button>
          </div>
        </div>
        <div class="pl-body">
          <h4>★ ${esc(lib.name)}</h4>
          <p>${items.length ? "自己攒的，去歌曲列表点 ＋ 继续加" : "空歌库，去歌曲列表点 ＋ 加进来"}</p>
          <div class="pl-tags">
            <span class="pl-tag lib-owner">${items.length} 首</span>
            ${total ? `<span class="pl-tag">${fmtTime(total)}</span>` : ""}
          </div>
        </div>
      </div>`;
    }).join("");

    const newCard = `<div class="lib-new" id="cardNewLib">
      <div class="ln-ico"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></div>
      <b>新建歌库</b>
      <span>起个名字，比如<br>「通勤」「深夜」「跑步」</span>
    </div>`;

    const empty = MY.libraries.length ? "" : "";
    el.innerHTML = cards + newCard + empty;

    // 只在这一处绑定, 不做 document 委托 —— 避免重演"绑两遍 + toggle 自我抵消"的老问题
    $$("#railMine .lib-card").forEach((card) => {
      const id = card.dataset.lib;
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-play-lib]") || e.target.closest(".libcard-tools")) return;
        filterByLib(id);
      });
    });
    $$("#railMine [data-play-lib]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const lib = MY.libraries.find((l) => l.id === btn.dataset.playLib);
        if (!lib) return;
        const songs = libSongs(lib);
        if (!songs.length) { toast("这个歌库还是空的"); return; }
        if (startQueue(songs, songs[0])) toast(`正在播放「${lib.name}」`);
      });
    });
    $$("#railMine [data-lib-cover]").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); openCoverPicker("lib", b.dataset.libCover); })
    );
    $$("#railMine [data-lib-rename]").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); renameLibrary(b.dataset.libRename); })
    );
    $$("#railMine [data-lib-del]").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); deleteLibrary(b.dataset.libDel); })
    );
    $("#cardNewLib")?.addEventListener("click", () => createLibrary("", ""));
    // 歌库增删改都会调 renderMine(), 顺手把正开着的歌库详情页刷新一下
    if (detailOpen && detailState.type === "lib") refreshDetail();
  }

  function filterByLib(id) {
    openCollection("lib", id);
  }

  /* ---------------------------------------------------- 通用弹窗 */
  let modalOnOk = null;

  function openModal(opts) {
    $("#modalTitle").textContent = opts.title || "";
    const desc = $("#modalDesc");
    if (opts.desc) { desc.textContent = opts.desc; desc.classList.remove("hidden"); }
    else desc.classList.add("hidden");
    const input = $("#modalInput");
    if (opts.input) {
      input.classList.remove("hidden");
      input.value = opts.value || "";
      input.placeholder = opts.placeholder || "";
    } else {
      input.classList.add("hidden");
    }
    const ok = $("#modalOk");
    ok.textContent = opts.okText || "确定";
    ok.classList.toggle("btn-danger", !!opts.danger);
    modalOnOk = opts.onOk || null;
    $("#modalMask").classList.remove("hidden");
    if (opts.input) setTimeout(() => { input.focus(); input.select(); }, 40);
  }
  function closeModal() {
    $("#modalMask").classList.add("hidden");
    modalOnOk = null;
  }
  function modalConfirm() {
    const input = $("#modalInput");
    const val = input.classList.contains("hidden") ? "" : input.value.trim();
    const fn = modalOnOk;
    if (fn && fn(val) === false) return;   // 校验没过就不关
    closeModal();
  }

  /* ---------------------------------------------------- 自定义封面 弹层 */
  let coverTarget = null;          // { key, label, current }
  let coverPendingUrl = "";        // 用户新选的 dataURL(还没保存)
  let coverBusy = false;

  function coverPreviewShow(url) {
    const box = $("#coverPreview");
    if (!box) return;
    box.innerHTML = url
      ? `<img src="${esc(url)}" alt="">`
      : '<div class="cover-preview-ph">♪</div>';
  }
  function coverMsg(text) {
    const m = $("#coverMsg");
    if (!m) return;
    if (text) { m.textContent = text; m.classList.remove("hidden"); }
    else m.classList.add("hidden");
  }

  function openCoverPicker(kind, id) {
    const key = kind === "lib" ? coverKeyLib(id) : coverKeySong(id);
    let label = "这首歌", current = "";
    if (kind === "lib") {
      const lib = MY.libraries.find((l) => l.id === id);
      if (!lib) return;
      label = "歌库「" + lib.name + "」";
      current = libCoverUrl(lib);
    } else {
      const s = SONG_BY_FILE.get(id);
      if (!s) return;
      label = "《" + s.t + "》";
      current = songCoverUrl(s);
    }
    coverTarget = { key, label, current };
    coverPendingUrl = "";
    coverBusy = false;
    const save = $("#coverSave");
    if (save) { save.disabled = true; save.textContent = "保存封面"; }
    coverMsg("");
    if ($("#coverTitle")) $("#coverTitle").textContent = kind === "lib" ? "设置歌库封面" : "设置歌曲封面";
    if ($("#coverDesc")) $("#coverDesc").textContent = label + " · 选一张图片，自动裁成正方形。";
    coverPreviewShow(current);
    const reset = $("#coverReset");
    if (reset) reset.classList.toggle("hidden", !customCoverFile(key));
    $("#coverMask").classList.remove("hidden");
  }
  function closeCoverPicker() {
    $("#coverMask").classList.add("hidden");
    coverTarget = null;
    coverPendingUrl = "";
    coverBusy = false;
    const f = $("#coverFile");
    if (f) f.value = "";
  }

  // 拿到图片 dataURL: 桌面版走系统对话框, 网页版/file:// 走 <input type=file>
  function coverReadFile(file) {
    if (!file) return;
    if (!/^image\/(jpeg|png|gif|webp|bmp)$/.test(file.type || "")) {
      coverMsg("请选择 JPG / PNG / GIF / WebP / BMP 图片"); return;
    }
    if (file.size > 20 * 1024 * 1024) { coverMsg("图片超过 20MB，换一张小点的"); return; }
    const reader = new FileReader();
    reader.onload = () => {
      coverPendingUrl = String(reader.result || "");
      coverPreviewShow(coverPendingUrl);
      coverMsg("");
      const save = $("#coverSave");
      if (save) { save.disabled = false; save.textContent = "保存封面"; }
    };
    reader.onerror = () => coverMsg("图片读取失败");
    reader.readAsDataURL(file);
  }

  function pickCoverImage() {
    if (coverBusy) return;
    // 桌面版: 系统文件对话框
    if (window.__DESKTOP__ && window.pywebview && window.pywebview.api &&
        window.pywebview.api.choose_cover_image) {
      coverMsg("正在打开图片选择…");
      window.pywebview.api.choose_cover_image().then((r) => {
        if (!r || r.cancelled) { coverMsg(""); return; }
        if (!r.ok) { coverMsg("选图失败: " + ((r && r.error) || "未知错误")); return; }
        coverPendingUrl = r.dataUrl;
        coverPreviewShow(coverPendingUrl);
        coverMsg("");
        const save = $("#coverSave");
        if (save) { save.disabled = false; save.textContent = "保存封面"; }
      }).catch((e) => coverMsg("选图失败: " + e));
      return;
    }
    // 网页版 / file://: 隐藏 input
    const f = $("#coverFile");
    if (f) { f.value = ""; f.click(); }
  }

  function saveCoverImage() {
    if (!coverTarget || !coverPendingUrl || coverBusy) return;
    coverBusy = true;
    const save = $("#coverSave");
    if (save) { save.disabled = true; save.textContent = "保存中…"; }
    const key = coverTarget.key;
    const done = (url, oldName) => {
      MY.customCovers[key] = url;
      coverVer++;
      // 旧的图片文件删掉(仅当新旧文件名不同、且在桌面/网页版且是合法文件名时, 避免误删刚保存的同名覆盖文件)
      if (oldName && oldName !== url && /^u_[0-9a-f]{32}\.jpg$/.test(oldName)) removeCoverFile(oldName);
      saveUser(true);
      coverMsg("");
      refreshCoverViews();
      toast(coverTarget && coverTarget.label ? "封面已更新: " + coverTarget.label : "封面已更新");
      closeCoverPicker();
    };
    const fail = (e) => {
      coverBusy = false;
      if (save) { save.disabled = false; save.textContent = "保存封面"; }
      coverMsg("保存失败: " + (e || "未知错误"));
    };

    const oldName = customCoverFile(key);
    // file:// 直开没有后端: 直接把 dataURL 存本地(localStorage), 容量有限但能用
    if (!window.__DESKTOP__ && location.protocol === "file:") {
      try { done(coverPendingUrl, oldName); }
      catch (e) { fail(String(e)); }
      return;
    }
    // 桌面版: pywebview API
    if (window.__DESKTOP__ && window.pywebview && window.pywebview.api &&
        window.pywebview.api.save_cover_image) {
      window.pywebview.api.save_cover_image(coverPendingUrl, key).then((r) => {
        if (!r || !r.ok) return fail((r && r.error) || "未知错误");
        done(r.file, oldName);
      }).catch((e) => fail(String(e)));
      return;
    }
    // 网页版(local server): POST
    fetch("/api/cover/save", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl: coverPendingUrl, key: key }),
    }).then((r) => r.json()).then((r) => {
      if (!r || !r.ok) return fail((r && r.error) || "未知错误");
      done(r.file, oldName);
    }).catch((e) => fail(String(e)));
  }

  function removeCoverFile(name) {
    if (!name) return;
    if (window.__DESKTOP__ && window.pywebview && window.pywebview.api &&
        window.pywebview.api.delete_cover_image) {
      try { window.pywebview.api.delete_cover_image(name).catch(() => { }); } catch (e) { }
    } else if (!window.__DESKTOP__ && location.protocol !== "file:") {
      try {
        fetch("/api/cover/delete", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file: name }),
        }).catch(() => { });
      } catch (e) { }
    }
  }

  function resetCoverImage() {
    if (!coverTarget || coverBusy) return;
    const key = coverTarget.key;
    const oldName = customCoverFile(key);
    delete MY.customCovers[key];
    coverVer++;
    if (oldName) removeCoverFile(oldName);
    saveUser(true);
    refreshCoverViews();
    toast("已恢复默认封面");
    closeCoverPicker();
  }

  // 封面变了之后把所有相关界面刷新一遍(当前可见的)
  function refreshCoverViews() {
    renderHero();
    renderMine();
    renderPlaylists();
    applyFilters();
    if (detailOpen) { refreshDetail(); renderDetailPage(); }
    if (statsOpen) renderStatsPage();
    if (nowOpen) refreshNow(true);
    updateNowPlaying();
    renderQueue && renderQueue();
  }

  /* ---------------------------------------------------- 歌库增删改 */
  function createLibrary(prefill, addFile) {
    openModal({
      title: "新建歌库",
      desc: addFile ? "建好后会自动把这首歌加进去。" : "歌库只记录歌曲引用，不会复制或移动任何文件。",
      input: true,
      value: prefill || "",
      placeholder: "比如：通勤路上 / 深夜 / 跑步",
      okText: "创建",
      onOk: (val) => {
        const name = (val || "").trim();
        if (!name) { toast("名字不能为空"); return false; }
        if (MY.libraries.some((l) => l.name === name)) { toast("已经有同名歌库了"); return false; }
        const lib = { id: newLibId(), name: name.slice(0, 30), songs: [], created: Date.now() };
        if (addFile) lib.songs.push(addFile);
        MY.libraries.push(lib);
        saveUser(true);
        renderMine();
        renderActiveFilters();
        syncAddState(addFile);
        toast(addFile ? `已建「${lib.name}」并加入 1 首` : `已创建「${lib.name}」`);
        return true;
      },
    });
  }

  function renameLibrary(id) {
    const lib = MY.libraries.find((l) => l.id === id);
    if (!lib) return;
    openModal({
      title: "重命名歌库",
      input: true,
      value: lib.name,
      placeholder: "新的名字",
      okText: "保存",
      onOk: (val) => {
        const name = (val || "").trim();
        if (!name) { toast("名字不能为空"); return false; }
        if (MY.libraries.some((l) => l.id !== id && l.name === name)) { toast("已经有同名歌库了"); return false; }
        lib.name = name.slice(0, 30);
        saveUser(true);
        renderMine();
        renderActiveFilters();
        updateLibTitle();
        toast("已重命名");
        return true;
      },
    });
  }

  function deleteLibrary(id) {
    const lib = MY.libraries.find((l) => l.id === id);
    if (!lib) return;
    openModal({
      title: "删除歌库",
      desc: `「${lib.name}」里有 ${lib.songs.length} 首。只删这个歌库，歌曲文件本身不会动。`,
      okText: "删除",
      danger: true,
      onOk: () => {
        MY.libraries = MY.libraries.filter((l) => l.id !== id);
        if (state.filters.lib === id) state.filters.lib = "";
        // 连带清掉这个歌库的自定义封面
        const ck = coverKeyLib(id);
        const oldName = customCoverFile(ck);
        if (oldName) removeCoverFile(oldName);
        delete MY.customCovers[ck];
        saveUser(true);
        renderMine();
        applyFilters();
        toast("已删除歌库");
        return true;
      },
    });
  }

  function toggleSongInLib(libId, file) {
    const lib = MY.libraries.find((l) => l.id === libId);
    if (!lib || !file) return null;
    const i = lib.songs.indexOf(file);
    let added;
    if (i >= 0) { lib.songs.splice(i, 1); added = false; }
    else { lib.songs.push(file); added = true; }
    saveUser();
    syncAddState(file);
    renderMine();                                     // 卡片上的"X 首"要跟着变
    if (state.filters.lib === libId) applyFilters();
    return added;
  }

  // 只改受影响的那个按钮, 不重建整个列表(否则滚动位置会跳)
  function syncAddState(file) {
    if (!file) return;
    const inAny = MY.libraries.some((l) => l.songs.includes(file));
    $$(".row-btn.addlib").forEach((b) => {
      if (b.dataset.addTo !== file) return;
      b.classList.toggle("inlib", inAny);
      b.title = inAny ? "已在歌库中（点开可调整）" : "加入歌库";
    });
  }

  /* ---------------------------------------------------- 加入歌库 弹层 */
  let popFile = null;
  let popAnchor = null;

  function closeLibPop() {
    $("#libPop")?.classList.add("hidden");
    popFile = null;
    popAnchor = null;
  }

  function openLibPop(anchor, file) {
    const pop = $("#libPop");
    popFile = file;
    popAnchor = anchor;

    const list = MY.libraries.length
      ? MY.libraries.map((l) => {
        const has = l.songs.includes(file);
        return `<button data-pop-lib="${esc(l.id)}" class="${has ? "on" : ""}">
          <span class="lp-name">${has ? "✓ " : ""}${esc(l.name)}</span>
          <span class="lp-n">${l.songs.length}</span>
        </button>`;
      }).join("")
      : `<div class="lp-empty">还没有歌库，下面新建一个吧</div>`;

    pop.innerHTML =
      `<div class="lib-pop-tip"><span>加入歌库</span><span>${MY.libraries.length} 个</span></div>` +
      list +
      `<button class="lp-new" data-pop-new="1">
        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>新建歌库并加入
      </button>`;

    pop.classList.remove("hidden");
    const r = anchor.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    let top = r.bottom + 8;
    if (top + pr.height > innerHeight - 10) top = r.top - pr.height - 8;
    top = Math.max(10, Math.min(top, innerHeight - pr.height - 10));
    let left = r.right - pr.width;
    left = Math.max(10, Math.min(left, innerWidth - pr.width - 10));
    pop.style.top = top + "px";
    pop.style.left = left + "px";
  }

  /* ---------------------------------------------------- 听歌时长 */
  function fmtListen(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return sec === 0 ? "0 分钟" : sec + " 秒";
    const m = Math.floor(sec / 60);
    if (m < 60) return m + " 分钟";
    const h = Math.floor(m / 60), mm = m % 60;
    return mm ? `${h} 小时 ${mm} 分` : `${h} 小时`;
  }

  /** 顶栏胶囊用的紧凑写法: 8s / 12m / 3h 24m (字大了放不下"3 小时 24 分") */
  function fmtListenShort(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    // 刚开听就给个会动的秒数, 否则前 1 分钟一直"0m", 像没统计上
    if (sec < 60) return sec === 0 ? "0m" : sec + "s";
    const m = Math.floor(sec / 60);
    if (m < 60) return m + "m";
    const h = Math.floor(m / 60), mm = m % 60;
    return mm ? `${h}h ${mm}m` : `${h}h`;
  }

  let _listenShown = "";

  function renderListenStat() {
    const L = MY.listened;
    const total = L.total || 0;
    const today = L.days[todayKey()] || 0;
    const txt = fmtListen(total);
    const short = fmtListenShort(total);
    _listenShown = txt;

    // 顶栏胶囊
    const pill = $("#pillListen");
    if (pill) {
      const b = pill.querySelector("b");
      if (b) b.textContent = short;
      pill.title = `累计听歌 ${txt}（今日 ${fmtListen(today)}${L.plays ? ` · 播放 ${L.plays} 次` : ""}）\n点击查看每天听了多久`;
    }
    // 「我的歌库」标题右侧
    const el = $("#listenStat");
    if (!el) return;
    const b = el.querySelector("b");
    if (b) b.textContent = txt;
    el.title = `累计听歌 ${txt}（今日 ${fmtListen(today)}${L.plays ? ` · 播放 ${L.plays} 次` : ""}）`;
  }

  let _lastListenSave = 0;
  function addListenSeconds(dt) {
    if (!(dt > 0)) return;
    const L = MY.listened;
    L.total += dt;
    const k = todayKey();
    L.days[k] = (L.days[k] || 0) + dt;
    L.lastAt = k;
    // 清理过老的按天记录, 文件不至于无限膨胀
    const keys = Object.keys(L.days);
    if (keys.length > 400) {
      keys.sort();
      keys.slice(0, keys.length - 400).forEach((x) => { delete L.days[x]; });
    }
    const now = Date.now();
    // 每 5 秒落一次盘: 太勤写盘没必要, 太懒(比如 60s)窗口被强杀时会丢一截
    if (now - _lastListenSave > 5000) { _lastListenSave = now; saveUser(true); }
    if (fmtListen(L.total) !== _listenShown) renderListenStat();
    refreshStatsLive();
  }

  /* ============================================================
     听歌统计页 —— 点右上角「听歌时长」进入的独立界面
     数据来自 MY.listened.days(按本地日期归集的真实播放秒数)
     ============================================================ */
  const STATS_GOAL = 3600;          // 今日目标: 1 小时
  const WEEK_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  let statsOpen = false;
  let zzzOpen = false;
  let _zzzScrollY = 0;
  let statsRange = "7";             // 7 / 30 / 90 / all
  let statsShowAllDays = false;
  let _statsScrollY = 0;
  let _statsLiveTs = 0;

  const setText = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
  const parseDay = (k) => {
    const p = String(k).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]);
  };
  const shiftDay = (k, n) => {
    const d = parseDay(k);
    d.setDate(d.getDate() + n);
    return todayKey(d);
  };
  const dayDiff = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400000);
  const dayLabel = (k) => { const d = parseDay(k); return `${d.getMonth() + 1}月${d.getDate()}日`; };
  const weekOf = (k) => WEEK_CN[parseDay(k).getDay()];

  /** 紧凑的时长写法, 图表 / 明细用: 45s / 36m / 1h 24m */
  function fmtHm(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return sec + "s";
    const m = Math.floor(sec / 60);
    if (m < 60) return m + "m";
    const h = Math.floor(m / 60), mm = m % 60;
    return mm ? `${h}h ${mm}m` : `${h}h`;
  }

  /** 有记录的日子, 按日期升序 */
  function dayEntries() {
    const d = MY.listened.days || {};
    return Object.keys(d)
      .map((k) => [k, Math.max(0, Number(d[k]) || 0)])
      .filter((x) => x[1] > 0 && /^\d{4}-\d{2}-\d{2}$/.test(x[0]))
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  }

  function statsDates() {
    const today = todayKey();
    let n = 7;
    if (statsRange === "30") n = 30;
    else if (statsRange === "90") n = 90;
    else if (statsRange === "all") {
      const entries = dayEntries();
      const first = entries.length ? entries[0][0] : shiftDay(today, -29);
      n = Math.min(400, Math.max(7, dayDiff(first, today) + 1));
    }
    const out = [];
    for (let i = n - 1; i >= 0; i--) out.push(shiftDay(today, -i));
    return out;
  }

  /** 纵轴上限取一个整齐的值, 免得出现 47m13s 这种刻度 */
  function niceTop(v) {
    const mins = Math.ceil(v / 60);
    const cand = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1440];
    for (const c of cand) if (mins <= c) return c * 60;
    return Math.ceil(mins / 60) * 3600;
  }

  function openStats() {
    if (nowOpen) closeNow();
    if (detailOpen) closeDetail();
    if (zzzOpen) closeZzz();
    if (statsOpen) { renderStatsPage(); return; }
    _statsScrollY = window.scrollY || 0;
    statsOpen = true;
    document.body.classList.add("stats-open");
    $("#statsPage").classList.remove("hidden");
    window.scrollTo(0, 0);
    try { history.replaceState(null, "", location.pathname + location.search + "#stats"); } catch (e) { }
    renderStatsPage();
  }

  function closeStats() {
    if (!statsOpen) return;
    statsOpen = false;
    document.body.classList.remove("stats-open");
    $("#statsPage").classList.add("hidden");
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { }
    window.scrollTo(0, _statsScrollY);
  }

  function openZzz() {
    if (nowOpen) closeNow();
    if (detailOpen) closeDetail();
    if (statsOpen) closeStats();
    if (themeOpen) toggleThemePop(false);
    if (zzzOpen) {
      if (window.ShiyinZZZ && window.ShiyinZZZ.onOpen) window.ShiyinZZZ.onOpen();
      return;
    }
    _zzzScrollY = window.scrollY || 0;
    zzzOpen = true;
    document.body.classList.add("view-zzz");
    const page = $("#zzzPage");
    if (page) page.classList.remove("hidden");
    const btn = $("#btnZzz");
    if (btn) btn.classList.add("active");
    window.scrollTo(0, 0);
    try { history.replaceState(null, "", location.pathname + location.search + "#zzz"); } catch (e) { }
    if (window.ShiyinZZZ && window.ShiyinZZZ.onOpen) window.ShiyinZZZ.onOpen();
  }

  function closeZzz() {
    if (!zzzOpen) return;
    zzzOpen = false;
    document.body.classList.remove("view-zzz");
    const page = $("#zzzPage");
    if (page) page.classList.add("hidden");
    const btn = $("#btnZzz");
    if (btn) btn.classList.remove("active");
    if (window.ShiyinZZZ && window.ShiyinZZZ.onClose) window.ShiyinZZZ.onClose();
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { }
    window.scrollTo(0, _zzzScrollY);
  }

  function renderStatsPage() {
    if (!statsOpen) return;
    renderStatsKpis();
    renderChart();
    renderHeat();
    renderInsights();
    renderDayList();
    // 排行榜是独立模块: 页面级编排里各渲染各的, 数据互不引用
    renderRank();
  }

  function renderStatsKpis() {
    const L = MY.listened;
    const entries = dayEntries();
    const today = todayKey();
    const todaySec = (L.days || {})[today] || 0;
    const total = Math.max(0, Number(L.total) || 0);
    const daySum = entries.reduce((s, x) => s + x[1], 0);
    const best = entries.reduce((a, b) => (b[1] > a[1] ? b : a), ["", 0]);

    // 今日目标环
    const pct = Math.min(1, todaySec / STATS_GOAL);
    const deg = (pct * 360).toFixed(1);
    const ring = $("#statsRing");
    if (ring) {
      ring.style.background =
        `conic-gradient(var(--accent) 0deg, var(--accent-2) ${deg}deg, var(--ring-track, rgba(128,128,140,.18)) ${deg}deg)`;
    }
    setText("#ringToday", fmtHm(todaySec));
    setText("#ringGoal", pct >= 1 ? "今日目标达成" : `目标 1 小时 · ${Math.round(pct * 100)}%`);
    setText("#statsHeroSub", entries.length
      ? `从 ${dayLabel(entries[0][0])} 开始，已经陪你走过 ${entries.length} 个有音乐的日子。按天记录真实播放的每一秒。`
      : "按天记录你真实听过的每一秒。暂停、拖动、切到后台都不算数。");

    const cards = [
      ["k1", "◷", "累计听歌", fmtListen(total), entries.length ? `自 ${dayLabel(entries[0][0])} 起` : "还没有记录", "kpiTotal"],
      ["k2", "♫", "今日听歌", fmtListen(todaySec), pct >= 1 ? "今天的目标已经达成" : `距离 1 小时还差 ${fmtHm(STATS_GOAL - todaySec)}`, "kpiToday"],
      ["k3", "◉", "听歌天数", `${entries.length} 天`, `共播放 ${L.plays || 0} 次`, "kpiDays"],
      ["k4", "✦", "日均时长", fmtHm(entries.length ? daySum / entries.length : 0), best[1] ? `最长一天 ${fmtHm(best[1])}` : "从今天开始记录", "kpiAvg"],
    ];
    $("#statKpis").innerHTML = cards.map((c) => `
      <div class="kpi ${c[0]}">
        <div class="kpi-top"><span class="kpi-ico">${c[1]}</span>${c[2]}</div>
        <b id="${c[5]}">${c[3]}</b><small>${c[4]}</small>
      </div>`).join("");
  }

  function chartLabel(k, i, n) {
    const d = parseDay(k);
    if (statsRange === "all") {
      if (i === n - 1 || d.getDate() === 1) return d.getDate() === 1 ? `${d.getMonth() + 1}月` : `${d.getMonth() + 1}/${d.getDate()}`;
      return "";
    }
    const every = statsRange === "7" ? 1 : statsRange === "30" ? 5 : 14;
    return (i === n - 1 || i % every === 0) ? `${d.getMonth() + 1}/${d.getDate()}` : "";
  }

  function renderChart() {
    const dates = statsDates();
    const days = MY.listened.days || {};
    const today = todayKey();
    const vals = dates.map((k) => Math.max(0, Number(days[k]) || 0));
    const top = niceTop(Math.max(1, ...vals));
    const sum = vals.reduce((a, b) => a + b, 0);
    const active = vals.filter((v) => v > 0).length;
    const n = dates.length;

    $("#chartY").innerHTML = `<span>${fmtHm(top)}</span><span>${fmtHm(top / 2)}</span><span>0</span>`;
    const bars = $("#chartBars");
    bars.dataset.top = top;
    bars.className = "chart-bars" + (n > 60 ? " denser" : n > 20 ? " dense" : "");
    bars.innerHTML = dates.map((k, i) => {
      const v = vals[i];
      const h = Math.max(2.6, (v / top) * 100);
      const label = chartLabel(k, i, n);
      return `<div class="bar-col${v > 0 ? "" : " empty"}${k === today ? " today" : ""}"
                   data-day="${k}" data-sec="${v}" title="${dayLabel(k)} · ${v > 0 ? fmtListen(v) : "没听歌"}">
                <div class="bar" style="height:${h.toFixed(2)}%"></div>
                ${label ? `<span class="bar-x">${label}</span>` : ""}
              </div>`;
    }).join("");
    const rangeTxt = statsRange === "all" ? `全部 ${n} 天` : `近 ${n} 天`;
    setText("#chartSub", `${rangeTxt} · 共 ${fmtHm(sum)}` +
      (active ? ` · ${active} 天有记录 · 有听歌的日子日均 ${fmtHm(sum / active)}` : " · 这段时间还没有听歌记录"));
    resetChartInfo();
  }

  function resetChartInfo() {
    const el = $("#chartInfo");
    if (el) el.innerHTML = `<span class="ci-dot"></span>把鼠标移到柱子上，看看那一天的详情`;
  }

  function renderHeat() {
    const days = MY.listened.days || {};
    const today = todayKey();
    const monday = shiftDay(today, -((parseDay(today).getDay() + 6) % 7));
    const start = shiftDay(monday, -25 * 7);
    const weeks = 26;
    let cells = "";
    let months = "";
    let lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      const wk = shiftDay(start, w * 7);
      const m = parseDay(wk).getMonth() + 1;
      if (m !== lastMonth) {
        months += `<span style="left:${(w / weeks * 100).toFixed(2)}%">${m}月</span>`;
        lastMonth = m;
      }
      for (let d = 0; d < 7; d++) {
        const k = shiftDay(wk, d);
        const v = Math.max(0, Number(days[k]) || 0);
        const future = k > today;
        let lv = 0;
        if (v >= 3600) lv = 4;
        else if (v >= 1800) lv = 3;
        else if (v >= 600) lv = 2;
        else if (v > 0) lv = 1;
        const tip = future ? "" : `${dayLabel(k)} ${weekOf(k)} · ${v > 0 ? fmtListen(v) : "没听歌"}`;
        cells += `<i class="hl l${lv}${future ? " future" : ""}" title="${esc(tip)}"></i>`;
      }
    }
    $("#heatMonths").innerHTML = months;
    $("#heatGrid").innerHTML = cells;
  }

  function renderInsights() {
    const L = MY.listened;
    const entries = dayEntries();
    const days = L.days || {};
    const today = todayKey();
    const total = Math.max(0, Number(L.total) || 0);
    const daySum = entries.reduce((s, x) => s + x[1], 0);
    const box = $("#statInsights");
    if (!entries.length) {
      box.innerHTML = `<div class="stats-empty"><div class="se-ico">♪</div>
        <b>还没有按天的记录</b><p>去放一首歌吧，这里会慢慢长出你的听歌轨迹。</p></div>`;
      return;
    }
    const best = entries.reduce((a, b) => (b[1] > a[1] ? b : a), ["", 0]);
    let last7 = 0, last7Days = 0;
    for (let i = 0; i < 7; i++) {
      const v = Number(days[shiftDay(today, -i)]) || 0;
      if (v > 0) { last7 += v; last7Days++; }
    }
    let streak = 0, k = (Number(days[today]) || 0) > 0 ? today : shiftDay(today, -1);
    while ((Number(days[k]) || 0) > 0 && streak < 400) { streak++; k = shiftDay(k, -1); }
    const prefix = today.slice(0, 7);
    let monthSum = 0, monthDays = 0;
    entries.forEach((x) => { if (x[0].slice(0, 7) === prefix) { monthSum += x[1]; monthDays++; } });
    const items = [
      ["★", "听得最久的一天", fmtHm(best[1]), `${dayLabel(best[0])} ${weekOf(best[0])}`],
      ["▤", "最近 7 天", fmtHm(last7), `${last7Days} 天有记录`],
      ["◉", "连续听歌", streak + " 天", streak ? "保持住这个节奏" : "今天开一首就重新起算"],
      ["✦", "本月合计", fmtHm(monthSum), `${+prefix.slice(5)} 月 ${monthDays} 天有记录`],
    ];
    if (total > daySum + 60) {
      items.push(["◷", "早期累计", fmtHm(total - daySum), "按天记录启用之前的历史时长"]);
    }
    box.innerHTML = items.map((it) => `
      <div class="ins-item">
        <span class="ins-ico">${it[0]}</span>
        <div class="ins-txt"><b>${it[1]}</b><span>${it[3]}</span></div>
        <span class="ins-val">${it[2]}</span>
      </div>`).join("");
  }

  function renderDayList() {
    const entries = dayEntries().reverse();
    const today = todayKey();
    const total = Math.max(0, Number(MY.listened.total) || 0);
    const bestKey = entries.length ? entries.reduce((a, b) => (b[1] > a[1] ? b : a))[0] : "";
    const maxDay = entries.length ? Math.max(...entries.map((x) => x[1])) : 1;
    const shown = statsShowAllDays ? entries : entries.slice(0, 12);
    const more = $("#statDaysMore");
    more.classList.toggle("hidden", entries.length <= 12);
    more.textContent = statsShowAllDays ? "收起" : "展开全部";
    setText("#daysSub", entries.length
      ? `共 ${entries.length} 天有记录 · 当前显示最近 ${shown.length} 天`
      : "还没有按天的记录");

    if (!entries.length) {
      $("#statDayList").innerHTML = `<div class="stats-empty"><div class="se-ico">♪</div>
        <b>还没有按天的记录</b><p>播放一首歌就会开始记录。累计时长仍会显示在上方。</p></div>`;
      return;
    }
    $("#statDayList").innerHTML = shown.map((x) => {
      const [k, v] = x;
      const w = Math.max(2, (v / maxDay) * 100);
      const tag = k === today ? `<i class="day-tag">今天</i>`
        : (k === bestKey ? `<i class="day-tag best">最长</i>` : "");
      return `<div class="day-row${k === today ? " today" : ""}" data-day="${k}">
        <div class="day-date">${dayLabel(k)} <span>${weekOf(k)}</span>${tag}</div>
        <div class="day-bar"><i style="width:${w.toFixed(1)}%"></i></div>
        <div class="day-dur">${fmtHm(v)}</div>
        <div class="day-pct">${total ? (v / total * 100).toFixed(1) : "0.0"}%</div>
      </div>`;
    }).join("");
  }

  /** 播放中每 1.5 秒轻量刷新一次, 不重绘整页(免得打断鼠标悬停) */
  function refreshStatsLive() {
    if (!statsOpen) return;
    const now = Date.now();
    if (now - _statsLiveTs < 1500) return;
    _statsLiveTs = now;
    const L = MY.listened;
    const today = todayKey();
    const sec = (L.days || {})[today] || 0;
    const entries = dayEntries();
    const daySum = entries.reduce((s, x) => s + x[1], 0);
    setText("#kpiTotal", fmtListen(L.total || 0));
    setText("#kpiToday", fmtListen(sec));
    setText("#kpiDays", `${entries.length} 天`);
    setText("#kpiAvg", fmtHm(entries.length ? daySum / entries.length : 0));
    setText("#ringToday", fmtHm(sec));
    const pct = Math.min(1, sec / STATS_GOAL);
    const deg = (pct * 360).toFixed(1);
    setText("#ringGoal", pct >= 1 ? "今日目标达成" : `目标 1 小时 · ${Math.round(pct * 100)}%`);
    const ring = $("#statsRing");
    if (ring) ring.style.background =
      `conic-gradient(var(--accent) 0deg, var(--accent-2) ${deg}deg, var(--ring-track, rgba(128,128,140,.18)) ${deg}deg)`;

    const bars = $("#chartBars");
    const top = Number(bars.dataset.top) || 3600;
    if (sec > top) { renderChart(); renderInsights(); renderDayList(); renderHeat(); return; }
    const col = $(".bar-col.today", bars);
    if (col) {
      col.dataset.sec = sec;
      col.classList.toggle("empty", !(sec > 0));
      col.title = `${dayLabel(today)} · ${sec > 0 ? fmtListen(sec) : "没听歌"}`;
      const bar = $(".bar", col);
      if (bar) bar.style.height = Math.max(2.6, sec / top * 100).toFixed(2) + "%";
    }
    const row = $(`.day-row.today`, $("#statDayList"));
    if (row) {
      const dur = $(".day-dur", row), pctEl = $(".day-pct", row);
      if (dur) dur.textContent = fmtHm(sec);
      if (pctEl) pctEl.textContent = L.total ? (sec / L.total * 100).toFixed(1) + "%" : "0.0%";
    } else if (entries.length) {
      // 今天第一次开听: 需要插入新的一天, 完整重绘一次
      renderStatsPage();
    }
  }

  /* ---- 统计页交互 ---- */
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-open-stats]")) {
      e.preventDefault(); e.stopPropagation(); openStats(); return;
    }
    if (e.target.closest("#statsBack")) { closeStats(); return; }
    // 排行榜: 范围切换 / 点歌播放 / 空态返回, 都只影响排行榜自己
    const rkRange = e.target.closest("#rankRange [data-range]");
    if (rkRange) {
      rankRange = rkRange.dataset.range;
      $$("#rankRange button").forEach((b) => b.classList.toggle("active", b === rkRange));
      renderRank();
      return;
    }
    if (e.target.closest("#statsPage [data-rank-go]")) { closeStats(); return; }
    const rkPlay = e.target.closest("#statsPage [data-rank-play]");
    if (rkPlay) { playRankSong(rkPlay.dataset.rankPlay); return; }
    const range = e.target.closest("#statRange [data-range]");
    if (range) {
      statsRange = range.dataset.range;
      $$("#statRange button").forEach((b) => b.classList.toggle("active", b === range));
      renderChart();
      return;
    }
    if (e.target.closest("#statDaysMore")) {
      statsShowAllDays = !statsShowAllDays;
      renderDayList();
      return;
    }
  });
  // 键盘可达: 胶囊聚焦后回车/空格进入; Esc 按层依次关闭弹层/抽屉/独立页
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#coverMask").classList.contains("hidden")) { closeCoverPicker(); return; }
    if (e.key === "Escape" && !$("#modalMask").classList.contains("hidden")) { closeModal(); return; }
    if (e.key === "Escape" && $("#libPop") && !$("#libPop").classList.contains("hidden")) { closeLibPop(); return; }
    if (e.key === "Escape" && themeOpen) { toggleThemePop(false); return; }
    if (e.key === "Escape" && skinOpen) { toggleSkinPop(false); return; }
    if (e.key === "Escape" && $("#settingsPanel") && $("#settingsPanel").classList.contains("open")) { $("#settingsPanel").classList.remove("open"); return; }
    if (e.key === "Escape" && $("#queueDrawer") && $("#queueDrawer").classList.contains("open")) { openQueue(false); return; }
    if (zzzOpen && window.ShiyinZZZ && window.ShiyinZZZ.handleKeydown && window.ShiyinZZZ.handleKeydown(e)) return;
    if (e.key === "Escape" && nowOpen) { closeNow(); return; }
    if (e.key === "Escape" && zzzOpen) { closeZzz(); return; }
    if (e.key === "Escape" && detailOpen) { closeDetail(); return; }
    if (e.key === "Escape" && statsOpen) { closeStats(); return; }
    // 唱片机/绝区零页内按 / 想搜歌时先退出(排除正在输入或 ZZZ 弹窗打开的情况)
    const tag = (e.target && e.target.tagName || "").toLowerCase();
    const typing = tag === "input" || tag === "textarea" || tag === "select";
    if (e.key === "/" && !typing && nowOpen) closeNow();
    if (e.key === "/" && !typing && zzzOpen && !(window.ShiyinZZZ && window.ShiyinZZZ.hasModalOpen && window.ShiyinZZZ.hasModalOpen())) closeZzz();
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("[data-open-stats]")) {
      e.preventDefault(); e.stopImmediatePropagation(); openStats();
    }
  });
  // 统计页/绝区零页里点搜索框 = 想回音乐库找歌, 顺手切回去
  document.addEventListener("focusin", (e) => {
    if (!e.target || e.target.id !== "search") return;
    if (themeOpen) toggleThemePop(false);
    if (nowOpen) closeNow();
    if (zzzOpen) closeZzz();
    if (statsOpen) closeStats();
    // 在歌单/歌库/歌手详情页里点搜索框 = 想找新歌, 先回主页; 输入后自然进搜索详情页
    if (detailOpen && detailState.type !== "search") closeDetail();
  });
  // 顶栏「绝区零」按钮 & 页内返回 & 品牌 logo 回首页
  const btnZzzEl = $("#btnZzz");
  if (btnZzzEl) btnZzzEl.addEventListener("click", () => { if (zzzOpen) closeZzz(); else openZzz(); });
  const zzzBackEl = $("#zzzBack");
  if (zzzBackEl) zzzBackEl.addEventListener("click", closeZzz);
  const brandHomeEl = $("#brandHome");
  if (brandHomeEl) {
    const goHome = () => {
      if (nowOpen) closeNow();
      if (zzzOpen) closeZzz();
      if (detailOpen) closeDetail();
      if (statsOpen) closeStats();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    brandHomeEl.addEventListener("click", goHome);
    brandHomeEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopImmediatePropagation(); goHome(); }
    });
  }
  $("#chartBars").addEventListener("mouseover", (e) => {
    const col = e.target.closest(".bar-col");
    if (!col) return;
    const k = col.dataset.day, v = Number(col.dataset.sec) || 0;
    $("#chartInfo").innerHTML = `<span class="ci-dot"></span><b>${dayLabel(k)} ${weekOf(k)}</b>` +
      ` · ${v > 0 ? `听了 <b>${fmtListen(v)}</b>` : "这天没有听歌"}${k === todayKey() ? " · 今天" : ""}`;
  });
  $("#chartBars").addEventListener("mouseleave", resetChartInfo);

  /* ============================================================
     歌曲播放次数排行榜 —— 统计页里的独立模块
     数据源只有 MY.songPlays + SONG_BY_FILE, 一行都不读 MY.listened;
     时长统计的计算与实时刷新也不会触发这里, 两边互不依赖。
     ============================================================ */
  let rankRange = "10";                 // 10 / 20 / all
  const RANK_MEDALS = ["NO.1", "NO.2", "NO.3"];
  const RANK_POD_CLASS = ["rk-gold", "rk-silver", "rk-bronze"];

  /** 每首歌真正开始播放时记一次。playing 事件里用 rankCounted 拦住暂停后继续 */
  function bumpSongPlay() {
    const cur = state.queue[state.qIndex];
    if (!cur || !cur.f) return;
    const rec = MY.songPlays[cur.f] || { n: 0, last: 0 };
    rec.n = Math.min(999999, (Number(rec.n) || 0) + 1);
    rec.last = Date.now();
    MY.songPlays[cur.f] = rec;
    saveUser();                        // 共用同一个 userdata 文件, 但字段各自独立
    if (statsOpen) renderRank();       // 只重绘排行榜, 不碰时长统计的任何 DOM
  }

  /** 按次数降序; 同次数时最近播放的排前面。曲库里已找不到的记录不进榜 */
  function rankEntries() {
    const rows = [];
    let missing = 0, totalPlays = 0;
    Object.keys(MY.songPlays || {}).forEach((f) => {
      const rec = MY.songPlays[f];
      const n = Math.max(0, Math.floor(Number(rec && rec.n) || 0));
      if (!(n > 0)) return;
      totalPlays += n;
      const s = SONG_BY_FILE.get(f);
      if (!s) { missing++; return; }
      rows.push({ f, n, last: Math.max(0, Number(rec.last) || 0), s });
    });
    rows.sort((a, b) => b.n - a.n || b.last - a.last || (a.f < b.f ? -1 : 1));
    return { rows, missing, totalPlays };
  }

  function rankCover(s, cls) {
    return `<span class="${cls}">${coverOf(s) || "♪"}</span>`;
  }

  function renderRank() {
    const podium = $("#rankPodium"), list = $("#rankList");
    if (!podium || !list) return;

    const { rows, missing, totalPlays } = rankEntries();
    const all = rows.length;
    const cap = rankRange === "all" ? all : rankRange === "20" ? 20 : 10;
    const shown = rows.slice(0, cap);
    const head = shown.slice(0, 3);
    const rest = shown.slice(3);

    setText("#rankSub", all
      ? `共 ${all} 首歌被听过 · 累计 ${totalPlays} 次播放 · ${shown.length >= all ? "已列出全部" : `当前显示前 ${shown.length} 名`}`
      : "每首歌真正开始播放就会记一次，按次数从高到低排列");

    // 空态: 旧数据里没有 songPlays 字段时走这里, 不报错也不影响上方的时长统计
    if (!all) {
      podium.innerHTML = "";
      list.innerHTML = `<div class="stats-empty">
        <div class="se-ico">♛</div>
        <b>还没有逐首歌的播放记录</b>
        <p>从现在起，每首歌开始播放就会记一次，暂停后继续不会重复计。<br>
           这里和上面的听歌时长各记各的、互不影响。</p>
        <p style="margin-top:12px"><button class="text-btn rank-go-btn" data-rank-go>去听一首歌 →</button></p>
      </div>`;
      return;
    }

    // 只有 1~2 首时也让领奖台铺满, 不留半边空白
    podium.style.gridTemplateColumns = `repeat(${head.length}, minmax(0,1fr))`;
    podium.innerHTML = head.map((r, i) => `
      <div class="rk-pod ${RANK_POD_CLASS[i]}" data-rank-play="${esc(r.f)}"
           title="点击播放《${esc(r.s.t)}》">
        ${rankCover(r.s, "rk-pod-cover")}
        <div class="rk-pod-info">
          <em class="rk-medal">${RANK_MEDALS[i]}</em>
          <b>${esc(r.s.t)}</b><span>${esc(r.s.a || "未知歌手")}</span>
        </div>
        <div class="rk-pod-count"><b>${r.n}</b><span>次播放</span></div>
      </div>`).join("");

    const topN = rows[0].n || 1;
    const bits = [];
    if (all > shown.length) bits.push(`还有 ${all - shown.length} 首没显示，点右上角切换范围`);
    if (missing > 0) bits.push(`另有 ${missing} 首记录对应的歌已不在曲库`);
    const foot = bits.length
      ? `<div class="rank-foot"><span>${esc(bits.join(" · "))}</span></div>` : "";

    list.innerHTML = rest.map((r, i) => {
      const w = Math.max(3, r.n / topN * 100);
      const sub = esc(r.s.a || "未知歌手") + (r.s.al ? " · " + esc(r.s.al) : "");
      return `<div class="rk-row" data-rank-play="${esc(r.f)}" title="点击播放《${esc(r.s.t)}》">
        <span class="rk-no">${i + 4}</span>
        ${rankCover(r.s, "rk-cover")}
        <span class="rk-name"><b>${esc(r.s.t)}</b><small>${sub}</small>
          <span class="rk-meter"><i style="width:${w.toFixed(1)}%"></i></span>
        </span>
        <span class="rk-times"><b>${r.n}</b> 次</span>
        <span class="rk-go">▶</span>
      </div>`;
    }).join("") + foot;
  }

  /** 排行榜里点歌: 用整张榜当队列, 从点的这首开始播 */
  function playRankSong(file) {
    const s = SONG_BY_FILE.get(file);
    if (!s) { toast("这首歌已不在曲库"); return; }
    const queue = rankEntries().rows.map((r) => r.s);
    if (startQueue(queue, s)) toast(`正在播放《${s.t}》`);
  }

  /* ============================================================
     正在播放 —— 点左下角封面进入的「唱片机 + 逐句歌词」界面
     歌词走 /api/lyrics(同名 LRC / 内嵌标签), 与统计、排行榜数据完全独立
     ============================================================ */
  const lyricCache = new Map();          // 文件名 -> {text, source}
  let nowOpen = false, nowTracked = "", lyricActive = -1, lyricReqSeq = 0;
  let lyricLines = [], lyricPlain = false, lyricSource = "none", _nowScrollY = 0;
  let lyUserScrollUntil = 0, lyScrollTimer = 0;   // 手动浏览歌词时暂时不让自动居中抢滚动

  /* ---- 唱片机皮肤: 5 套主题, 只改 #nowPage 的 CSS 变量令牌 ---- */
  const NOW_SKINS = [
    { id: "aurora",   name: "极光紫",   desc: "默认 · 淡紫晨光", sw: "linear-gradient(135deg,#c9b8ff,#f1e8ff 55%,#fbe7f1)" },
    { id: "sakura",   name: "樱花粉",   desc: "温柔蜜桃",       sw: "linear-gradient(135deg,#f58fb0,#ffd0de 55%,#fff0f3)" },
    { id: "mint",     name: "薄荷青",   desc: "清爽海盐",       sw: "linear-gradient(135deg,#3fae95,#a9e6d2 55%,#e9fbf5)" },
    { id: "midnight", name: "午夜黑胶", desc: "深色 · 霓虹紫",  sw: "linear-gradient(135deg,#171a35,#3a3f72 55%,#8b7bff)" },
    { id: "amber",    name: "琥珀木",   desc: "复古 · 暖棕金",  sw: "linear-gradient(135deg,#3a261a,#8a5a2c 55%,#e6b873)" },
  ];
  const SKIN_KEY = "shiyin.nowSkin";
  let nowSkin = "aurora", skinOpen = false, skinTouched = false;

  function renderSkinList() {
    const box = $("#skinList");
    if (!box) return;
    box.innerHTML = NOW_SKINS.map((s) => `
      <button class="skin-item ${s.id === nowSkin ? "on" : ""}" data-skin="${s.id}" type="button">
        <span class="skin-dot" style="background:${s.sw}"></span>
        <span class="skin-txt"><b class="skin-name">${s.name}</b><small class="skin-desc">${s.desc}</small></span>
        <span class="skin-check">✓</span>
      </button>`).join("");
    const c = $("#skinPopCount");
    if (c) c.textContent = NOW_SKINS.length + " 款";
  }

  function setNowSkin(id, opts) {
    opts = opts || {};
    const skin = NOW_SKINS.find((s) => s.id === id) || NOW_SKINS[0];
    nowSkin = skin.id;
    const page = $("#nowPage");
    if (page) page.dataset.skin = skin.id;
    syncTitlebar();
    renderSkinList();
    const btn = $("#nowSkinBtn");
    if (btn) btn.title = `唱片机皮肤 · ${skin.name}`;
    if (opts.persist) {
      skinTouched = true;
      try { localStorage.setItem(SKIN_KEY, skin.id); } catch (err) { }
      // WebView2 每次启动是新会话, localStorage 不可靠, 桌面版同时写进 config.json
      try {
        const api = window.pywebview && window.pywebview.api;
        if (api && api.set_pref) api.set_pref("nowSkin", skin.id).catch(() => { });
      } catch (err) { }
    }
    return skin.id;
  }

  function toggleSkinPop(force) {
    const pop = $("#skinPop");
    if (!pop) return;
    skinOpen = typeof force === "boolean" ? force : !skinOpen;
    pop.classList.toggle("hidden", !skinOpen);
    const btn = $("#nowSkinBtn");
    if (btn) btn.classList.toggle("on", skinOpen);
  }

  $("#nowSkinBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    toggleSkinPop();
  });
  $("#skinList").addEventListener("click", (e) => {
    const it = e.target.closest("[data-skin]");
    if (!it) return;
    const id = setNowSkin(it.dataset.skin, { persist: true });
    toggleSkinPop(false);
    const skin = NOW_SKINS.find((s) => s.id === id);
    toast(`已切换「${skin ? skin.name : id}」皮肤`);
  });
  document.addEventListener("click", (e) => {
    if (!skinOpen) return;
    if (e.target.closest("#skinPop") || e.target.closest("#nowSkinBtn")) return;
    toggleSkinPop(false);
  });

  // 皮肤偏好: 网页版读 localStorage, 桌面版以 config.json 为准
  (function initNowSkin() {
    let saved = "aurora";
    try {
      const v = localStorage.getItem(SKIN_KEY);
      if (NOW_SKINS.some((s) => s.id === v)) saved = v;
    } catch (err) { }
    setNowSkin(saved, {});
    if (!window.__DESKTOP__) return;
    const pull = () => {
      try {
        const api = window.pywebview && window.pywebview.api;
        if (!api || !api.get_prefs) return;
        api.get_prefs().then((res) => {
          if (skinTouched) return;
          const v = res && res.prefs ? res.prefs.nowSkin : null;
          if (typeof v === "string" && NOW_SKINS.some((s) => s.id === v)) setNowSkin(v, {});
        }).catch(() => { });
      } catch (err) { }
    };
    if (window.pywebview && window.pywebview.api) pull();
    else window.addEventListener("pywebviewready", pull, { once: true });
  })();

  /* ============================================================
     主界面皮肤 —— 顶栏「皮肤」按钮
     classic / rose / night 只换配色变量; desktop 是「透见桌面」:
     由 /api/wallpaper 取当前 Windows 壁纸铺满窗口, 卡片全部玻璃化,
     看起来就是桌面透过来了。与唱片机皮肤(nowSkin)完全独立:
     一个管 html[data-theme], 一个管 #nowPage[data-skin]。
     ============================================================ */
  const THEMES = [
    { id: "classic", name: "宣纸素雅", desc: "默认 · 画廊宣纸与墨金",   sw: "linear-gradient(135deg,#faf7f2,#efe8dc 55%,#b8843f)" },
    { id: "rose",    name: "绯樱丝绒", desc: "暖调 · 丝绒玫瑰与勃艮第", sw: "linear-gradient(135deg,#fff6f5,#f4dde1 55%,#9e3b56)" },
    { id: "night",   name: "黑曜鎏金", desc: "深色 · 哑光黑曜与香槟金", sw: "linear-gradient(135deg,#090a0f,#181c26 55%,#dfb870)" },
    { id: "desktop", name: "澄境玻璃", desc: "透明 · 液态玻璃映壁纸",   sw: "linear-gradient(135deg,#182236,#6d85a6 48%,#e5c17b)" },
  ];
  const THEME_KEY = "shiyin.theme", GLASS_KEY = "shiyin.themeGlass";
  let theme = "classic", themeOpen = false, themeTouched = false, glass = 62;
  let wallTimer = 0, wallId = "", wallUrl = "", wallBusy = false, wallDark = false;

  function renderThemeList() {
    const box = $("#themeList");
    if (!box) return;
    box.innerHTML = THEMES.map((t) => `
      <button class="theme-item ${t.id === theme ? "on" : ""}" data-theme="${t.id}" type="button">
        <span class="theme-dot" style="background:${t.sw}"></span>
        <span class="theme-txt"><b>${t.name}</b><small>${t.desc}</small></span>
        <span class="theme-check">✓</span>
      </button>`).join("");
    const c = $("#themePopCount");
    if (c) c.textContent = THEMES.length + " 款";
  }

  function setWallHint(text) {
    const el = $("#themeWallHint");
    if (el) el.textContent = text;
  }
  function wallOkHint() {
    return wallDark
      ? "已同步当前桌面壁纸 · 深色壁纸自动换成浅色文字"
      : "已同步当前桌面壁纸 · 换壁纸会自动更新";
  }

  /** 让 Windows 画的那条系统标题栏跟着当前页面配色走。
      只从 DOM/CSS 变量取值, 不引用后面才声明的状态变量(避开顶层初始化的 TDZ)。
      浅色主题传空颜色 = 恢复系统默认白标题栏; 深色唱片机/主题传具体颜色 + 浅色文字。 */
  function syncTitlebar() {
    if (!window.__DESKTOP__) return;
    try {
      const api = window.pywebview && window.pywebview.api;
      if (!api || !api.set_titlebar_color) return;
      const page = $("#nowPage");
      const onNow = !!(page && !page.classList.contains("hidden"));
      const cs = getComputedStyle(onNow ? page : document.documentElement);
      const bg = (cs.getPropertyValue(onNow ? "--np-titlebar" : "--ui-titlebar") || "").trim();
      const fg = (cs.getPropertyValue(onNow ? "--np-titlebar-fg" : "--ui-titlebar-fg") || "").trim();
      api.set_titlebar_color(bg, fg).catch(() => { });
    } catch (err) { }
  }

  /** 玻璃浓度: 越大卡片越实、越清晰; 越小越能透出壁纸 */
  function applyGlass(v, persist) {
    v = Math.max(20, Math.min(95, Math.round(Number(v) || 62)));
    glass = v;
    const root = document.documentElement, a = v / 100;
    root.style.setProperty("--glass", a.toFixed(2));
    root.style.setProperty("--glass-2", (a * 0.72).toFixed(2));
    root.style.setProperty("--glass-blur", (3 + v * 0.13).toFixed(0) + "px");
    // 深色壁纸上盖一层深色薄雾才托得住浅色文字, 浅色壁纸则盖白雾
    root.style.setProperty("--wall-tint",
      (wallDark ? 0.04 + (1 - a) * 0.26 : 0.02 + (1 - a) * 0.20).toFixed(2));
    const r = $("#themeGlassRange"), lab = $("#themeGlassVal");
    if (r) r.value = String(v);
    if (lab) lab.textContent = v + "%";
    if (persist) {
      themeTouched = true;
      try { localStorage.setItem(GLASS_KEY, String(v)); } catch (err) { }
      try {
        const api = window.pywebview && window.pywebview.api;
        if (api && api.set_pref) api.set_pref("themeGlass", v).catch(() => { });
      } catch (err) { }
    }
    return v;
  }

  /** 把壁纸缩到 40×24 采样: 平均亮度决定文字深浅, 平均色拿去染系统标题栏 */
  function detectWallTone(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = 40; c.height = 24;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, c.width, c.height);
          const d = ctx.getImageData(0, 0, c.width, c.height).data;
          let sr = 0, sg = 0, sb = 0, sl = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) {
            sr += d[i]; sg += d[i + 1]; sb += d[i + 2];
            sl += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
            n++;
          }
          const hex = "#" + [sr / n, sg / n, sb / n]
            .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
            .join("");
          resolve({ dark: sl / n < 118, color: hex });
        } catch (err) { resolve({ dark: false, color: "#dfe3ee" }); }
      };
      img.onerror = () => reject(new Error("wallpaper decode failed"));
      img.src = url;
    });
  }

  /** 只在「透见桌面」时拉壁纸; 平时轮询一个几百字节的版本号, 换了才下载图片 */
  async function refreshWallpaper(force) {
    if (wallBusy || theme !== "desktop") return;
    wallBusy = true;
    const root = document.documentElement;
    const clearWall = () => {
      if (wallUrl) { try { URL.revokeObjectURL(wallUrl); } catch (err) { } wallUrl = ""; }
      root.style.removeProperty("--wall-url");
      root.style.setProperty("--wall-titlebar", "#dfe3ee");
      root.style.setProperty("--wall-titlebar-fg", "#171a2b");
      root.classList.remove("wall-ready");
      root.classList.add("wall-solid");
      root.classList.remove("wall-dark");
      wallDark = false;
      applyGlass(glass, false);
      wallId = "";
      syncTitlebar();
    };
    try {
      const vr = await fetch("/api/wallpaper/version", { cache: "no-store" });
      if (!vr.ok) throw new Error("version " + vr.status);
      const v = await vr.json();
      if (v && v.color) root.style.setProperty("--wall-color", v.color);
      if (!v || !v.ok) {
        clearWall();
        setWallHint(v && v.desktop
          ? "当前是纯色桌面，已取用同一底色"
          : "没能读到桌面壁纸，显示的是半透明玻璃背景");
        return;
      }
      if (!force && v.id && v.id === wallId && wallUrl) {
        setWallHint(wallOkHint());
        return;
      }
      const r = await fetch("/api/wallpaper?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) throw new Error("image " + r.status);
      const blob = await r.blob();
      if (!blob || !blob.size) throw new Error("empty image");
      const url = URL.createObjectURL(blob), old = wallUrl;
      wallUrl = url;
      root.style.setProperty("--wall-url", `url("${url}")`);
      root.classList.add("wall-ready");
      root.classList.remove("wall-solid");
      wallId = v.id || "";
      if (old) setTimeout(() => { try { URL.revokeObjectURL(old); } catch (err) { } }, 1200);
      // 壁纸明暗决定文字深浅: 深色星空壁纸配深色字会糊成一片
      let tone = { dark: false, color: "#dfe3ee" };
      try { tone = await detectWallTone(url); } catch (err) { }
      wallDark = !!tone.dark;
      root.style.setProperty("--wall-titlebar", tone.color || "#dfe3ee");
      root.style.setProperty("--wall-titlebar-fg", wallDark ? "#f2f5ff" : "#171a2b");
      root.classList.toggle("wall-dark", wallDark);
      applyGlass(glass, false);
      setWallHint(wallOkHint());
      syncTitlebar();
    } catch (err) {
      clearWall();
      setWallHint("用桌面版或「启动音乐库」打开的网页版，可自动同步电脑壁纸");
    } finally {
      wallBusy = false;
    }
  }

  function startWallWatch() {
    if (wallTimer) return;
    wallTimer = setInterval(() => {
      if (!document.hidden && theme === "desktop") refreshWallpaper(false);
    }, 30000);
  }
  function stopWallWatch() {
    if (wallTimer) { clearInterval(wallTimer); wallTimer = 0; }
  }

  function setTheme(id, opts) {
    opts = opts || {};
    const t = THEMES.find((x) => x.id === id) || THEMES[0];
    theme = t.id;
    document.documentElement.dataset.theme = t.id;
    syncTitlebar();
    renderThemeList();
    const btn = $("#btnTheme");
    if (btn) btn.title = `主界面皮肤 · ${t.name}`;
    const gb = $("#themeGlass");
    if (gb) gb.classList.toggle("hidden", t.id !== "desktop");
    if (t.id === "desktop") { refreshWallpaper(false); startWallWatch(); }
    else stopWallWatch();
    if (opts.persist) {
      themeTouched = true;
      try { localStorage.setItem(THEME_KEY, t.id); } catch (err) { }
      try {
        const api = window.pywebview && window.pywebview.api;
        if (api && api.set_pref) api.set_pref("theme", t.id).catch(() => { });
      } catch (err) { }
    }
    return t.id;
  }

  function toggleThemePop(force) {
    const pop = $("#themePop");
    if (!pop) return;
    themeOpen = typeof force === "boolean" ? force : !themeOpen;
    pop.classList.toggle("hidden", !themeOpen);
    const btn = $("#btnTheme");
    if (btn) {
      btn.classList.toggle("on", themeOpen);
      btn.setAttribute("aria-expanded", String(themeOpen));
    }
    if (themeOpen && theme === "desktop") refreshWallpaper(false);
  }

  $("#btnTheme").addEventListener("click", (e) => {
    e.stopPropagation();
    toggleThemePop();
  });
  $("#themeList").addEventListener("click", (e) => {
    const it = e.target.closest("[data-theme]");
    if (!it) return;
    const id = setTheme(it.dataset.theme, { persist: true });
    toggleThemePop(false);
    const t = THEMES.find((x) => x.id === id);
    toast(`已切换「${t ? t.name : id}」皮肤`);
  });
  $("#themeGlassRange").addEventListener("input", (e) => applyGlass(e.target.value, false));
  $("#themeGlassRange").addEventListener("change", (e) => applyGlass(e.target.value, true));
  document.addEventListener("click", (e) => {
    if (!themeOpen) return;
    if (e.target.closest("#themePop") || e.target.closest("#btnTheme")) return;
    toggleThemePop(false);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && theme === "desktop") refreshWallpaper(false);
  });

  // 皮肤偏好: 网页版读 localStorage, 桌面版以 config.json 为准
  (function initTheme() {
    let saved = "classic", g = 62;
    try {
      const v = localStorage.getItem(THEME_KEY);
      if (THEMES.some((x) => x.id === v)) saved = v;
      const gv = Number(localStorage.getItem(GLASS_KEY));
      if (gv >= 20 && gv <= 95) g = gv;
    } catch (err) { }
    applyGlass(g, false);
    setTheme(saved, {});
    if (!window.__DESKTOP__) return;
    const pull = () => {
      try {
        const api = window.pywebview && window.pywebview.api;
        if (!api || !api.get_prefs) return;
        api.get_prefs().then((res) => {
          if (themeTouched) return;
          const p = res && res.prefs ? res.prefs : {};
          if (typeof p.theme === "string" && THEMES.some((x) => x.id === p.theme)) setTheme(p.theme, {});
          const gv = Number(p.themeGlass);
          if (gv >= 20 && gv <= 95) applyGlass(gv, false);
        }).catch(() => { });
      } catch (err) { }
    };
    if (window.pywebview && window.pywebview.api) pull();
    else window.addEventListener("pywebviewready", pull, { once: true });
  })();

  // 桌面接口是异步注入的: 就绪后按当前页面再把系统标题栏染一次
  if (window.__DESKTOP__) {
    if (window.pywebview && window.pywebview.api) syncTitlebar();
    else window.addEventListener("pywebviewready", syncTitlebar, { once: true });
  }

  const nowCur = () => state.queue[state.qIndex] || null;
  const rateText = (r) => (Number.isInteger(r) ? r.toFixed(1) : String(r)) + "×";

  /** LRC 时间轴解析: 支持一行多时间标签、[offset:]、GBK 已由后端转成 UTF-8 */
  function parseLyrics(text) {
    const out = [];
    let offset = 0;
    const om = /\[offset:\s*(-?\d+)\s*\]/i.exec(text);
    if (om) offset = (parseInt(om[1], 10) || 0) / 1000;
    const tag = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    String(text).split(/\r?\n/).forEach((raw) => {
      const line = String(raw).trim();
      if (!line) return;
      tag.lastIndex = 0;
      const hits = [...line.matchAll(tag)];
      if (!hits.length) return;                       // [ti:] [ar:] 等元数据行丢掉
      const body = line.replace(tag, "").replace(/\[[^\]]*\]/g, "").trim();
      hits.forEach((m) => {
        const frac = m[3] ? Number("0." + m[3]) : 0;
        out.push({ t: Math.max(0, Number(m[1]) * 60 + Number(m[2]) + frac + offset), text: body });
      });
    });
    out.sort((a, b) => a.t - b.t);
    return out;
  }

  /** 空态: 没歌词 / 没播放 / 正在找词。顺便把真实歌曲信息摆成小标签, 不留大片空白 */
  function showLyricEmpty(title, desc, withInfo) {
    const s = nowCur();
    $("#leTitle").textContent = title;
    $("#leDesc").textContent = desc;
    const box = $("#leInfo");
    if (withInfo && s) {
      const bits = [];
      if (s.al) bits.push("专辑 · " + s.al);
      if (s.m) bits.push(s.m);
      if (s.g) bits.push(s.g);
      (s.tg || []).slice(0, 2).forEach((t) => bits.push(t));
      if (s.d) bits.push("时长 " + fmtTime(s.d));
      if (s.fmt) bits.push(String(s.fmt).toUpperCase());
      box.innerHTML = bits.slice(0, 7).map((x) => `<span>${esc(x)}</span>`).join("");
    } else box.innerHTML = "";
    $("#lyricsEmpty").classList.remove("hidden");
    $("#lyricsScroll").innerHTML = "";
    $("#lyricsScroll").style.transform = "translateY(0px)";
    $("#lyricsWrap").scrollTop = 0;
    $("#lyricsWrap").classList.remove("plain-mode");
  }

  function setLyricView(rec, phase) {
    lyricLines = []; lyricPlain = false; lyricActive = -1;
    lyUserScrollUntil = 0;
    if (lyScrollTimer) { clearTimeout(lyScrollTimer); lyScrollTimer = 0; }
    const scroll = $("#lyricsScroll"), wrap = $("#lyricsWrap");
    if (phase === "loading") {
      showLyricEmpty("正在找歌词…", "读一下歌曲旁边的 .lrc 和内嵌歌词标签");
      $("#ttCaption").textContent = "♪ 正在载入歌词";
      return;
    }
    const text = rec && rec.text ? String(rec.text) : "";
    lyricSource = (rec && rec.source) || "none";
    let lines = text ? parseLyrics(text) : [];
    if (!lines.length && text.trim()) {
      // 纯文本歌词: 逐行摆出来可以上下看, 但不假装有时间轴同步
      lines = text.split(/\r?\n/)
        .map((x) => x.replace(/\[[^\]]*\]/g, "").trim()).filter(Boolean)
        .map((t) => ({ t: -1, text: t }));
      lyricPlain = true;
    }
    lyricLines = lines;
    if (!lines.length) {
      lyricSource = "none";
      showLyricEmpty("这首歌还没有歌词",
        "把同名 .lrc 放到歌曲旁边，或放进 data/lyrics/，就会在这里逐句同步显示", true);
      $("#ttCaption").textContent = "♪ 纯音乐时间 · 暂无歌词";
      return;
    }
    $("#lyricsEmpty").classList.add("hidden");
    wrap.classList.toggle("plain-mode", lyricPlain);
    scroll.innerHTML = lines.map((l, i) =>
      `<div class="ly-line${lyricPlain ? " plain" : ""}" data-ly-idx="${i}"` +
      `${lyricPlain ? "" : ` title="跳转到 ${fmtTime(l.t)}"`}>${esc(l.text) || "&nbsp;"}</div>`
    ).join("");
    scroll.style.transform = "none";
    wrap.scrollTop = 0;
    $("#ttCaption").textContent = lyricPlain ? "♪ 纯文本歌词 · 可上下浏览"
      : lyricSource === "tag" ? "♪ 内嵌歌词 · 逐句同步" : "♪ LRC 歌词 · 逐句同步";
    if (!lyricPlain) syncLyrics();
  }

  async function loadLyrics(f) {
    const seq = ++lyricReqSeq;
    showLyricEmpty("正在找歌词…", "读一下歌曲旁边的 .lrc 和内嵌歌词标签");
    $("#ttCaption").textContent = "♪ 正在载入歌词";
    let rec = lyricCache.get(f);
    if (!rec) {
      try {
        const r = await fetch("/api/lyrics?f=" + encodeURIComponent(f), { cache: "no-store" });
        const j = await r.json();
        rec = { text: j && j.ok ? String(j.text || "") : "", source: (j && j.source) || "none" };
      } catch (e) {
        rec = { text: "", source: "error" };
      }
      lyricCache.set(f, rec);
    }
    // 期间用户切了歌 / 关了界面, 旧请求的结果不能盖上去
    if (seq !== lyricReqSeq || !nowOpen) return;
    const s = nowCur();
    if (!s || s.f !== f) return;
    setLyricView(rec, "");
  }

  /** 当前播放到哪一句: 二分查最后一条 t <= currentTime, 再把那行滚到正中。
      用户刚手动滚过歌词时(lyUserScrollUntil)只更新高亮、不抢滚动, 几秒后恢复跟随。 */
  function syncLyrics(force) {
    if (!nowOpen || lyricPlain || !lyricLines.length) return;
    const t = audio.currentTime || 0;
    let lo = 0, hi = lyricLines.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lyricLines[mid].t <= t) { idx = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    if (idx === lyricActive && !force) return;
    lyricActive = idx;
    const scroll = $("#lyricsScroll"), wrap = $("#lyricsWrap");
    $$(".ly-line", scroll).forEach((el, i) => el.classList.toggle("active", i === idx));
    if (performance.now() < lyUserScrollUntil) return;   // 手动浏览中, 别抢滚动
    const el = idx >= 0 ? scroll.children[idx] : null;
    if (!el) return;
    const target = el.offsetTop + el.offsetHeight / 2 - wrap.clientHeight / 2;
    if (force) wrap.scrollTop = Math.max(0, target);
    else wrap.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
  }

  /** 生成这首歌专属的波形基线(确定性: 同一首歌每次打开形状都一样)。
      基线刻意压得很低(7~16%), 播放时下面那套可视化会把"波包"放大到近满格 ——
      和参考视频一样: 平时是一排细密的小点, 鼓点来了突然窜起几根很高的尖峰。
      真正的进度仍由 audio.currentTime 决定。 */
  function buildWaveform(file) {
    const base = $("#nowWaveBars"), played = $("#nowWavePlayed");
    if (!base || !played) return;
    const key = String(file || "shiyin");
    let seed = 2166136261;
    for (let i = 0; i < key.length; i++) seed = Math.imul(seed ^ key.charCodeAt(i), 16777619);
    seed = (seed >>> 0) || 1;
    const rnd = () => {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    const N = 88;
    let html = "";
    for (let i = 0; i < N; i++) {
      // 基线只是"细密小点"的高度, 跳动幅度全靠后面的 scaleY(最高约 5.2 倍)。
      // 保留一点歌曲专属的起伏纹理, 但不再预先堆出大波峰。
      const h = Math.max(10, Math.min(18, Math.round(13 + 4 * rnd() + 2 * Math.sin(i * 0.37))));
      html += `<i style="--h:${h}%"></i>`;
    }
    base.innerHTML = html;
    played.innerHTML = html;
    cacheWaveBars();
  }

  /* ---------------------------------------------------- 波形跟着音乐跳
     · 主视觉是"波包": 按 BPM 每隔一拍/两拍抛出一个尖峰包, 生成时急速窜高、
       随后一边衰减一边横向掠过 —— 对应参考视频里那种大起大落的跳动波纹。
       静音流 / 拿不到频谱时照样跳, 不再依赖浏览器是否给真数据。
     · 优先用 audio.captureStream() 复制一路音频给 AnalyserNode 取真实频谱。
       只"复制流", 不接管 audio 的输出(也不连 destination), 所以哪怕 AudioContext
       被自动播放策略挂起, 歌照样出声 —— 绝不能因为做个可视化把声音弄没了。
       真实频谱只给波包叠细节和鼓点, 不让整排柱子糊成均匀噪声。
     · 已播/未播两层柱子必须同步缩放, 否则剪裁会错位。 */
  let vizCtx = null, vizAnalyser = null, vizData = null, vizStream = null;
  let vizMode = "off", vizRaf = 0, vizLast = 0;
  let vizLastTry = 0, vizTries = 0, vizSpectrumLive = false;
  let vizBarsIdle = [], vizBarsPlayed = [], vizLevel = [];
  let vizBursts = [], vizNextBurst = 0;

  function cacheWaveBars() {
    const a = $("#nowWaveBars"), b = $("#nowWavePlayed");
    vizBarsIdle = a ? Array.from(a.children) : [];
    vizBarsPlayed = b ? Array.from(b.children) : [];
    vizLevel = vizBarsIdle.map(() => 1);
  }

  function resetWaveBars() {
    vizBarsIdle.concat(vizBarsPlayed).forEach((el) => { el.style.transform = "scaleY(1)"; });
    vizLevel = vizBarsIdle.map(() => 1);
    vizBursts = [];
    vizNextBurst = 0;
  }

  function ensureVizGraph() {
    if (vizMode === "spectrum") return;
    // 刚点播放时媒体还没吐数据, captureStream 可能暂时没有音轨;
    // 别一次失败就永远锁死在降级, 隔一会儿(最多 6 次)再试升级到真实频谱
    if (vizMode === "fallback") {
      const now = performance.now();
      if (vizTries >= 6 || now - vizLastTry < 1200) return;
    }
    vizLastTry = performance.now();
    vizTries++;
    if (vizCtx) {                            // 重试前收掉上次半途而废的 context
      try { vizCtx.close(); } catch (err) { }
      vizCtx = null; vizAnalyser = null; vizData = null; vizStream = null;
    }
    vizMode = "fallback";                    // 先按"拿不到频谱"假设, 后面成功再升级
    try {
      const el = $("#audio");
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!el || !AC || typeof el.captureStream !== "function") return;
      vizStream = el.captureStream();
      if (!vizStream || !vizStream.getAudioTracks().length) return;
      vizCtx = new AC();
      vizAnalyser = vizCtx.createAnalyser();
      vizAnalyser.fftSize = 256;
      vizAnalyser.smoothingTimeConstant = 0.72;
      vizCtx.createMediaStreamSource(vizStream).connect(vizAnalyser);
      vizData = new Uint8Array(vizAnalyser.frequencyBinCount);
      vizMode = "spectrum";
      try { vizCtx.resume().catch(() => { }); } catch (err) { }
    } catch (err) {
      vizMode = "fallback";
    }
  }

  function stopViz() {
    if (vizRaf) { cancelAnimationFrame(vizRaf); vizRaf = 0; }
    resetWaveBars();
    const track = $("#nowTrack");
    if (track) track.classList.remove("live");
  }

  function startViz() {
    if (!nowOpen) return;
    ensureVizGraph();
    if (!vizBarsIdle.length || (vizBarsIdle[0] && !vizBarsIdle[0].isConnected)) cacheWaveBars();
    const track = $("#nowTrack");
    if (track) track.classList.add("live");
    if (vizRaf) return;
    const tick = (ts) => {
      vizRaf = 0;
      const el = $("#audio");
      if (!nowOpen || !el || el.paused) { stopViz(); return; }
      if (ts - vizLast < 30) { vizRaf = requestAnimationFrame(tick); return; }  // ~30fps
      vizLast = ts;
      if (vizMode !== "spectrum") ensureVizGraph();   // 内部有 1.2s 节流

      // 歌曲自己的 BPM 当节拍脉冲, 有频谱时叠上去、没频谱时全靠它
      const bpm = Math.max(60, Math.min(180, Number((nowCur() || {}).bpm) || 100));
      const beat = Math.pow(Math.max(0, Math.sin((el.currentTime || 0) * bpm / 60 * Math.PI * 2)), 2);
      let freq = null, bass = 0;
      if (vizMode === "spectrum" && vizAnalyser && vizData) {
        try {
          vizAnalyser.getByteFrequencyData(vizData);
          let energy = 0;
          for (let i = 0; i < vizData.length; i++) energy += vizData[i];
          // 有些环境 captureStream 只给一条静音流: 拿到全 0 就别假装是频谱,
          // 改用 BPM + 错落起伏, 柱子照样跟着拍子跳
          vizSpectrumLive = energy > 20;
          if (vizSpectrumLive) freq = vizData;
        } catch (err) { vizMode = "fallback"; vizSpectrumLive = false; }
      }
      if (freq) {
        let s = 0;
        for (let i = 1; i < 7; i++) s += freq[i];
        bass = Math.max(s / (6 * 255), beat * 0.45);   // 低频给整排一个"鼓点"
      }
      const n = vizBarsIdle.length, t = ts / 1000;
      // 按歌曲 BPM 每拍或隔拍抛出一个"波包": 突然窜高、边衰减边扫过整排柱子。
      // 没有真频谱也照跳 —— 这正是参考视频里大起大落的来源。
      if (t >= vizNextBurst) {
        const beatSec = 60 / bpm;
        vizNextBurst = t + beatSec * (0.7 + Math.random() * 0.35) * (Math.random() < 0.25 ? 2 : 1);
        const edge = Math.random() < 0.5;
        vizBursts.push({
          p: edge ? (Math.random() < 0.5 ? 0.03 : 0.97) : Math.random(),
          v: (Math.random() < 0.5 ? 1 : -1) * (0.06 + Math.random() * 0.18),
          amp: 0.72 + Math.random() * 0.28,
          w: 0.04 + Math.random() * 0.05,
          born: t,
          life: 0.75 + Math.random() * 0.65
        });
        if (vizBursts.length > 5) vizBursts.shift();
      }
      if (vizBursts.length) vizBursts = vizBursts.filter((b) => t - b.born < b.life);
      for (let i = 0; i < n; i++) {
        const x = i / Math.max(1, n - 1);
        let burst = 0;
        for (let k = 0; k < vizBursts.length; k++) {
          const b = vizBursts[k];
          const age = t - b.born;
          const env = Math.min(1, age / 0.045) * Math.pow(Math.max(0, 1 - age / b.life), 1.3);
          const d = x - (b.p + b.v * age);
          const w = d >= 0 ? b.w * 2.0 : b.w * 0.7;   // 左侧陡起、右侧拖尾
          burst += b.amp * env * Math.exp(-Math.pow(d / w, 2));
        }
        let spec = 0;
        if (freq) {
          // 低频在左、高频在右, 指数映射更接近耳朵听到的分布
          const f = Math.pow(x, 1.6);
          const bin = Math.min(freq.length - 1, 1 + Math.floor(f * (freq.length - 2)));
          spec = freq[bin] / 255;
        }
        // 静息 ~0.8(只有细密小点), 尖峰最高 ~5.2: 高度差 6 倍以上, 一眼能看出在跳。
        // 真实频谱只占很小权重, 免得整排柱子被抬高、把尖峰对比度压没。
        let target = 0.78 + 4.5 * burst + 0.3 * spec + 0.25 * bass;
        target = Math.max(0.72, Math.min(5.2, target));
        const cur = vizLevel[i] || 1;
        const next = cur + (target - cur) * (target > cur ? 0.85 : 0.12);  // 瞬间窜高、缓缓落下
        vizLevel[i] = next;
        const k = "scaleY(" + next.toFixed(3) + ")";
        if (vizBarsIdle[i]) vizBarsIdle[i].style.transform = k;
        if (vizBarsPlayed[i]) vizBarsPlayed[i].style.transform = k;
      }
      vizRaf = requestAnimationFrame(tick);
    };
    vizRaf = requestAnimationFrame(tick);
  }

  function updateNowProgress() {
    if (!nowOpen) return;
    const d = isFinite(audio.duration) ? audio.duration : 0;
    $("#nowTime").textContent = fmtTime(audio.currentTime || 0);
    $("#nowDur").textContent = d ? fmtTime(d) : "--:--";
    const p = d ? Math.min(100, Math.max(0, (audio.currentTime / d) * 100)) : 0;
    const track = $("#nowTrack");
    if (track) track.style.setProperty("--np-wave-p", p.toFixed(3) + "%");
  }

  function syncNowUI() {
    if (!nowOpen) return;
    const playing = !audio.paused;
    $("#nowPage").classList.toggle("is-playing", playing);
    $("#nowPlayIcon").classList.toggle("hidden", playing);
    $("#nowPauseIcon").classList.toggle("hidden", !playing);
    $("#nowRate").textContent = rateText(state.rate || 1);
    if (playing) startViz(); else stopViz();
  }

  /** 画胶唱片: 把当前封面印到黑胶表面, 左边再叠一张同图的方形封套 */
  function setVinylArt(url) {
    const vinyl = $("#vinyl"), art = $("#vinylArt"), sleeve = $("#ttSleeve");
    if (vinyl) vinyl.classList.toggle("has-art", !!url);
    if (art) { if (url) art.src = url; else art.removeAttribute("src"); }
    if (sleeve) {
      sleeve.innerHTML = url
        ? `<img src="${esc(url)}" alt="" onerror="this.outerHTML='<div class=\\'ts-ph\\'>♪</div>'">`
        : '<div class="ts-ph">♪</div>';
    }
  }

  /** 换歌 / 曲库同步后: 封面、歌名、歌词、进度都换成新的 */
  function refreshNow(force) {
    if (!nowOpen) return;
    const s = nowCur();
    if (!s) {
      nowTracked = "";
      $("#nowTitle").textContent = "未在播放";
      $("#nowArtist").textContent = "从列表里挑一首开始吧";
      $("#nowBlur").style.backgroundImage = "none";
      $("#vinylLabel").innerHTML = '<div class="vl-ph">♪</div>';
      setVinylArt("");
      buildWaveform("");
      showLyricEmpty("还没有开始播放", "回音乐库挑一首歌，唱片就转起来了");
      $("#ttCaption").textContent = "♪ 让音乐转起来";
      updateNowProgress();
      syncNowUI();
      return;
    }
    if (!force && s.f === nowTracked) return;
    nowTracked = s.f;
    $("#nowTitle").textContent = s.t;
    $("#nowArtist").textContent = [s.a, s.al].filter(Boolean).join(" · ") || "未知歌手";
    const url = songCoverUrl(s);
    $("#nowBlur").style.backgroundImage = url ? `url("${String(url).replace(/"/g, "%22")}")` : "none";
    $("#vinylLabel").innerHTML = url
      ? `<img src="${esc(url)}" alt="" onerror="this.parentNode.innerHTML='<div class=\\'vl-ph\\'>♪</div>'">`
      : '<div class="vl-ph">♪</div>';
    setVinylArt(url);
    buildWaveform(s.f);
    loadLyrics(s.f);
    updateNowProgress();
    syncNowUI();
  }

  function openNow() {
    if (detailOpen) closeDetail();
    if (statsOpen) closeStats();
    if (zzzOpen) closeZzz();
    if (nowOpen) { refreshNow(true); return; }
    nowOpen = true;
    _nowScrollY = window.scrollY || 0;
    document.body.classList.add("now-open");
    $("#nowPage").classList.remove("hidden");
    syncTitlebar();
    refreshNow(true);
    try { syncVolumeUI(); } catch (err) { }   // 打开时把音量滑块对齐当前实际音量
  }

  function closeNow() {
    if (!nowOpen) return;
    stopViz();
    nowOpen = false;
    document.body.classList.remove("now-open");
    $("#nowPage").classList.add("hidden");
    syncTitlebar();
    toggleSkinPop(false);
    lyricActive = -1;
    window.scrollTo(0, _nowScrollY);
  }

  /* ---- 入口: 左下角封面 / 歌名 ---- */
  $("#nowPlaying").addEventListener("click", (e) => {
    e.preventDefault();
    openNow();
  });
  $("#nowBack").addEventListener("click", closeNow);
  $("#nowClose").addEventListener("click", closeNow);
  $("#turntable").addEventListener("click", toggle);   // 点唱片也能播/暂停

  /* ---- 歌词: 点句子跳到那一句 ---- */
  $("#lyricsScroll").addEventListener("click", (e) => {
    const el = e.target.closest(".ly-line");
    if (!el || lyricPlain) return;
    const l = lyricLines[Number(el.dataset.lyIdx)];
    if (!l || l.t < 0 || !isFinite(audio.duration)) return;
    audio.currentTime = Math.min(Math.max(0, l.t), Math.max(0, audio.duration - 0.05));
    lyUserScrollUntil = 0;                 // 点句跳转是主动定位, 立刻恢复跟随
    if (lyScrollTimer) { clearTimeout(lyScrollTimer); lyScrollTimer = 0; }
    syncLyrics(true);
    updateNowProgress();
  });

  /* ---- 歌词: 手动滚动(滚轮/触摸)时暂停自动居中, 停手几秒后恢复跟随 ---- */
  function markLyricUserScroll() {
    if (lyricPlain || !lyricLines.length) return;
    lyUserScrollUntil = performance.now() + 4000;
    if (lyScrollTimer) clearTimeout(lyScrollTimer);
    lyScrollTimer = setTimeout(() => {
      lyScrollTimer = 0;
      if (nowOpen && !lyricPlain) syncLyrics(true);   // 恢复: 把当前句拉回正中
    }, 4100);
  }
  const lyricWrap = $("#lyricsWrap");
  lyricWrap.addEventListener("wheel", markLyricUserScroll, { passive: true });
  lyricWrap.addEventListener("touchstart", markLyricUserScroll, { passive: true });
  lyricWrap.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") markLyricUserScroll();   // 拖动滚动条/按住也能接管
  }, { passive: true });

  /* ---- 页内播放控制(和底部播放器调用同一批函数, 状态天然一致) ---- */
  $("#nowPlay").addEventListener("click", toggle);
  $("#nowPrev").addEventListener("click", prev);
  $("#nowNext").addEventListener("click", () => next(false));
  // 音量 / 静音绑定统一放在下方「音量」区, 与主播放条共用一套状态
  $("#nowRate").addEventListener("click", () => {
    let i = RATES.findIndex((r) => Math.abs(r - (state.rate || 1)) < 1e-6);
    if (i < 0) i = RATES.indexOf(1);
    applyRate(RATES[(i + 1) % RATES.length], { persist: true, toast: true });
    syncNowUI();
  });
  (function () {
    const track = $("#nowTrack");
    const seek = (e) => {
      const r = track.getBoundingClientRect();
      if (!r.width || !isFinite(audio.duration)) return;
      const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      audio.currentTime = p * audio.duration;
      updateNowProgress();
      syncLyrics();
    };
    let dragging = false;
    track.addEventListener("mousedown", (e) => {
      dragging = true;
      track.classList.add("dragging");
      seek(e);
    });
    document.addEventListener("mousemove", (e) => { if (dragging) seek(e); });
    document.addEventListener("mouseup", () => {
      dragging = false;
      track.classList.remove("dragging");
    });
    track.addEventListener("click", seek);
  })();

  /* audio 的事件注册放在下方 `const audio = $("#audio")` 之后,
     否则会在初始化阶段撞上 const 的暂时性死区。 */

  /* ============================================================
     集合详情页 —— 点歌单 / 我的歌库 / 歌手 / 搜索结果进入独立界面
     主页与统计页都隐藏, 不再把结果塞进主界面的歌曲列表里
     ============================================================ */
  let detailOpen = false;
  let _detailScrollY = 0;
  const detailState = {
    type: "", id: "", songs: [], viewSongs: [], title: "", data: null, sort: "default",
  };

  /** 把「类型 + 标识」解析成详情页要展示的数据 */
  function resolveCollection(type, id) {
    if (type === "playlist") {
      const pl = PLAYLISTS.find((p) => p.id === id);
      if (!pl) return null;
      return { type, id, kind: "精选歌单", title: `${pl.emoji} ${pl.name}`,
        desc: pl.desc, icon: pl.emoji || "◈", songs: pl.songs.slice(), listTitle: "歌单歌曲" };
    }
    if (type === "lib") {
      const lib = MY.libraries.find((l) => l.id === id);
      if (!lib) return null;
      return { type, id, kind: "我的歌库", title: `★ ${lib.name}`,
        desc: "自己攒的歌，想怎么放就怎么放。点每行的 ＋ 继续加，点 − 移出。",
        icon: "★", songs: libSongs(lib), listTitle: "歌库歌曲" };
    }
    if (type === "artist") {
      const a = artistStats.get(id);
      if (!a) return null;
      return { type, id, kind: "歌手", title: id,
        desc: `这位歌手在曲库里共有 ${a.count} 首歌，点任意一首开始听。`,
        icon: "◉", songs: a.ids.slice(), listTitle: "全部歌曲" };
    }
    if (type === "search") {
      const q = String(id || "");
      if (!q.trim()) return null;
      const terms = termsOf(q);
      const hits = SONGS.filter((s) => songHits(s, terms));
      hits.sort((a, b) => relevance(b, terms) - relevance(a, terms));
      return { type, id, kind: "搜索结果", title: `“${q}”`,
        desc: `在 ${SONGS.length} 首歌里找到 ${hits.length} 首匹配的歌曲。支持歌名、歌手、专辑、拼音和首字母。`,
        icon: "⌕", songs: hits, listTitle: "搜索结果" };
    }
    return null;
  }

  function openCollection(type, id) {
    const c = resolveCollection(type, id);
    if (!c) { toast("这个集合已经不在了"); return false; }
    // 从搜索详情页点进歌手/歌库时, 顺手清掉输入框里的旧词并恢复主页列表状态
    if (type !== "search") { clearSearch(); applyFilters(); }
    if (nowOpen) closeNow();
    if (statsOpen) closeStats();
    if (zzzOpen) closeZzz();
    const same = detailOpen && detailState.type === type && detailState.id === String(id);
    if (!detailOpen) {
      _detailScrollY = window.scrollY || 0;
      detailOpen = true;
      document.body.classList.add("view-detail");
      $("#detailPage").classList.remove("hidden");
    }
    detailState.type = type;
    detailState.id = String(id);
    detailState.songs = c.songs;
    detailState.title = c.title;
    detailState.data = c;
    if (!same) { detailState.sort = "default"; $("#detailSort").value = "default"; }
    try { history.replaceState(null, "", location.pathname + location.search + "#detail"); } catch (e) { }
    renderDetailPage();
    // 搜索时边打字边刷新, 别每次都把页面弹回顶部
    if (!same) window.scrollTo(0, 0);
    if (type !== "search" && document.activeElement === $("#search")) $("#search").blur();
    return true;
  }

  function closeDetail() {
    if (!detailOpen) return;
    const wasSearch = detailState.type === "search";
    detailOpen = false;
    document.body.classList.remove("view-detail");
    $("#detailPage").classList.add("hidden");
    $("#suggest").classList.add("hidden");
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { }
    if (wasSearch) { clearSearch(); applyFilters(); }
    detailState.type = ""; detailState.id = "";
    detailState.songs = []; detailState.viewSongs = []; detailState.data = null;
    window.scrollTo(0, _detailScrollY);
  }

  /** 歌库增删 / 曲库实时同步后, 详情页跟着刷新 */
  function refreshDetail() {
    if (!detailOpen) return;
    const c = resolveCollection(detailState.type, detailState.id);
    if (!c) { closeDetail(); return; }
    detailState.songs = c.songs;
    detailState.title = c.title;
    detailState.data = c;
    renderDetailPage();
  }

  function sortedDetailSongs() {
    const arr = detailState.songs.slice();
    const s = detailState.sort;
    if (s === "title") arr.sort((a, b) => a.t.localeCompare(b.t, "zh"));
    else if (s === "artist") arr.sort((a, b) => a.a.localeCompare(b.a, "zh") || a.t.localeCompare(b.t, "zh"));
    else if (s === "duration") arr.sort((a, b) => (b.d || 0) - (a.d || 0));
    else if (s === "random") arr.sort(() => Math.random() - 0.5);
    return arr;
  }

  function renderDetailPage() {
    if (!detailOpen) return;
    const c = detailState.data;
    if (!c) return;
    const songs = sortedDetailSongs();
    detailState.viewSongs = songs;

    $("#detailKind").textContent = c.kind;
    $("#detailTitle").textContent = c.title;
    $("#detailDesc").textContent = c.desc;
    // 歌库有自己的自定义封面时优先整张显示, 否则拼 4 张歌曲封面。
    // 用 detailState.id 而不是 c.id: 集合解析对象曾经漏带 id, 导致自定义封面取不到。
    const libId = c.type === "lib" ? detailState.id : "";
    const lib = libId ? MY.libraries.find((l) => l.id === libId) : null;
    const ownCover = lib ? libCoverUrl(lib) : "";
    const covers = songs.filter((s) => songCoverUrl(s)).slice(0, 4);
    $("#detailMosaic").innerHTML = ownCover
      ? `<img class="dm-own" src="${esc(ownCover)}" alt="">`
      : covers.length
        ? Array.from({ length: 4 }, (_, i) => {
            const s = covers[i % covers.length];
            return `<img src="${esc(songCoverUrl(s))}" alt="" onerror="this.style.visibility='hidden'">`;
          }).join("")
        : `<div class="dm-ph">${esc(c.icon)}</div>`;
    const total = songs.reduce((a, s) => a + (s.d || 0), 0);
    const singers = new Set(songs.map((s) => s.a)).size;
    $("#detailMeta").innerHTML = `
      <div class="hm-item"><b>${songs.length}</b><span>首歌曲</span></div>
      <div class="hm-item"><b>${singers}</b><span>位歌手</span></div>
      <div class="hm-item"><b>${fmtTime(total)}</b><span>总时长</span></div>`;
    $("#detailPlayAll").classList.toggle("hidden", !songs.length);
    $("#detailShuffle").classList.toggle("hidden", !songs.length);
    $("#detailRename").classList.toggle("hidden", c.type !== "lib");
    $("#detailDelete").classList.toggle("hidden", c.type !== "lib");
    $("#detailCover").classList.toggle("hidden", c.type !== "lib");
    $("#detailCover").textContent = ownCover ? "更换封面" : "设置封面";
    $("#detailListTitle").textContent = c.listTitle;
    $("#detailListInfo").textContent = songs.length ? `共 ${songs.length} 首` : "";
    renderDetailList(songs);
  }

  function renderDetailList(songs) {
    const el = $("#detailSongList");
    const empty = $("#detailEmpty");
    if (!songs.length) {
      el.innerHTML = "";
      el.classList.add("hidden");
      empty.classList.remove("hidden");
      const t = detailState.type;
      $("#detailEmptyTitle").textContent = t === "lib" ? "这个歌库还是空的"
        : t === "search" ? "没有找到匹配的歌曲" : "这里还没有歌曲";
      $("#detailEmptyDesc").textContent = t === "lib"
        ? "回音乐库，在歌曲列表里点每行的 ＋ 把歌加进来"
        : t === "search" ? "换个关键词试试，支持歌名、歌手、专辑、拼音和首字母"
          : "回音乐库逛逛吧";
      return;
    }
    empty.classList.add("hidden");
    el.classList.remove("hidden");
    const head = `<div class="song-head">
      <div>#</div><div>歌曲</div><div class="c-artist">歌手</div><div class="c-album">专辑</div>
      <div>时长</div><div>情绪</div><div>能量</div><div class="c-act">操作</div>
    </div>`;
    const terms = detailState.type === "search" ? termsOf(detailState.id) : [];
    const hl = (text) => highlight(text, terms);
    const inLibSet = new Set();
    MY.libraries.forEach((l) => l.songs.forEach((f) => inLibSet.add(f)));
    const isLib = detailState.type === "lib";
    const curFile = state.qIndex >= 0 && state.queue[state.qIndex] ? state.queue[state.qIndex].f : "";

    el.innerHTML = head + songs.map((s, i) => {
      const fresh = isNewSong(s);
      const mood = MOOD_EMOJI[s.m] || "♪";
      return `<div class="song-row${curFile === s.f ? " playing" : ""}${fresh ? " is-new" : ""}" data-file="${esc(s.f)}" data-idx="${i}">
        <div class="sr-idx"><span class="num">${i + 1}</span><span class="eq"><i></i><i></i><i></i></span></div>
        <div class="sr-main">
          <div class="sr-cover" data-play="${esc(s.f)}" title="点击播放《${esc(s.t)}》">
            ${coverOf(s) || '<div class="ph">♪</div>'}
            <div class="hover-play"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg></div>
            <button class="cover-edit" data-cover-song="${esc(s.f)}" title="更换这张封面的图片">
              <svg viewBox="0 0 24 24"><path d="M3 5h18v14H3z"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-6 7"/></svg>
            </button>
          </div>
          <div class="sr-txt">
            <span class="sr-title">${hl(s.t)}${badges(s)}${fresh ? '<span class="sr-badge new">NEW</span>' : ""}</span>
            <span class="sr-sub">${s.al ? hl(s.al) : (s.fmt === "lrc" ? "LRC 歌词文件" : "单曲")}</span>
          </div>
        </div>
        <div class="sr-artist" data-artist="${esc(s.a)}">${hl(s.a)}</div>
        <div class="sr-album">${s.al ? hl(s.al) : "—"}</div>
        <div class="sr-dur">${fmtTime(s.d)}</div>
        <div class="sr-mood"><span class="emo">${mood}</span>${esc(s.m)}</div>
        <div class="sr-energy" title="能量值 ${s.e}"><div class="ebar"><i style="width:${Math.max(3, s.e)}%"></i></div><span>${s.e}</span></div>
        <div class="sr-act">
          <button class="row-btn play" data-play="${esc(s.f)}" title="播放">
            <svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>
          </button>
          ${isLib
            ? `<button class="row-btn removelib" data-rm-lib="${esc(detailState.id)}" data-rm-file="${esc(s.f)}" title="从本歌库移出">
                 <svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>
               </button>`
            : `<button class="row-btn addlib${inLibSet.has(s.f) ? " inlib" : ""}" data-add-to="${esc(s.f)}" title="${inLibSet.has(s.f) ? "已在歌库中（点开可调整）" : "加入歌库"}">
                 <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
               </button>`}
          <a class="row-btn dl" href="${audioUrl(s)}" download="${esc(s.t.replace(/[\\/:*?"<>|]/g, "_") + "." + s.fmt)}" data-dl-file="${esc(s.f)}" title="下载">
            <svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M4 20h16"/></svg>
          </a>
        </div>
      </div>`;
    }).join("");
    markPlaying();
  }

  /** 详情页里的歌按当前显示顺序进队列, 而不是拿主界面那份 state.list */
  function playDetailSong(file) {
    const songs = detailState.viewSongs && detailState.viewSongs.length
      ? detailState.viewSongs : detailState.songs;
    const s = songs.find((x) => x.f === file) || SONG_BY_FILE.get(file);
    if (!s) return;
    if (s.fmt === "lrc") { toast("这是 LRC 歌词文件，没有音频内容"); return; }
    startQueue(songs, s);
  }

  $("#detailBack").addEventListener("click", closeDetail);
  $("#detailEmptyBack").addEventListener("click", closeDetail);
  $("#detailSort").addEventListener("change", (e) => {
    detailState.sort = e.target.value;
    renderDetailPage();
  });
  $("#detailPlayAll").addEventListener("click", () => {
    const songs = detailState.viewSongs || [];
    if (!songs.length) { toast("这里还没有歌曲"); return; }
    if (startQueue(songs, songs[0])) toast(`正在播放「${detailState.title}」`);
  });
  $("#detailShuffle").addEventListener("click", () => {
    const songs = (detailState.viewSongs || []).slice().sort(() => Math.random() - 0.5);
    if (!songs.length) { toast("这里还没有歌曲"); return; }
    if (startQueue(songs, songs[0])) toast("随机播放开始");
  });
  $("#detailCover").addEventListener("click", () => openCoverPicker("lib", detailState.id));
  $("#detailRename").addEventListener("click", () => renameLibrary(detailState.id));
  $("#detailDelete").addEventListener("click", () => deleteLibrary(detailState.id));

  /* ---------------------------------------------------- 渲染: 歌手 */
  function renderArtists() {
    const top = artistList.slice(0, 22);
    $("#railArtists").innerHTML = top.map((a) => {
      const photo = artistPhotoUrl(a.name);
      const fallback = a.cover ? esc(coverUrl(a.cover)) : "";
      let avatar;
      if (photo) {
        // 照片缺失/损坏时 onerror 会退回 fallback(原来的歌曲封面)
        avatar = `<img loading="lazy" src="${esc(photo)}" alt="${esc(a.name)}" data-fallback="${fallback}">`;
      } else if (fallback) {
        avatar = `<img loading="lazy" src="${fallback}" alt="">`;
      } else {
        avatar = `<div class="ph">♪</div>`;
      }
      return `
      <div class="ar-card" data-artist="${esc(a.name)}">
        <div class="ar-av">${avatar}</div>
        <h4>${esc(a.name)}</h4>
        <p>${a.count} 首</p>
      </div>`;
    }).join("");
    // 点击统一由 document 上的 [data-artist] 委托处理(见"列表交互"一节)。
    // 这里不要再单独绑 click —— 曾因两处都绑导致 filterByArtist 的 toggle 被执行两次,
    // 选上又立刻取消, 表现就是"点歌手没反应"。
    syncArtistActive();
  }

  // error 事件不冒泡, 用捕获阶段接住: 艺人照片挂了就换回歌曲封面, 不留破图
  $("#railArtists").addEventListener("error", (e) => {
    const img = e.target;
    if (!img || img.tagName !== "IMG" || !img.hasAttribute("data-fallback")) return;
    const fb = img.getAttribute("data-fallback");
    img.removeAttribute("data-fallback");
    if (fb) { img.src = fb; return; }
    const ph = document.createElement("div");
    ph.className = "ph";
    ph.textContent = "♪";
    if (img.parentNode) img.parentNode.replaceChild(ph, img);
  }, true);

  // 高亮当前正在筛选的歌手卡片(不重建 DOM, 只在筛选变化时切 class)
  function syncArtistActive() {
    $$("#railArtists .ar-card").forEach((c) => {
      c.classList.toggle("active", !!state.filters.artist && c.dataset.artist === state.filters.artist);
    });
  }

  /* ---------------------------------------------------- 渲染: 筛选条 */
  function renderFilters() {
    const moodTags = MOODS.filter((m) => SONGS.some((s) => s.m === m));
    $("#filterMood").innerHTML = moodTags.map((m) =>
      `<button class="chip${state.filters.mood === m ? " on" : ""}" data-mood="${esc(m)}">${MOOD_EMOJI[m]} ${esc(m)}</button>`
    ).join("");
    const allTags = [];
    SONGS.forEach((s) => (s.tg || []).forEach((t) => { if (!allTags.includes(t)) allTags.push(t); }));
    const order = ["华语", "欧美", "日韩", "粤语", "古风", "DJ", "轻音乐", "甜歌", "伤感", "影视原声", "说唱", "Live"];
    allTags.sort((a, b) => {
      const ia = order.indexOf(a), ib = order.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    $("#filterTag").innerHTML = allTags.map((t) =>
      `<button class="chip${state.filters.tag === t ? " on" : ""}" data-tag="${esc(t)}">${esc(t)}</button>`
    ).join("");

    $$("#filterMood .chip").forEach((c) => c.addEventListener("click", () => {
      state.filters.mood = state.filters.mood === c.dataset.mood ? "" : c.dataset.mood;
      renderFilters(); applyFilters();
    }));
    $$("#filterTag .chip").forEach((c) => c.addEventListener("click", () => {
      state.filters.tag = state.filters.tag === c.dataset.tag ? "" : c.dataset.tag;
      renderFilters(); applyFilters();
    }));
  }

  function renderActiveFilters() {
    const f = state.filters;
    const items = [];
    if (f.query) items.push({ k: "query", label: `搜索：${f.query}` });
    if (f.mood) items.push({ k: "mood", label: `情绪：${f.mood}` });
    if (f.tag) items.push({ k: "tag", label: `风格：${f.tag}` });
    if (f.artist) items.push({ k: "artist", label: `歌手：${f.artist}` });
    if (f.playlist) {
      const pl = PLAYLISTS.find((x) => x.id === f.playlist);
      items.push({ k: "playlist", label: `歌单：${pl ? pl.name : f.playlist}` });
    }
    if (f.lib) {
      const lib = MY.libraries.find((x) => x.id === f.lib);
      items.push({ k: "lib", label: `歌库：${lib ? lib.name : "已删除"}` });
    }
    $("#activeFilters").innerHTML = items.map((it) =>
      `<span class="af">${esc(it.label)}<button data-clear="${it.k}" title="移除">
        <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>`
    ).join("");
    $$("#activeFilters [data-clear]").forEach((b) =>
      b.addEventListener("click", () => {
        const k = b.dataset.clear;
        if (k === "query") { $("#search").value = ""; state.filters.query = ""; $("#searchClear").classList.add("hidden"); }
        else state.filters[k] = "";
        renderFilters(); renderActiveFilters(); applyFilters();
        if (k === "lib") renderMine();   // 取消歌库筛选时把卡片高亮也撤掉
      })
    );
  }

  /* ---------------------------------------------------- 搜索核心 */
  // 支持: 多关键词(空格/全角空格分隔, 全部命中才算) + 拼音全拼 + 拼音首字母
  const PY_CHARS = window.PY_CHARS || null;
  // 只对"纯拉丁"的关键词走拼音匹配, 中文关键词直接比原文
  const LATIN_RE = /^[a-z0-9]+$/;
  const HANZI_RE = /[\u4e00-\u9fff]/;

  /** 把一段文字转成 { full:"zhoujielun", ini:"zjl" } (英文数字原样保留) */
  function pyOf(text) {
    if (!PY_CHARS || !text) return { full: "", ini: "" };
    let full = "", ini = "";
    for (const ch of text) {
      const py = PY_CHARS[ch];
      if (py) { full += py; ini += py[0]; continue; }
      if (HANZI_RE.test(ch)) continue;           // 生僻字不在表里, 跳过
      if (/[a-z0-9]/i.test(ch)) { const l = ch.toLowerCase(); full += l; ini += l; }
    }
    return { full, ini };
  }

  /** 每首歌的检索用"干草堆", 懒计算并缓存在对象上(385 首一次性算完也就几十毫秒) */
  function hayOf(s) {
    if (s._hay) return s._hay;
    const base = [s.t, s.a, s.al, s.f, s.g, s.m, (s.tg || []).join(" ")]
      .filter(Boolean).join(" ").toLowerCase();
    const p = pyOf([s.t, s.a, s.al, s.f].filter(Boolean).join(" "));
    s._hay = { base, py: p.full, ini: p.ini };
    return s._hay;
  }

  /** "周杰伦 稻香" / "周杰伦　稻香" -> ["周杰伦","稻香"]; 顺手把全角字母数字转半角 */
  function termsOf(q) {
    const half = String(q || "")
      .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/\u3000/g, " ");
    return half.toLowerCase().split(/[\s\u3000]+/).filter(Boolean);
  }

  function termHit(s, term) {
    const h = hayOf(s);
    if (h.base.includes(term)) return true;
    if (LATIN_RE.test(term) && h.py) {
      // 全拼音: zhoujielun / jielun; 首字母: zjl
      if (h.py.includes(term) || h.ini.includes(term)) return true;
    }
    return false;
  }

  /** 多个关键词取交集(AND), "周杰伦 晴天" 才能精确收窄 */
  function songHits(s, terms) {
    for (let i = 0; i < terms.length; i++) if (!termHit(s, terms[i])) return false;
    return true;
  }

  function artistHits(a, terms) {
    const name = a.name.toLowerCase();
    const p = pyOf(a.name);
    for (let i = 0; i < terms.length; i++) {
      const t = terms[i];
      let ok = name.includes(t);
      if (!ok && LATIN_RE.test(t)) ok = p.full.includes(t) || p.ini.includes(t);
      if (!ok) return false;
    }
    return true;
  }

  /** 把命中的关键词包成 <mark>(文本已转义, 不会破坏 HTML) */
  function highlight(text, terms) {
    const out = esc(text);
    if (!terms || !terms.length) return out;
    // 长词优先, 避免 "周杰" 抢在 "周杰伦" 前面把词切断
    const pats = terms.slice().sort((a, b) => b.length - a.length).map((t) => escRe(esc(t)));
    try {
      return out.replace(new RegExp("(" + pats.join("|") + ")", "ig"), "<mark>$1</mark>");
    } catch (e) { return out; }
  }

  /** 搜索相关度: 歌名精确 > 歌名开头 > 歌名包含 > 歌手 > 其它字段(专辑/标签/拼音) */
  function relevance(s, terms) {
    const t = (s.t || "").toLowerCase();
    const a = (s.a || "").toLowerCase();
    let score = 0;
    for (let i = 0; i < terms.length; i++) {
      const term = terms[i];
      if (t === term) score += 100;
      else if (t.startsWith(term)) score += 70;
      else if (t.includes(term)) score += 50;
      else if (a.includes(term)) score += 25;
      else score += 5;
    }
    return score;
  }

  /* ---------------------------------------------------- 筛选 + 排序 */
  function applyFilters() {
    const f = state.filters;
    let list = SONGS.slice();
    // 「全部歌曲」默认排序: 有封面的优先, 组内按文件创建时间(放进文件夹的时间)从新到旧。
    // ct 由 build_library.py 写入; 老数据没有 ct 时退回 mt(修改时间), 升级后立刻生效。
    // 搜索结果按相关度、歌库按加入顺序, 这两种情况后面各自会重排, 这里不干预。
    if (state.sort === "default" && !f.query && !f.lib) {
      const born = (s) => Number(s.ct) || Number(s.mt) || 0;
      list.sort((a, b) => {
        const ca = a.c ? 0 : 1, cb = b.c ? 0 : 1;
        if (ca !== cb) return ca - cb;
        return (born(b) - born(a)) || a.f.localeCompare(b.f, "zh");
      });
    }
    if (f.query) {
      const terms = termsOf(f.query);
      if (terms.length) list = list.filter((s) => songHits(s, terms));
    }
    if (f.mood) list = list.filter((s) => s.m === f.mood);
    if (f.tag) list = list.filter((s) => (s.tg || []).includes(f.tag));
    if (f.artist) list = list.filter((s) => s.a === f.artist);
    if (f.playlist) {
      const pl = PLAYLISTS.find((x) => x.id === f.playlist);
      if (pl) {
        const set = new Set(pl.songs.map((s) => s.f));
        list = list.filter((s) => set.has(s.f));
      }
    }
    if (f.lib) {
      const lib = MY.libraries.find((x) => x.id === f.lib);
      if (lib) {
        const set = new Set(lib.songs);
        list = list.filter((s) => set.has(s.f));
        // 歌库里按"加入的先后"排更符合直觉, 用户自己选了排序就不干预
        if (state.sort === "default") {
          const order = new Map(lib.songs.map((k, i) => [k, i]));
          list.sort((a, b) => (order.get(a.f) ?? 0) - (order.get(b.f) ?? 0));
        }
      } else {
        list = [];
      }
    }
    const sorters = {
      title: (a, b) => a.t.localeCompare(b.t, "zh"),
      artist: (a, b) => a.a.localeCompare(b.a, "zh") || a.t.localeCompare(b.t, "zh"),
      duration: (a, b) => (b.d || 0) - (a.d || 0),
      bpm: (a, b) => (b.bpm || 0) - (a.bpm || 0),
      energy: (a, b) => (b.e || 0) - (a.e || 0),
      random: () => Math.random() - 0.5,
    };
    if (sorters[state.sort]) list.sort(sorters[state.sort]);
    // 搜索且用户没指定排序时, 把最像的排前面(否则《晴天》可能排在几十条之后)
    else if (f.query) {
      const terms = termsOf(f.query);
      list.sort((a, b) => relevance(b, terms) - relevance(a, terms));
    }
    state.list = list;
    state.page = 1;
    // 搜索状态只显示结果列表, 收起推荐/歌单/歌手
    document.body.classList.toggle("searching", !!f.query);
    renderList();
    renderActiveFilters();
    updateLibTitle();
    syncArtistActive();
  }

  function updateLibTitle() {
    const f = state.filters;
    let t = "全部歌曲";
    if (f.lib) {
      const lib = MY.libraries.find((x) => x.id === f.lib);
      t = lib ? `★ ${lib.name}` : "歌库";
    } else if (f.playlist) {
      const pl = PLAYLISTS.find((x) => x.id === f.playlist);
      t = pl ? `${pl.emoji} ${pl.name}` : "歌单";
    } else if (f.artist) t = `${f.artist} 的歌曲`;
    else if (f.tag) t = `${f.tag}`;
    else if (f.mood) t = `${MOOD_EMOJI[f.mood] || ""} ${f.mood}`;
    // 搜索词可能叠加在歌库/歌手之上, 一起显示出来, 不然用户不知道结果为什么变少
    if (f.query) t = t === "全部歌曲" ? `搜索 “${f.query}”` : `${t} · 搜“${f.query}”`;
    $("#libTitle").textContent = t;
    $("#loadMoreInfo").textContent = `已显示 ${Math.min(state.list.length, state.page * effPerPage())} / ${state.list.length} 首`;
  }

  /* ---------------------------------------------------- 渲染: 列表 */
  function badges(s) {
    const out = [];
    if ((s.tg || []).includes("DJ")) out.push('<span class="sr-badge dj">DJ</span>');
    if ((s.tg || []).includes("Live")) out.push('<span class="sr-badge live">LIVE</span>');
    if ((s.tg || []).includes("轻音乐")) out.push('<span class="sr-badge inst">纯音乐</span>');
    if (s.fmt === "lrc") out.push('<span class="sr-badge inst">歌词文件</span>');
    return out.join("");
  }
  /* 搜索时一次性展示全部命中, 免得分页把结果切成 60 条让人误以为"只搜到这些" */
  function effPerPage() {
    return state.filters.query ? Number.MAX_SAFE_INTEGER : state.perPage;
  }
  function renderList() {
    const list = state.list;
    const shown = list.slice(0, state.page * effPerPage());

    const el = $("#songList");
    if (!list.length) {
      el.innerHTML = "";
      el.classList.add("hidden");
      $("#gridView").classList.add("hidden");
      $("#emptyState").classList.remove("hidden");
      $("#loadMoreWrap").classList.add("hidden");
      // 空歌库 / "被筛选条件卡住" / 真的搜不到, 三种情况文案要分开
      const f = state.filters;
      const lib = f.lib ? MY.libraries.find((x) => x.id === f.lib) : null;
      const narrowed = !!(f.artist || f.playlist || f.lib || f.mood || f.tag);
      if (lib && !lib.songs.length) {
        $("#emptyIco").textContent = "★";
        $("#emptyTitle").textContent = `「${lib.name}」还是空的`;
        $("#emptyDesc").textContent = "回到全部歌曲，点每行右侧的 ＋ 把歌加进来";
        $("#emptyReset").textContent = "去看全部歌曲";
      } else if (f.query && narrowed) {
        // 用户很可能是在"周杰伦"或某个歌库里搜别的歌, 一键放宽比让他自己找筛选条快
        $("#emptyIco").textContent = "🔍";
        $("#emptyTitle").textContent = `当前范围内没有“${f.query}”`;
        $("#emptyDesc").textContent = "可以去掉歌手/歌单等条件，在全部歌曲里搜一次";
        $("#emptyReset").textContent = "在全部歌曲中搜索";
      } else {
        $("#emptyIco").textContent = "🔍";
        $("#emptyTitle").textContent = "没有找到匹配的歌曲";
        $("#emptyDesc").textContent = "换个关键词试试，支持歌名、歌手、专辑、拼音和拼音首字母";
        $("#emptyReset").textContent = f.query ? "清除搜索" : "清除全部筛选";
      }
      updateLibTitle();   // 空态时标题也要跟着搜索词走, 否则看起来像没反应
      return;
    }
    $("#emptyState").classList.add("hidden");
    el.classList.remove("hidden");
    // 表头 (列数必须和 .song-row 的子元素一一对应)
    const head = `<div class="song-head">
      <div>#</div>
      <div>歌曲</div>
      <div class="c-artist">歌手</div>
      <div class="c-album">专辑</div>
      <div>时长</div>
      <div>情绪</div>
      <div>能量</div>
      <div class="c-act">操作</div>
    </div>`;
    const qTerms = termsOf(state.filters.query);
    const hl = (text) => highlight(text, qTerms);

    // 已在任何一个歌库里的歌, ＋ 按钮点亮
    const inLibSet = new Set();
    MY.libraries.forEach((l) => l.songs.forEach((f) => inLibSet.add(f)));
    const libView = !!state.filters.lib;
    const html = shown.map((s, i) => {
      const cur = state.queue[state.qIndex] === s;
      const mood = MOOD_EMOJI[s.m] || "♪";
      const fresh = isNewSong(s);
      return `<div class="song-row${cur ? " playing" : ""}${fresh ? " is-new" : ""}" data-file="${esc(s.f)}" data-idx="${i}">
        <div class="sr-idx">
          <span class="num">${i + 1}</span>
          <span class="eq"><i></i><i></i><i></i></span>
        </div>
        <div class="sr-main">
          <div class="sr-cover" data-play="${esc(s.f)}" title="点击播放《${esc(s.t)}》">
            ${coverOf(s) || '<div class="ph">♪</div>'}
            <div class="hover-play"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg></div>
            <button class="cover-edit" data-cover-song="${esc(s.f)}" title="更换这张封面的图片">
              <svg viewBox="0 0 24 24"><path d="M3 5h18v14H3z"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-6 7"/></svg>
            </button>
          </div>
          <div class="sr-txt">
            <span class="sr-title">${hl(s.t)}${badges(s)}${fresh ? '<span class="sr-badge new">NEW</span>' : ""}</span>
            <span class="sr-sub">${s.al ? hl(s.al) : (s.fmt === "lrc" ? "LRC 歌词文件" : "单曲")}</span>
          </div>
        </div>
        <div class="sr-artist" data-artist="${esc(s.a)}">${hl(s.a)}</div>
        <div class="sr-album">${s.al ? hl(s.al) : "—"}</div>
        <div class="sr-dur">${fmtTime(s.d)}</div>
        <div class="sr-mood"><span class="emo">${mood}</span>${esc(s.m)}</div>
        <div class="sr-energy" title="能量值 ${s.e}">
          <div class="ebar"><i style="width:${Math.max(3, s.e)}%"></i></div>
          <span>${s.e}</span>
        </div>
        <div class="sr-act">
          <button class="row-btn play" data-play="${esc(s.f)}" title="播放">
            <svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>
          </button>
          ${libView
            ? `<button class="row-btn removelib" data-rm-lib="${esc(state.filters.lib)}" data-rm-file="${esc(s.f)}" title="从本歌库移出">
                 <svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>
               </button>`
            : `<button class="row-btn addlib${inLibSet.has(s.f) ? " inlib" : ""}" data-add-to="${esc(s.f)}" title="${inLibSet.has(s.f) ? "已在歌库中（点开可调整）" : "加入歌库"}">
                 <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
               </button>`}
          <a class="row-btn dl" href="${audioUrl(s)}" download="${esc(s.t.replace(/[\\/:*?"<>|]/g, "_") + "." + s.fmt)}" data-dl-file="${esc(s.f)}" title="下载">
            <svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M4 20h16"/></svg>
          </a>
        </div>
      </div>`;
    }).join("");
    el.innerHTML = head + html;
    $("#gridView").classList.toggle("hidden", state.view !== "grid");
    el.classList.toggle("hidden", state.view === "grid");
    if (state.view === "grid") renderGrid(shown);
    $("#loadMoreWrap").classList.toggle("hidden", list.length <= state.page * effPerPage());
    updateLibTitle();
    markPlaying();
  }

  function renderGrid(shown) {
    $("#gridView").innerHTML = shown.map((s) => `
      <div class="gv-card" data-file="${esc(s.f)}" data-play="${esc(s.f)}" title="点击播放《${esc(s.t)}》">
        <div class="gv-cover">
          ${coverOf(s) || '<div class="ph">♪</div>'}
          <span class="gv-badge">${MOOD_EMOJI[s.m] || "♪"} ${esc(s.m)}</span>
          <button class="gv-play" data-play="${esc(s.f)}" title="播放">
            <svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>
          </button>
          <button class="gv-cover-edit" data-cover-song="${esc(s.f)}" title="更换封面">
            <svg viewBox="0 0 24 24"><path d="M3 5h18v14H3z"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-6 7"/></svg>
          </button>
        </div>
        <div class="gv-body">
          <h4>${esc(s.t)}</h4>
          <p>${esc(s.a)} · ${fmtTime(s.d)}</p>
        </div>
      </div>`).join("");
    bindPlayButtons($("#gridView"));
  }

  function bindPlayButtons(root) {
    $$("[data-play]", root).forEach((b) => {
      // hero / 歌单卡片有自己的播放逻辑, 这里再绑一份会一次点击触发两条路径
      if (b.closest("#heroCards") || b.closest(".pl-card") || b.closest("#detailSongList")) return;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        playSongByFile(b.dataset.play);
      });
    });
  }

  /* ---------------------------------------------------- 列表交互 */
  function playSongByFile(file) {
    const s = SONGS.find((x) => x.f === file);
    if (!s) return;
    if (s.fmt === "lrc") { toast("这是 LRC 歌词文件，没有音频内容"); return; }
    const inQueue = state.queue.findIndex((x) => x.f === file);
    if (inQueue >= 0) {
      state.qIndex = inQueue;
    } else {
      const idx = state.list.findIndex((x) => x.f === file);
      state.queue = state.list.slice();
      state.qIndex = idx >= 0 ? idx : 0;
    }
    loadCurrent(true);
  }

  // 封面上的相机按钮: 捕获阶段先拦下, 别让点击冒泡到 [data-play] 触发播放
  document.addEventListener("click", (e) => {
    const edit = e.target.closest("[data-cover-song]");
    if (edit) {
      e.preventDefault();
      e.stopPropagation();
      openCoverPicker("song", edit.dataset.coverSong);
    }
  }, true);

  document.addEventListener("click", (e) => {
    const playBtn = e.target.closest("[data-play]");
    if (playBtn && !playBtn.closest("#heroCards") && !playBtn.closest(".pl-card")) {
      e.stopPropagation();
      if (playBtn.closest("#detailSongList")) playDetailSong(playBtn.dataset.play);
      else playSongByFile(playBtn.dataset.play);
      return;
    }
    const art = e.target.closest("[data-artist]");
    if (art) { e.stopPropagation(); filterByArtist(art.dataset.artist); }
  });

  /* ---------------------------------------------------- 下载 */
  // 网页版: <a download> 交给浏览器
  // 桌面版: 交给 Python 弹系统"另存为", 避免 WebView 静默下载
  document.addEventListener("click", (e) => {
    const dl = e.target.closest("[data-dl-file]");
    if (!dl) return;
    if (!DESKTOP_API.ready) return;   // 网页版放行原生行为
    e.preventDefault();
    e.stopPropagation();
    const file = dl.dataset.dlFile;
    const s = SONGS.find((x) => x.f === file);
    if (!s) return;
    const name = s.t.replace(/[\\/:*?"<>|]/g, "_") + "." + s.fmt;
    DESKTOP_API.call("save_song", file, name).then((r) => {
      if (r && r.ok) toast("已保存到 " + r.path);
      else if (r && r.cancelled) toast("已取消");
      else toast("保存失败: " + ((r && r.error) || "未知错误"));
    }).catch((err) => toast("保存失败: " + err));
  });

  /* ---------------------------------------------------- 加入歌库 交互 */
  document.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add-to]");
    if (add) {
      e.stopPropagation();
      const file = add.dataset.addTo;
      const pop = $("#libPop");
      if (!pop.classList.contains("hidden") && popFile === file) { closeLibPop(); return; }
      openLibPop(add, file);
      return;
    }
    const rm = e.target.closest("[data-rm-lib]");
    if (rm) {
      e.stopPropagation();
      const lib = MY.libraries.find((l) => l.id === rm.dataset.rmLib);
      if (!lib) return;
      lib.songs = lib.songs.filter((f) => f !== rm.dataset.rmFile);
      saveUser();
      applyFilters();
      renderMine();
      syncAddState(rm.dataset.rmFile);
      toast(`已从「${lib.name}」移出`);
      return;
    }
    if (!e.target.closest("#libPop")) closeLibPop();
  });

  $("#libPop").addEventListener("click", (e) => {
    const pick = e.target.closest("[data-pop-lib]");
    if (pick) {
      e.stopPropagation();
      const anchor = popAnchor;
      const file = popFile;
      const added = toggleSongInLib(pick.dataset.popLib, file);
      const lib = MY.libraries.find((l) => l.id === pick.dataset.popLib);
      if (lib && added !== null) {
        toast(added ? `已加入「${lib.name}」` : `已从「${lib.name}」移出`);
      }
      if (anchor && document.body.contains(anchor)) openLibPop(anchor, file);
      else closeLibPop();
      return;
    }
    const nw = e.target.closest("[data-pop-new]");
    if (nw) {
      e.stopPropagation();
      const file = popFile;
      closeLibPop();
      createLibrary("", file);
    }
  });

  /* ---------------------------------------------------- 通用弹窗 绑定 */
  $("#btnNewLib").addEventListener("click", () => createLibrary("", ""));
  $("#modalCancel").addEventListener("click", closeModal);
  $("#modalOk").addEventListener("click", modalConfirm);
  $("#modalMask").addEventListener("click", (e) => {
    if (e.target.id === "modalMask") closeModal();
  });
  $("#modalInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); modalConfirm(); }
    else if (e.key === "Escape") { e.stopPropagation(); closeModal(); }
  });

  // 自定义封面弹层
  $("#coverPick")?.addEventListener("click", pickCoverImage);
  $("#coverFile")?.addEventListener("change", (e) => coverReadFile(e.target.files && e.target.files[0]));
  $("#coverSave")?.addEventListener("click", saveCoverImage);
  $("#coverReset")?.addEventListener("click", resetCoverImage);
  $("#coverCancel")?.addEventListener("click", closeCoverPicker);
  $("#coverMask")?.addEventListener("click", (e) => {
    if (e.target.id === "coverMask") closeCoverPicker();
  });

  // 点歌手/歌单属于"导航到某个集合"的意图, 顺手清掉搜索词,  // 否则残留的搜索词会和歌手条件取交集, 看起来像"点了没反应"。
  function clearSearch() {
    if (!state.filters.query) return;
    state.filters.query = "";
    const si = $("#search");
    if (si) si.value = "";
    $("#searchClear")?.classList.add("hidden");
    $("#suggest")?.classList.add("hidden");
  }

  // 防重复守卫: 同一个歌手在极短时间内被连续触发(典型原因: 元素上另绑了一份
  // click 监听, 加上 document 委托就变成两次), toggle 会自我抵消。
  // 真实用户两次点击间隔必然 > 60ms, 所以这里只挡"同一次点击被处理多遍"。
  let _lastArtistHit = { name: "", at: 0 };

  // 歌单 / 歌库 / 歌手现在都进独立详情页, 不再把主界面的列表就地筛掉再滚动过去
  function filterByArtist(name) {
    const now = Date.now();
    if (name === _lastArtistHit.name && now - _lastArtistHit.at < 60) return;
    _lastArtistHit = { name, at: now };
    openCollection("artist", name);
  }
  function filterByPlaylist(id) {
    openCollection("playlist", id);
  }
  function scrollToLibrary() {
    const y = $("#sectionLibrary").getBoundingClientRect().top + window.scrollY - 84;
    window.scrollTo({ top: y, behavior: "smooth" });
  }

  /* ---------------------------------------------------- 播放器 */
  const audio = $("#audio");

  /* 正在播放界面: 播放状态 / 进度 / 逐句歌词同步
     (必须等 audio 初始化完再注册, 函数本身是声明提升的) */
  audio.addEventListener("play", syncNowUI);
  audio.addEventListener("pause", syncNowUI);
  audio.addEventListener("timeupdate", () => {
    if (!nowOpen) return;
    updateNowProgress();
    syncLyrics();
  });
  audio.addEventListener("loadedmetadata", updateNowProgress);
  let pendingSeek = null;

  function setQueue(songs, startSong) {
    state.queue = songs.slice();
    state.qIndex = startSong ? Math.max(0, state.queue.findIndex((s) => s.f === startSong.f)) : 0;
    renderQueue();
    markPlaying();
  }

  /** 点「播放这个歌单/歌库/今日推荐」时, 必须换掉 audio.src 再播。
   *  以前是 setQueue() 后只调 play(), 而 play() 仅在 !audio.src 时才 loadCurrent(),
   *  正在听歌时 audio.src 已有值 —— 队列悄悄换了, 声音还是原来那首, 看着就像"点了没反应"。 */
  function startQueue(songs, startSong) {
    if (!songs || !songs.length) return false;
    setQueue(songs, startSong || songs[0]);
    loadCurrent(true);
    return true;
  }

  function loadCurrent(autoplay) {
    const s = state.queue[state.qIndex];
    if (!s) return;
    audio.src = audioUrl(s);
    audio.volume = $("#volume").value / 100;
    audio.playbackRate = state.rate;   // 换歌后保持当前倍速
    trackCounted = false;              // 新的一首, 总播放次数重新计
    rankCounted = false;               // 新的一首, 逐歌播放次数重新计(独立于上面)
    if (pendingSeek != null) { audio.currentTime = pendingSeek; pendingSeek = null; }
    updateNowPlaying();
    if (autoplay) audio.play().catch(() => { });
    renderQueue();
    markPlaying();
  }

  function play() {
    if (!state.queue.length) {
      state.queue = state.list.slice();
      state.qIndex = 0;
    }
    if (!audio.src) loadCurrent(false);
    audio.play().then(() => { state.playing = true; syncPlayUI(); }).catch(() => {
      toast("浏览器拦截了自动播放，请再次点击播放按钮");
    });
  }
  function toggle() {
    if (audio.paused) play(); else audio.pause();
  }
  function next(auto) {
    if (!state.queue.length) return;
    if (state.shuffle) {
      let i;
      do { i = Math.floor(Math.random() * state.queue.length); }
      while (state.queue.length > 1 && i === state.qIndex);
      state.qIndex = i;
    } else {
      state.qIndex++;
      if (state.qIndex >= state.queue.length) {
        if (state.repeat === 2) {
          state.qIndex = 0;
        } else if (auto) {
          state.qIndex = state.queue.length - 1;
          audio.pause();
          state.playing = false;
          syncPlayUI();
          return;
        } else {
          state.qIndex = state.queue.length - 1;
          toast("已经播放到队列末尾");
          return;
        }
      }
    }
    loadCurrent(true);
  }
  function prev() {
    if (!state.queue.length) return;
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    state.qIndex = state.qIndex > 0 ? state.qIndex - 1 : state.queue.length - 1;
    loadCurrent(true);
  }

  function updateNowPlaying() {
    const s = state.queue[state.qIndex];
    if (!s) return;
    $("#npTitle").textContent = s.t;
    $("#npArtist").textContent = `${s.a}${s.al ? " · " + s.al : ""}`;
    const cov = $("#npCover");
    cov.innerHTML = songCoverUrl(s)
      ? `<img src="${esc(songCoverUrl(s))}" alt="" onerror="this.outerHTML='<div class=\\'ph\\'>♪</div>'">`
      : '<div class="ph">♪</div>';
    cov.appendChild(Object.assign(document.createElement("div"), { className: "np-disc" }));
    document.title = `${s.t} - ${s.a} · 拾音`;
    if (nowOpen) refreshNow();          // 换歌时唱片机里的封面/歌词一起换
  }

  function syncPlayUI() {
    const playing = !audio.paused;
    state.playing = playing;
    $("#playIcon").classList.toggle("hidden", playing);
    $("#pauseIcon").classList.toggle("hidden", !playing);
    $("#player").classList.toggle("playing", playing);
  }

  function markPlaying() {
    const cur = state.queue[state.qIndex];
    $$(".song-row").forEach((r) => {
      r.classList.toggle("playing", !!cur && r.dataset.file === cur.f);
    });
    $$(".q-item").forEach((r, i) => {
      r.classList.toggle("cur", !!cur && state.queue[i] && state.queue[i].f === cur.f);
    });
  }

  audio.addEventListener("timeupdate", () => {
    if (!audio.duration || isNaN(audio.duration)) return;
    const p = audio.currentTime / audio.duration;
    $("#ppFill").style.width = (p * 100) + "%";
    $("#timeNow").textContent = fmtTime(audio.currentTime);
  });
  audio.addEventListener("progress", () => {
    try {
      if (audio.buffered.length && audio.duration > 0 && isFinite(audio.duration)) {
        const b = Math.min(1, audio.buffered.end(audio.buffered.length - 1) / audio.duration);
        $("#ppBuffer").style.width = (b * 100) + "%";
      }
    } catch (e) { }
  });
  audio.addEventListener("ended", () => {
    if (state.repeat === 1) { audio.currentTime = 0; audio.play(); return; }
    next(true);
  });
  audio.addEventListener("play", syncPlayUI);
  audio.addEventListener("pause", syncPlayUI);
  audio.addEventListener("error", () => {
    if (audio.src) toast("这首歌加载失败了，换一首试试");
  });

  /* ---------------------------------------------------- 听歌时长统计 */
  // 按真实播放时间累计: 暂停时不出 timeupdate; 拖动时 seeking=true;
  // 窗口挂起/切后台回来 dt 会很大, 直接丢掉, 免得凭空涨几小时。
  let lastListenTs = 0;
  let trackCounted = false;      // 时长统计: 总播放次数
  let rankCounted = false;       // 排行榜: 逐歌播放次数(独立标志, 不共用上面那个)

  audio.addEventListener("timeupdate", () => {
    const now = performance.now();
    const dt = lastListenTs ? (now - lastListenTs) / 1000 : 0;
    lastListenTs = now;
    if (audio.paused || audio.seeking) return;
    if (!(dt > 0) || dt > 2) return;
    addListenSeconds(dt);
  });
  audio.addEventListener("playing", () => {
    lastListenTs = performance.now();
    // 排行榜: 每首歌真正开始播放记一次; 暂停后继续不会重复(独立标志)
    if (!rankCounted) { rankCounted = true; bumpSongPlay(); }
    if (trackCounted) return;
    trackCounted = true;
    MY.listened.plays = (MY.listened.plays || 0) + 1;
    saveUser();
    renderListenStat();
  });
  audio.addEventListener("pause", () => saveUser(true));
  audio.addEventListener("ended", () => saveUser(true));
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveUser(true); });
  window.addEventListener("beforeunload", () => { if (userDirty) saveUser(true); });

  /* 进度条拖拽 */
  (function () {
    const track = $("#ppTrack");
    const seek = (e) => {
      const r = track.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      if (audio.duration) {
        audio.currentTime = p * audio.duration;
        $("#ppFill").style.width = (p * 100) + "%";
      }
    };
    let dragging = false;
    track.addEventListener("mousedown", (e) => { dragging = true; seek(e); });
    document.addEventListener("mousemove", (e) => { if (dragging) seek(e); });
    document.addEventListener("mouseup", () => { dragging = false; });
    track.addEventListener("click", seek);
  })();

  /* 音量: 底部播放条与唱片机页共用同一份 audio 状态, 两处滑块始终一致。
     唱片机页不再只有「静音」开关, 而是静音按钮 + 可拖动滑块 + 百分比。 */
  let lastVolume = 85;
  const volSvg = (muted, v) => (muted || v === 0)
    ? '<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>'
    : (v < 40
      ? '<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7"/>'
      : '<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7"/><path d="M18.5 5.5a9 9 0 010 13"/>');

  function syncVolumeUI() {
    const v = Math.round((audio.muted ? 0 : audio.volume) * 100);
    const muted = audio.muted || audio.volume === 0;
    const el = $("#nowVolume");
    if (el) {
      el.value = v;
      el.style.setProperty("--np-vol", v + "%");
      el.setAttribute("aria-valuetext", v + "%");
    }
    const num = $("#nowVolNum"); if (num) num.textContent = v + "%";
    const main = $("#volume");
    if (main) {
      main.value = v;   // volumechange 时主播放条也跟着对齐
      main.style.setProperty("--vol", v + "%");
    }
    const ico = $("#nowVolIcon"); if (ico) ico.innerHTML = volSvg(muted, v);
    const vi = $("#volIcon"); if (vi) vi.innerHTML = volSvg(muted, v);
    const mute = $("#nowMute");
    if (mute) {
      mute.classList.toggle("is-muted", muted);
      mute.title = muted ? "取消静音" : "静音";
    }
    const bm = $("#btnMute"); if (bm) bm.title = muted ? "取消静音" : "静音";
  }

  function applyVolume(v) {
    v = Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
    audio.volume = v / 100;
    audio.muted = v === 0;
    if (v > 0) lastVolume = v;
    const main = $("#volume"); if (main) main.value = v;
    syncVolumeUI();
  }

  const toggleMute = () => applyVolume(audio.muted || audio.volume === 0 ? lastVolume : 0);
  $("#volume").addEventListener("input", (e) => applyVolume(e.target.value));
  $("#btnMute").addEventListener("click", toggleMute);
  $("#nowVolume").addEventListener("input", (e) => applyVolume(e.target.value));
  $("#nowMute").addEventListener("click", toggleMute);
  audio.addEventListener("volumechange", syncVolumeUI);
  // 初始化以主播放条的默认值为准(85%), 同时把 audio 和两处滑块一次对齐;
  // 不能只调 syncVolumeUI() —— 那时 audio.volume 还是浏览器默认的 1, 会把 85 反写成 100。
  applyVolume($("#volume").value);

  /* 播放控制按钮 */
  $("#btnPlay").addEventListener("click", toggle);
  $("#btnNext").addEventListener("click", () => next(false));
  $("#btnPrev").addEventListener("click", prev);
  $("#btnShuffle").addEventListener("click", (e) => {
    state.shuffle = !state.shuffle;
    e.currentTarget.classList.toggle("active", state.shuffle);
    toast(state.shuffle ? "已开启随机播放" : "已关闭随机播放");
  });
  const REPEAT_TITLES = ["循环模式：已关闭（顺序播放）", "循环模式：单曲循环", "循环模式：列表循环"];
  function syncRepeatUI() {
    const btn = $("#btnRepeat");
    if (!btn) return;
    btn.classList.toggle("active", state.repeat > 0);
    btn.dataset.repeat = String(state.repeat);
    btn.title = REPEAT_TITLES[state.repeat] || "循环模式";
  }
  $("#btnRepeat").addEventListener("click", () => {
    state.repeat = (state.repeat + 1) % 3;
    syncRepeatUI();
    toast(["已关闭循环", "单曲循环", "列表循环"][state.repeat]);
  });
  syncRepeatUI();

  /* ---------------------------------------------------- 播放速度 */
  const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const RATE_KEY = "sy.rate";
  let rateTouched = false;   // 用户是否已经手动改过(避免异步读回配置时覆盖用户的选择)
  const rateLabel = (r) => (Number.isInteger(r) ? r.toFixed(1) : String(r)) + "×";
  const sameRate = (a, b) => Math.abs(a - b) < 1e-6;

  function applyRate(r, opts) {
    opts = opts || {};
    state.rate = r;
    // defaultPlaybackRate 一起设: 换 src 时部分内核会回落到 default
    try {
      audio.defaultPlaybackRate = r;
      audio.playbackRate = r;
    } catch (err) { }

    const btn = $("#btnRate");
    if (btn) {
      btn.textContent = rateLabel(r);
      btn.classList.toggle("on", !sameRate(r, 1));
      btn.title = sameRate(r, 1)
        ? "播放速度 1.0×(点击更换)"
        : `播放速度 ${rateLabel(r)}(已变速,点击更换)`;
    }
    $$("#rateMenu [data-rate]").forEach((b) => {
      b.classList.toggle("on", sameRate(Number(b.dataset.rate), r));
    });
    try { if (nowOpen) syncNowUI(); } catch (e) { }   // 唱片机页里的倍速标签也跟着变

    if (opts.persist) {
      try { localStorage.setItem(RATE_KEY, String(r)); } catch (err) { }
      // 桌面版: WebView2 每次启动是新会话, localStorage 靠不住, 同时写进应用配置
      try {
        const api = window.pywebview && window.pywebview.api;
        if (api && api.set_pref) api.set_pref("rate", r).catch(() => { });
      } catch (err) { }
    }
    if (opts.toast) {
      toast(sameRate(r, 1) ? "已恢复原速 1.0×" : `播放速度 ${rateLabel(r)}`);
    }
  }

  // 按档位调整(供快捷键用)
  function stepRate(dir) {
    rateTouched = true;
    let i = RATES.findIndex((r) => sameRate(r, state.rate));
    if (i < 0) i = RATES.indexOf(1);
    i = Math.min(RATES.length - 1, Math.max(0, i + dir));
    if (sameRate(RATES[i], state.rate)) {
      toast(dir > 0 ? "已经是最高速 2.0×" : "已经是最低速 0.5×");
      return;
    }
    applyRate(RATES[i], { persist: true, toast: true });
  }

  function closeRateMenu() {
    const menu = $("#rateMenu");
    if (!menu) return;
    menu.classList.remove("open");
    $("#btnRate").setAttribute("aria-expanded", "false");
  }

  $("#btnRate").addEventListener("click", (e) => {
    e.stopPropagation();
    const open = $("#rateMenu").classList.toggle("open");
    $("#btnRate").setAttribute("aria-expanded", open ? "true" : "false");
    // 菜单和 toast 在同一高度, 打开菜单时先把 toast 收掉, 避免遮挡
    if (open) $("#toast").classList.remove("show");
  });
  $("#rateMenu").addEventListener("click", (e) => {
    const b = e.target.closest("[data-rate]");
    if (!b) return;
    e.stopPropagation();
    rateTouched = true;
    applyRate(Number(b.dataset.rate), { persist: true, toast: true });
    closeRateMenu();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".rate-wrap")) closeRateMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeRateMenu();
  });
  // 媒体重新加载后内核可能把 playbackRate 打回 1, 这里再兜一次
  audio.addEventListener("loadedmetadata", () => {
    if (!sameRate(audio.playbackRate, state.rate)) audio.playbackRate = state.rate;
  });

  // 恢复上次使用的倍速
  function saneRate(v) {
    const r = parseFloat(v);
    return isFinite(r) && r >= 0.5 && r <= 2 ? r : null;
  }
  (function restoreRate() {
    let saved = 1;
    try {
      const v = saneRate(localStorage.getItem(RATE_KEY));
      if (v) saved = v;
    } catch (err) { }
    applyRate(saved, {});

    // 桌面版以 config.json 里的值为准(比 localStorage 可靠)
    if (!window.__DESKTOP__) return;
    const pull = () => {
      try {
        const api = window.pywebview && window.pywebview.api;
        if (!api || !api.get_prefs) return;
        api.get_prefs().then((res) => {
          if (rateTouched) return;
          const v = saneRate(res && res.prefs ? res.prefs.rate : null);
          if (v) applyRate(v, {});
        }).catch(() => { });
      } catch (err) { }
    };
    if (window.pywebview && window.pywebview.api) pull();
    else window.addEventListener("pywebviewready", pull, { once: true });
  })();
  $("#heroPlay").addEventListener("click", () => {
    const picks = dailyPicks();
    startQueue(picks, picks[0]);
    scrollToLibrary();
  });
  $("#heroShuffle").addEventListener("click", () => {
    const picks = dailyPicks().slice().sort(() => Math.random() - 0.5);
    startQueue(picks, picks[0]);
    toast("随机漫游开始");
  });

  /* 队列抽屉 */
  function renderQueue() {
    const body = $("#queueBody");
    if (!state.queue.length) {
      body.innerHTML = '<div style="padding:40px 20px;text-align:center;color:var(--text-3);font-size:13px">队列还是空的<br>播放一首歌就会出现在这里</div>';
      return;
    }
    body.innerHTML = state.queue.map((s, i) => `
      <div class="q-item${i === state.qIndex ? " cur" : ""}" data-qi="${i}">
        <div class="q-cover">${songCoverUrl(s) ? `<img loading="lazy" src="${esc(songCoverUrl(s))}" alt="">` : '<div class="ph" style="display:grid;place-items:center;height:100%;font-size:14px;color:var(--text-3)">♪</div>'}</div>
        <div class="q-txt"><strong>${esc(s.t)}</strong><span>${esc(s.a)}</span></div>
        <button class="q-remove" data-qrm="${i}" title="移除">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>`).join("");
    $$(".q-item", body).forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-qrm]")) return;
        state.qIndex = Number(el.dataset.qi);
        loadCurrent(true);
      });
    });
    $$("[data-qrm]", body).forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const i = Number(b.dataset.qrm);
        const wasCur = i === state.qIndex;
        const wasPlaying = !audio.paused;
        state.queue.splice(i, 1);
        if (!state.queue.length) {
          resetNowPlayingUI();
          return;
        }
        if (i < state.qIndex) state.qIndex--;
        if (state.qIndex >= state.queue.length) state.qIndex = state.queue.length - 1;
        if (wasCur) {
          loadCurrent(wasPlaying);
        } else {
          renderQueue();
          markPlaying();
        }
      });
    });
    markPlaying();
  }
  function resetNowPlayingUI() {
    state.queue = [];
    state.qIndex = -1;
    state.playing = false;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    syncPlayUI();
    renderQueue();
    markPlaying();
    $("#npTitle").textContent = "未在播放";
    $("#npArtist").textContent = "从列表里挑一首开始吧";
    const cov = $("#npCover");
    if (cov) cov.innerHTML = '<div class="np-disc"></div>';
    if ($("#ppFill")) $("#ppFill").style.width = "0%";
    if ($("#ppBuffer")) $("#ppBuffer").style.width = "0%";
    if ($("#timeNow")) $("#timeNow").textContent = "00:00";
    document.title = "拾音 · 私人音乐库";
    if (nowOpen) refreshNow(true);
  }
  function openQueue(open) {
    $("#queueDrawer").classList.toggle("open", open);
    $("#scrim").classList.toggle("show", open);
    $("#toggleQueue").classList.toggle("active", open);
  }
  $("#toggleQueue").addEventListener("click", () =>
    openQueue(!$("#queueDrawer").classList.contains("open")));
  $("#queueClose").addEventListener("click", () => openQueue(false));
  $("#scrim").addEventListener("click", () => openQueue(false));
  $("#queueClear").addEventListener("click", resetNowPlayingUI);

  /* ---------------------------------------------------- 搜索 */
  const searchInput = $("#search");
  let searchTimer = null;
  let composing = false;   // 中文输入法还在拼(拼音没上屏)时不要搜, 否则列表一直闪"0 结果"

  function setQuery(raw) {
    if (composing) return;      // 输入法还没上屏, 搜到的只是拼音串, 别白跑一趟
    const q = String(raw == null ? "" : raw).replace(/[\s\u3000]+/g, " ").trim();
    const prev = state.filters.query;
    state.filters.query = q;
    $("#searchClear").classList.toggle("hidden", !q);
    if (q === prev) { renderSuggest(); return; }
    applyFilters();
    renderSuggest();
    // 搜索结果统一进独立详情页, 不再把主界面的推荐区收起来就地显示
    if (q) openCollection("search", q);
    else if (detailOpen && detailState.type === "search") closeDetail();
  }

  function bringListIntoView() {
    const box = state.view === "grid" ? $("#gridView") : $("#songList");
    if (!box) return;
    const r = box.getBoundingClientRect();
    if (r.top > window.innerHeight - 60 || r.bottom < 60) scrollToLibrary();
  }

  const runSearch = () => { clearTimeout(searchTimer); setQuery(searchInput.value); };
  const scheduleSearch = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => setQuery(searchInput.value), 130);
  };

  searchInput.addEventListener("compositionstart", () => {
    composing = true;
    clearTimeout(searchTimer);   // 撤掉刚排上的那次搜索, 否则 130ms 后还是会拿拼音串去搜
  });
  searchInput.addEventListener("compositionend", () => { composing = false; scheduleSearch(); });
  searchInput.addEventListener("input", () => {
    // 清除按钮跟手一点, 不要等防抖
    $("#searchClear").classList.toggle("hidden", !searchInput.value.trim());
    if (!composing) scheduleSearch();
  });
  // type=search 的原生清除(×)和 Esc 清空只触发 search 事件, 不一定走 input。
  // 不接这个事件就会出现"输入框已经空了, 列表还停在旧结果"的假死现象。
  searchInput.addEventListener("search", () => { if (!composing) runSearch(); });

  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("#suggest").classList.add("hidden");
      runSearch();
    } else if (e.key === "Escape") {
      // 浏览器会自己把 type=search 的值清空, 但不会通知我们, 这里主动同步一次
      clearTimeout(searchTimer);
      composing = false;
      searchInput.value = "";
      setQuery("");
      searchInput.blur();
      $("#suggest").classList.add("hidden");
    }
  });
  $("#searchClear").addEventListener("click", () => {
    clearTimeout(searchTimer);
    composing = false;
    searchInput.value = "";
    setQuery("");
    searchInput.focus();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrap")) $("#suggest").classList.add("hidden");
  });

  function renderSuggest() {
    const terms = termsOf(state.filters.query);
    const box = $("#suggest");
    if (!terms.length) { box.classList.add("hidden"); return; }
    const hits = SONGS.filter((s) => songHits(s, terms)).slice(0, 7);
    const arts = artistList.filter((a) => artistHits(a, terms)).slice(0, 4);
    if (!hits.length && !arts.length) { box.classList.add("hidden"); return; }
    let html = "";
    if (arts.length) {
      html += '<div class="suggest-head">歌手</div>';
      html += arts.map((a) => `<div class="suggest-item" data-sg-artist="${esc(a.name)}">
        <svg class="si-ico" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/></svg>
        <span><b>${highlight(a.name, terms)}</b> · ${a.count} 首</span></div>`).join("");
    }
    if (hits.length) {
      html += '<div class="suggest-head">歌曲</div>';
      html += hits.map((s) => `<div class="suggest-item" data-sg-file="${esc(s.f)}">
        <svg class="si-ico" viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>
        <span><b>${highlight(s.t, terms)}</b> · ${highlight(s.a, terms)}</span></div>`).join("");
    }
    box.innerHTML = html;
    box.classList.remove("hidden");
    $$("[data-sg-artist]", box).forEach((el) => el.addEventListener("click", () => {
      box.classList.add("hidden");
      filterByArtist(el.dataset.sgArtist);   // 打开歌手详情页(内部会清掉搜索词)
    }));
    $$("[data-sg-file]", box).forEach((el) => el.addEventListener("click", () => {
      box.classList.add("hidden");
      if (detailOpen && detailState.type === "search") playDetailSong(el.dataset.sgFile);
      else playSongByFile(el.dataset.sgFile);
    }));
  }

  /* ---------------------------------------------------- 排序 / 视图 */
  $("#sortBy").addEventListener("change", (e) => { state.sort = e.target.value; applyFilters(); });
  $$(".vt-btn").forEach((b) => b.addEventListener("click", () => {
    $$(".vt-btn").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    state.view = b.dataset.view;
    renderList();
  }));
  $("#loadMore").addEventListener("click", () => { state.page++; renderList(); });
  $("#emptyReset").addEventListener("click", () => {
    const f = state.filters;
    const narrowed = !!(f.artist || f.playlist || f.lib || f.mood || f.tag);
    // 搜索词还在, 只是被歌手/歌单/歌库卡住了: 只放宽范围, 保留搜索词
    if (f.query && narrowed) {
      f.artist = ""; f.playlist = ""; f.lib = ""; f.mood = ""; f.tag = "";
      renderFilters(); applyFilters(); renderMine();
      toast(state.list.length ? `已在全部歌曲中搜索 “${f.query}”` : "全部歌曲里也没有匹配");
      return;
    }
    state.filters = { query: "", mood: "", tag: "", artist: "", playlist: "", lib: "" };
    searchInput.value = "";
    $("#searchClear").classList.add("hidden");
    $("#suggest").classList.add("hidden");
    state.sort = "default";
    $("#sortBy").value = "default";
    renderFilters(); applyFilters(); renderMine();
  });

  /* 轨道左右滚动 */
  $$(".rail-nav .icon-btn").forEach((b) => {
    b.addEventListener("click", () => {
      const rail = document.getElementById(b.dataset.rail);
      const dir = b.classList.contains("rail-prev") ? -1 : 1;
      rail.scrollBy({ left: dir * Math.min(600, rail.clientWidth * 0.8), behavior: "smooth" });
    });
  });

  /* ---------------------------------------------------- Toast */
  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  /* ---------------------------------------------------- 桌面版: 设置面板 */
  // Python 侧扫描进度回调入口
  window.__scanProgress = function (pct, msg) {
    const bar = $("#scanBar");
    const txt = $("#scanText");
    if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + "%";
    if (txt) txt.textContent = msg ? `${pct}% · ${msg}` : `${pct}%`;
  };

  let desktopBound = false;
  function initDesktopPanel() {
    // 网页版: 服务端没注入标记, 隐藏设置入口
    if (!window.__DESKTOP__) {
      $("#btnSettings")?.classList.add("hidden");
      $("#settingsPanel")?.classList.add("hidden");
      return;
    }
    $("#btnSettings")?.classList.remove("hidden");
    $("#settingsPanel")?.classList.remove("hidden");
    // 桌面版随时可以重扫(新增/删除了歌曲之后), 按钮常驻
    $("#btnRescan")?.classList.remove("hidden");
  }

  function bindDesktopPanel() {
    if (!window.__DESKTOP__ || desktopBound) return;
    desktopBound = true;
    const panel = $("#settingsPanel");

    const close = () => panel.classList.remove("open");
    $("#settingsClose").addEventListener("click", close);
    $("#btnSettings").addEventListener("click", () => panel.classList.toggle("open"));

    const refreshInfo = async () => {
      try {
        const info = await DESKTOP_API.call("get_info");
        $("#musicRootPath").textContent = info.musicRoot || "—";
        $("#appInfo").innerHTML =
          `版本 ${esc(info.version)}<br>应用目录 ${esc(info.appDir)}`;
      } catch (e) { /* 忽略 */ }
    };
    refreshInfo();

    $("#btnChooseRoot").addEventListener("click", async () => {
      const r = await DESKTOP_API.call("choose_music_root");
      if (r && r.ok) {
        toast("已切换到 " + r.path + "，请重新扫描");
        await refreshInfo();
        $("#btnRescan").classList.remove("hidden");
      } else if (r && !r.cancelled) {
        toast("切换失败: " + (r.error || "未知错误"));
      }
    });

    $("#btnOpenRoot").addEventListener("click", async () => {
      const r = await DESKTOP_API.call("open_music_root");
      if (!r || !r.ok) toast(r && r.error ? r.error : "打开失败");
    });

    $("#btnRescan").addEventListener("click", async () => {
      const box = $("#scanProgress");
      const bar = $("#scanBar");
      const txt = $("#scanText");
      box.classList.remove("hidden");
      bar.style.width = "0%";
      txt.textContent = "正在扫描…";
      $("#btnRescan").classList.add("hidden");
      try {
        const r = await DESKTOP_API.call("rescan");
        if (r && r.ok) {
          bar.style.width = "100%";
          txt.textContent = "扫描完成, 即将刷新…";
          setTimeout(() => location.reload(), 600);
        } else {
          txt.textContent = "扫描失败: " + ((r && r.error) || "未知错误");
          $("#btnRescan").classList.remove("hidden");
        }
      } catch (e) {
        txt.textContent = "扫描失败: " + e;
        $("#btnRescan").classList.remove("hidden");
      }
    });
  }

  /* ---------------------------------------------------- 曲库热更新 */
  // 往音乐目录里加/删歌之后, 后台会重建 songs.json。这里定时问一下版本号,
  // 变了就把新数据换进来: 不刷新页面, 也不打断正在播的那首。
  const NEW_TAG_MS = 30 * 60 * 1000;   // 会话内新同步进来的歌, 标记挂半小时
  const NEW_FILE_SEC = 24 * 3600;      // 文件本身一天内动过, 也当成"新加的歌"
  let _libTs = 0;                      // 已知的曲库版本(文件修改时间)
  let _applying = false;
  const _newFiles = new Map();         // 文件名 -> 发现时间

  function setSyncHint(text) {
    const el = $("#syncHint");
    if (!el) return;
    if (!text) { el.classList.remove("show"); return; }
    el.textContent = text;
    el.classList.add("show");
  }

  /** 这首歌算不算"新"：本次会话刚同步进来的, 或者文件是一天内新放进来的 */
  function isNewSong(s) {
    const t = _newFiles.get(s.f);
    if (t) {
      if (Date.now() - t <= NEW_TAG_MS) return true;
      _newFiles.delete(s.f);
    }
    const mt = s.mt;
    return !!(mt && (Date.now() / 1000 - mt) < NEW_FILE_SEC);
  }

  /** 把新曲库换进来: 索引重建 + 当前队列重映射 + 全量重渲染 */
  function applyLibrary(lib) {
    const before = new Set(SONGS.map((s) => s.f));
    const oldCur = state.qIndex >= 0 ? state.queue[state.qIndex] : null;
    const oldFile = oldCur ? oldCur.f : "";
    const oldTitle = oldCur ? oldCur.t : "";
    const wasPlaying = state.playing && !audio.paused;

    LIB.stats = lib.stats || {};
    LIB.playlists = lib.playlists || [];
    LIB.artistCover = lib.artistCover || {};

    // 原地替换数组, 别处持有的 SONGS 引用才不会失效
    SONGS.length = 0;
    (lib.songs || []).forEach((s) => SONGS.push(s));

    artistStats.clear();
    SONGS.forEach((s) => {
      const a = artistStats.get(s.a) || { name: s.a, count: 0, cover: "", ids: [] };
      a.count++;
      a.ids.push(s);
      if (!a.cover && s.c) a.cover = s.c;
      artistStats.set(s.a, a);
    });
    artistList.length = 0;
    Array.from(artistStats.values()).sort((x, y) => y.count - x.count)
      .forEach((v) => artistList.push(v));
    SONG_BY_FILE.clear();
    SONGS.forEach((s) => SONG_BY_FILE.set(s.f, s));

    // 自动歌单的成员会变(新歌可能就该进"华语热歌"), 原地换内容
    PLAYLISTS.length = 0;
    buildPlaylists().forEach((p) => PLAYLISTS.push(p));

    // 队列里存的还是旧对象, 按文件名映射到新对象; 被删掉的直接踢掉
    const mapped = state.queue.map((s) => SONG_BY_FILE.get(s.f)).filter(Boolean);
    state.queue = mapped;
    state.qIndex = oldFile ? mapped.findIndex((s) => s.f === oldFile) : -1;
    if (oldFile && state.qIndex < 0) {
      // 正在播的那首被删了
      if (wasPlaying) { audio.pause(); audio.removeAttribute("src"); audio.load(); }
      state.playing = false;
    }

    // 今日推荐按新曲库重算: 新加的歌今天就有机会上首页
    _dp = { day: -1, list: [] };

    const added = SONGS.filter((s) => !before.has(s.f));
    const gone = Array.from(before).filter((f) => !SONG_BY_FILE.has(f));
    added.forEach((s) => _newFiles.set(s.f, Date.now()));

    // 歌库里记的是文件名, 歌被删了就把这条清掉, 免得点进去是空的
    let libChanged = false;
    MY.libraries.forEach((l) => {
      const keep = l.songs.filter((f) => SONG_BY_FILE.has(f));
      if (keep.length !== l.songs.length) { l.songs = keep; libChanged = true; }
    });
    if (libChanged) saveUser(true);

    renderStats();
    renderHero();
    renderPlaylists();
    renderArtists();
    renderFilters();
    renderMine();
    applyFilters();
    renderQueue();
    syncPlayUI();
    // 曲库同步后封面/歌名可能变了, 排行榜按新的 SONG_BY_FILE 重算一次
    if (statsOpen) renderRank();
    if (nowOpen) refreshNow(true);
    // 曲库实时更新后, 正开着的详情页也要换上新数据(歌库类型 renderMine 已刷过)
    if (detailOpen && detailState.type !== "lib") refreshDetail();

    if (oldFile && state.qIndex < 0) {
      toast(`《${oldTitle}》已从曲库移除`);
    } else if (added.length || gone.length) {
      const bits = [];
      if (added.length) bits.push(`新增 ${added.length} 首`);
      if (gone.length) bits.push(`移除 ${gone.length} 首`);
      toast("曲库已更新 · " + bits.join("、"));
    }
    return { added: added.length, gone: gone.length };
  }

  async function reloadLibrary(ts) {
    if (_applying) return null;
    _applying = true;
    setSyncHint("正在同步曲库…");
    try {
      const r = await fetch("/api/library?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return null;
      const lib = await r.json();
      const res = applyLibrary(lib);
      if (ts) _libTs = ts;
      return res;
    } catch (e) {
      return null;
    } finally {
      _applying = false;
      setSyncHint("");
    }
  }

  async function pollLibrary() {
    if (_applying) return;
    let v;
    try {
      const r = await fetch("/api/version?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return;
      v = await r.json();
    } catch (e) { return; }
    if (!v) return;
    if (v.building) { setSyncHint("正在同步曲库…"); return; }
    if (!v.ts || v.ts === _libTs) { setSyncHint(""); return; }
    if (!_libTs) { _libTs = v.ts; return; }   // 首次只记基线, 不折腾
    await reloadLibrary(v.ts);
  }

  // 桌面版后端重建完会主动喊一声, 比等下次轮询快
  window.__libraryUpdated = function () { pollLibrary(); };

  if (location.protocol === "http:" || location.protocol === "https:") {
    setTimeout(pollLibrary, 2200);
    setInterval(pollLibrary, 5000);
    // 从别的窗口切回来时立刻查一次, 别让用户盯着旧列表
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) pollLibrary();
    });
  }

  /* ---------------------------------------------------- 键盘快捷键 */
  document.addEventListener("keydown", (e) => {
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") {
      if (e.key === "Escape" && tag === "input") e.target.blur();
      return;
    }
    if (!$("#modalMask").classList.contains("hidden") || !$("#coverMask").classList.contains("hidden")) return;
    if (zzzOpen && window.ShiyinZZZ && window.ShiyinZZZ.hasModalOpen && window.ShiyinZZZ.hasModalOpen()) return;
    if (e.key === " ") { e.preventDefault(); toggle(); }
    else if (e.shiftKey && e.key === "ArrowRight") { e.preventDefault(); next(false); }
    else if (e.shiftKey && e.key === "ArrowLeft") { e.preventDefault(); prev(); }
    else if (e.key === "ArrowRight" && audio.duration) { audio.currentTime = Math.min(audio.duration, audio.currentTime + 5); }
    else if (e.key === "ArrowLeft" && audio.duration) { audio.currentTime = Math.max(0, audio.currentTime - 5); }
    else if (e.key === "/") { e.preventDefault(); searchInput.focus(); }
    else if (e.key === "m" || e.key === "M") $("#btnMute").click();
    else if (e.key === "]") stepRate(1);
    else if (e.key === "[") stepRate(-1);
  });

  /* ---------------------------------------------------- 初始化 */
  function initZzzModule() {
    if (!window.ShiyinZZZ || !window.ShiyinZZZ.init) return;
    window.ShiyinZZZ.init({
      toast,
      getUserZzz: () => MY.zzz,
      saveUserZzz: (data) => { MY.zzz = data; saveUser(); },
      isMusicPlaying: () => Boolean(state.playing),
      isOpen: () => zzzOpen,
    });
  }

  function init() {
    initDesktopPanel();
    loadUserData();          // 我的歌库 + 听歌时长 + 绝区零配队数据
    initZzzModule();
    if (!SONGS.length) {
      $("#songList").innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-3)">没有找到歌曲数据</div>';
      if (location.hash === "#zzz") openZzz();
      return;
    }
    renderStats();
    renderHero();
    renderPlaylists();
    renderMine();
    renderArtists();
    renderFilters();
    applyFilters();
    renderQueue();
    bindPlayButtons(document);
    syncPlayUI();
    $("#volume").dispatchEvent(new Event("input"));
    // 支持 #锚点 深链(如 #sectionLibrary / #zzz), 等内容渲染后再滚动
    if (location.hash === "#stats") openStats();
    else if (location.hash === "#now") openNow();
    else if (location.hash === "#zzz") openZzz();
    else if (location.hash) {
      try {
        const target = document.querySelector(location.hash);
        if (target) setTimeout(() => target.scrollIntoView({ behavior: "auto", block: "start" }), 260);
      } catch (e) { }
    }
  }
  init();

  // 桌面版: pywebview 的 API 是异步注入的, 就绪后再绑定
  if (window.__DESKTOP__) {
    const bind = () => {
      DESKTOP_API._api = window.pywebview.api;
      DESKTOP_API.ready = true;
      bindDesktopPanel();
      syncTitlebar();
    };
    if (window.pywebview && window.pywebview.api) bind();
    else window.addEventListener("pywebviewready", bind, { once: true });
  }

  // 暴露少量接口, 方便调试
  window.__lib = { state, SONGS, PLAYLISTS, similarSongs, artistList, MY,
    applyFilters, termsOf, songHits, pyOf, relevance, renderListenStat, fmtListen,
    dailyPicks, dayIndex, buildDaily, renderHero,
    openStats, closeStats, renderStatsPage, renderChart, dayEntries, statsDates, fmtHm,
    statsState: () => ({ open: statsOpen, range: statsRange, showAll: statsShowAllDays }),
    openZzz, closeZzz, setTheme, next, prev, resetNowPlayingUI,
    zzzState: () => Object.assign({ open: zzzOpen }, window.ShiyinZZZ ? window.ShiyinZZZ.getState() : {}),
    rankEntries, renderRank, bumpSongPlay, playRankSong,
    rankState: () => ({ range: rankRange }),
    openCollection, closeDetail, refreshDetail, playDetailSong, startQueue, detailState,
    detailInfo: () => ({ open: detailOpen, type: detailState.type, id: detailState.id,
      count: detailState.songs.length, title: detailState.title }),
    openNow, closeNow, refreshNow, parseLyrics, syncLyrics, loadLyrics, setLyricView,
    nowState: () => ({ open: nowOpen, file: nowTracked, lines: lyricLines.length,
      plain: lyricPlain, active: lyricActive, source: lyricSource }),
    buildWaveform, setVinylArt, syncTitlebar,
    startViz, stopViz,
    waveState: () => ({
      bars: $("#nowWaveBars") ? $("#nowWaveBars").children.length : 0,
      playedBars: $("#nowWavePlayed") ? $("#nowWavePlayed").children.length : 0,
      progress: $("#nowTrack") ? $("#nowTrack").style.getPropertyValue("--np-wave-p") : "",
      clip: $("#nowWavePlayed") ? getComputedStyle($("#nowWavePlayed")).clipPath : "",
      mode: vizMode, spectrumLive: vizSpectrumLive, tries: vizTries,
      ctxState: vizCtx ? vizCtx.state : null,
      tracks: vizStream ? vizStream.getAudioTracks().length : 0,
      live: $("#nowTrack") ? $("#nowTrack").classList.contains("live") : false,
      samples: [0, 10, 30, 60].map((i) => vizBarsIdle[i] ? vizBarsIdle[i].style.transform : ""),
      synced: vizBarsIdle.length > 0 && vizBarsPlayed.length > 0 &&
        vizBarsIdle[10] && vizBarsPlayed[10] &&
        vizBarsIdle[10].style.transform === vizBarsPlayed[10].style.transform }),
    vinylState: () => ({
      hasArt: $("#vinyl") ? $("#vinyl").classList.contains("has-art") : false,
      artSrc: $("#vinylArt") ? $("#vinylArt").getAttribute("src") : null,
      sleeve: $("#ttSleeve") ? $("#ttSleeve").innerHTML.slice(0, 100) : "",
      playing: $("#nowPage") ? $("#nowPage").classList.contains("is-playing") : false }),
    artistPhotoUrl,
    artistPhotoState: () => ({ total: Object.keys(ARTIST_PHOTOS).length,
      base: ARTIST_PHOTO_BASE }),
    // 自定义封面(调试/验收)
    customCoversState: () => ({
      base: USER_COVER_BASE,
      entries: Object.assign({}, MY.customCovers),
      songUrl: (f) => songCoverUrl(SONG_BY_FILE.get(f) || {}),
      libUrl: (id) => libCoverUrl(MY.libraries.find((l) => l.id === id) || {}),
    }),
    coverKeys: { song: coverKeySong, lib: coverKeyLib },
    openCoverPicker, closeCoverPicker, refreshCoverViews,
    // 调试: 模拟"已选好一张图", 走真实的 saveCoverImage 上传+落盘链路
    coverDebugPick: (dataUrl) => {
      if (!coverTarget) return false;
      coverPendingUrl = dataUrl;
      coverPreviewShow(dataUrl);
      const sv = $("#coverSave");
      if (sv) { sv.disabled = false; sv.textContent = "保存封面"; }
      return true;
    },
    coverTargetState: () => (coverTarget ? Object.assign({}, coverTarget) : null),
    setCustomCover: (key, file) => { MY.customCovers[key] = file; saveUser(true); refreshCoverViews(); },
    clearCustomCover: (key) => { delete MY.customCovers[key]; saveUser(true); refreshCoverViews(); },
    setTheme, toggleThemePop, applyGlass, refreshWallpaper,
    themes: () => THEMES.map((t) => t.id),
    themeState: () => ({ theme, open: themeOpen, glass,
      attr: document.documentElement.dataset.theme || null,
      wallId, wallReady: document.documentElement.classList.contains("wall-ready"),
      wallSolid: document.documentElement.classList.contains("wall-solid"),
      hint: $("#themeWallHint") ? $("#themeWallHint").textContent : "" }),
    setNowSkin, toggleSkinPop, nowSkins: () => NOW_SKINS.map((s) => s.id),
    nowSkinState: () => ({ skin: nowSkin, pop: skinOpen,
      attr: $("#nowPage") ? $("#nowPage").dataset.skin : null }),
    applyVolume, syncVolumeUI,
    volumeState: () => ({ volume: audio.volume, muted: audio.muted,
      now: Number($("#nowVolume") && $("#nowVolume").value),
      main: Number($("#volume") && $("#volume").value),
      label: $("#nowVolNum") ? $("#nowVolNum").textContent : "" }),
    injectLyrics: (text) => {                 // 仅调试: 模拟某首歌带词
      const s = nowCur(); if (!s) return false;
      lyricCache.set(s.f, { text: String(text), source: "lrc" });
      if (nowOpen) setLyricView(lyricCache.get(s.f), "");
      return true;
    } };
})();
