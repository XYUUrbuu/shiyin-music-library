/* ============================================================
   拾音 · 绝区零 3.4 配队终端核心模块 (window.ShiyinZZZ)
   完整迁移 first-try 配队算法、专武影画、54套排行、强度榜、
   代理人攻略/音擎推荐与信号搜索模拟，深度兼容拾音应用。
   ============================================================ */
(function () {
  "use strict";

  const DATA = window.ZZZ_DATA;
  if (!DATA) return;

  const ASSET_BASE = "zzz/assets/";
  const TIER_ORDER = ["T0", "T0.5", "T1", "T2", "T3", "T4"];
  const QUICK_IDS = ["sunbringer", "robin", "remielle", "ye", "clara", "yixuan"];
  const WEAPON_BONUS = 4;
  const WEAPON_STAR_BONUS = 1;
  const WEAPON_STARS = 5;
  const CINEMA_MILESTONE = [0, 0.5, 0.5, 0, 0.5, 0, 1];
  const FEATURED_AGENT_IDS = ["sunbringer", "robin", "remielle", "ye", "clara"];
  const HERO_ROTATE_MS = 6500;
  const GACHA_HISTORY_LIMIT = 24;
  const GACHA_S_RATE = 0.05;
  const GACHA_A_RATE = 0.25;
  const GACHA_PITY = 40;
  const RANK_TOP = 10;

  const ROSTER_PRESETS = [
    { id: "sunbringer", name: "挽昼结使", tag: "3.4 答案", ids: ["sunbringer", "nome", "robin"] },
    { id: "remi", name: "蕾米异常", tag: "T0 答案", ids: ["remielle", "pheonie", "verina"] },
    { id: "ye", name: "叶瞬光直伤", tag: "凛刃", ids: ["ye", "sunna", "ryuuon"] },
    { id: "clara", name: "锋御防线", tag: "锐暴升级", ids: ["clara", "roxie", "robin"] }
  ];

  const ELEMENT_META = {
    物理: { color: "#f6d365" },
    火: { color: "#ff7a45" },
    冰: { color: "#7cddff" },
    电: { color: "#b48cff" },
    以太: { color: "#ff79c6" },
    风: { color: "#7ee8a7" },
    燎源: { color: "#ff5a47" },
    流明: { color: "#e4ff6a" },
    凛刃: { color: "#8fe3ff" },
    玄墨: { color: "#b7a4ff" },
    烈霜: { color: "#9df3ff" }
  };
  const DEFAULT_ELEMENT = { color: "#d8ff3e" };

  const ELEMENT_ICONS = {
    物理: "physical", 火: "fire", 冰: "ice", 电: "electric", 以太: "ether",
    风: "wind", 燎源: "liaoyuan", 凛刃: "honed", 烈霜: "frost", 玄墨: "auric", 流明: "lumen"
  };
  const ROLE_ICONS = {
    异常: "anomaly", 强攻: "attack", 锋御: "edge", 击破: "stun",
    支援: "support", 命破: "rupture", 防护: "defense"
  };

  const ROLE_GUIDES = {
    强攻: {
      label: "站场主C",
      mechanic: "围绕强化特殊技与终结技建立输出窗口；需要击破位制造失衡、支援位放大增伤。",
      skill: "核心输出技 > 强化特殊技 > 终结技；普攻负责回能与衔接，闪避取消后摇。",
      tip: "非失衡期不要空交终结技，先让击破位打出失衡，再切入主C完成爆发。",
      team: "击破 + 强攻 + 支援"
    },
    击破: {
      label: "失衡发动机",
      mechanic: "失衡值效率优于个人面板，负责快速打空韧性条，为强攻与命破创造爆发窗口。",
      skill: "特殊技与连携技的失衡倍率优先；打进失衡后立刻让主C接管。",
      tip: "击破成功后别在原地补 buff，窗口期留给主C；平时注意韧性条与异常条同步。",
      team: "击破 + 强攻/命破 + 支援"
    },
    异常: {
      label: "异常核心",
      mechanic: "靠属性异常与紊乱持续滚雪球，需要平衡异常掌控、积蓄效率与双暴。",
      skill: "优先保证特殊技/连携的异常积蓄覆盖率，再补异常掌控与直伤面板。",
      tip: "先铺低倍率异常，再切主异常手触发紊乱；不要在异常将满时断档。",
      team: "异常 + 异常/支援 + 击破"
    },
    支援: {
      label: "团队增益",
      mechanic: "伤害增益、帷幕与快速支援是核心，技能覆盖率通常比个人输出更重要。",
      skill: "特殊技/支援技覆盖率优先，终结技按队伍循环插入。",
      tip: "在主C爆发前开增益，注意持续时间；后台角色也要保证能量回转。",
      team: "支援 + 强攻/异常 + 击破/防护"
    },
    防护: {
      label: "生存与容错",
      mechanic: "用护盾、减伤与抗打断稳住站场，部分防护角色还能提供全队增伤。",
      skill: "护盾/格挡与核心被动优先，输出技能按资源补。",
      tip: "在精英怪开大或高压波次前补盾；利用格挡/弹反节奏换输出窗口。",
      team: "防护 + 主C + 支援"
    },
    命破: {
      label: "破韧专家",
      mechanic: "命破伤害与贯穿机制对护盾、高韧性目标收益极高，环境对策属性强。",
      skill: "命破技与贯穿收益优先；配合击破位缩短处理时间。",
      tip: "确认目标有护盾或高韧性再上场，普通环境不必强行堆命破。",
      team: "命破 + 击破/支援 + 增益"
    },
    锋御: {
      label: "防御转模输出",
      mechanic: "把防御与护盾收益转化为站场伤害，站场时间越长、增益铺得越满，收益越高。",
      skill: "防御转模相关核心被动与特殊技优先，双暴按转模公式补。",
      tip: "让提供防御/穿透的辅助先铺 buff，再切锋御站场叠层输出。",
      team: "锋御 + 增益支援 + 击破"
    }
  };

  const ELEMENT_GUIDES = {
    物理: { mechanic: "物理直伤稳定，强击可以打断敌人；面对低物抗目标时压制力强。", tip: "用强击打断关键动作，别在敌人高物抗阶段硬打。" },
    火: { mechanic: "灼烧持续伤害适合长线作战，火异常队靠灼蚀与紊乱叠加收益。", tip: "先铺灼烧再让主C引爆，避免在灼烧断档时交爆发。" },
    冰: { mechanic: "冻结提供控场，碎冰负责爆发，适合需要限制敌人行动的环境。", tip: "冻结期间集中输出，解冻前预留爆发与换人节奏。" },
    电: { mechanic: "感电提供持续伤害与打断，适合高频、多段输出节奏。", tip: "高频角色更容易维持感电覆盖，注意异常掌控阈值。" },
    以太: { mechanic: "侵蚀降低抗性，泛用性高，适合快速支援与减抗体系。", tip: "先上侵蚀再交接主C，减抗覆盖率决定队伍上限。" },
    风: { mechanic: "风化与聚怪让分散敌人集中处理，适合群怪环境。", tip: "聚怪后立刻交范围爆发，别让敌人重新散开。" },
    燎源: { mechanic: "燎源是高阶火系特殊属性，通过全队毁伤积攒愿火并施加烬痕，释放强化特殊技与双终结技引爆烬灭结算高额爆发。", tip: "先让队友铺好护盾增益与失衡窗口，再切燎源主C消耗愿火连发强化特殊技与双终结技。" },
    流明: { mechanic: "流明体系强调后台协同与团队增益，适合围绕核心输出构建循环。", tip: "把握后台技能的触发窗口，让增益覆盖主C爆发。" },
    凛刃: { mechanic: "凛刃是特殊直伤属性，强调形态切换与终结技窗口。", tip: "在形态切换前攒好资源，把强化技与终结技压进失衡窗口。" },
    玄墨: { mechanic: "玄墨是命破向特殊属性，对护盾与高韧目标有额外压制。", tip: "优先处理带盾目标，配合击破位快速破局。" },
    烈霜: { mechanic: "烈霜兼顾控场与爆发，霜灼在长线战斗中收益稳定。", tip: "保持烈霜积蓄不断档，在霜灼结算前预留爆发。" }
  };

  const TIER_GUIDE_NOTE = {
    T0: "版本答案，围绕其建队的优先级最高。",
    "T0.5": "强势核心，缺角时也能稳定出场。",
    T1: "稳定可用，适配面广，按队伍需要投入。",
    T2: "环境对策，建议根据敌人机制选用。",
    T3: "过渡/真爱位，资源充足时再培养。",
    T4: "开服老将，适合收藏或特定玩法。"
  };

  const GACHA_RARITY = {
    S: { color: "#ffd76a", label: "S-RANK", stars: 5 },
    A: { color: "#c89bff", label: "A-RANK", stars: 4 },
    B: { color: "#8fb2c9", label: "B-RANK", stars: 3 }
  };

  const GRADE_ACCENT = {
    "S+": "#d8ff3e", S: "#5ce1ff", "A+": "#ff6eb0", A: "#b7c2ff", "B+": "#cbd5e1", B: "#94a3b8"
  };

  const charById = new Map(DATA.characters.map((c) => [c.id, c]));
  const pairIndex = new Map();
  Object.entries(DATA.pairBonus || {}).forEach(([key, value]) => {
    const [a, b] = key.split("|");
    if (!a || !b) return;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    pairIndex.set(k, Math.max(pairIndex.get(k) || 0, value));
  });

  const GUIDE_ORDER = DATA.characters
    .slice()
    .sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));

  const ROSTER_ELEMENTS = [
    "all",
    ...Object.keys(ELEMENT_META).filter((el) => DATA.characters.some((c) => c.element === el))
  ];
  const ROSTER_ROLES = ["all", "强攻", "击破", "异常", "支援", "防护", "命破", "锋御"]
    .filter((role) => role === "all" || DATA.characters.some((c) => c.role === role));

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }
  function avatarBg(color) {
    return `radial-gradient(120% 95% at 72% 6%, rgba(${hexToRgb(color)}, 0.34), transparent 64%), linear-gradient(160deg, #1a2134, #0d111c 68%)`;
  }
  Object.values(ELEMENT_META).forEach((m) => { m.bg = avatarBg(m.color); });

  const normalize = (v) => String(v || "").toLowerCase().replace(/[\s·•.\-_—–]/g, "");
  const SEARCH_INDEX = DATA.characters.map((c, order) => ({
    c,
    order,
    texts: [c.name, c.pinyin, ...(c.aliases || []), c.id].map(normalize).filter(Boolean)
  }));

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
  const elementMeta = (c) => ELEMENT_META[c && c.element] || DEFAULT_ELEMENT;
  const tierScoreOf = (id) => {
    const c = charById.get(id);
    return c ? (DATA.tierScore[c.tier] || 60) : 60;
  };
  const engineImgUrl = (img) => {
    if (!img) return "";
    if (img.startsWith("zzz/") || img.startsWith("/") || img.startsWith("http")) return img;
    return "zzz/" + img;
  };

  /* ── runtime state ───────────────────────────────────── */
  let bridge = {
    toast: () => {},
    getUserZzz: () => null,
    saveUserZzz: () => {},
    isMusicPlaying: () => false,
    isOpen: () => false
  };
  let initialized = false;
  let dirtySinceBoot = false;
  let generationSerial = 0;
  let rankTeams = [];
  let rankDirty = true;

  const state = {
    activeTab: "builder",
    selected: [],
    investments: {},
    count: 2,
    mode: "split",
    suggestionList: [],
    activeSuggestion: -1,
    rosterElement: "all",
    rosterRole: "all",
    rosterQuery: "",
    rosterOnlySelected: false,
    investCollapsed: false,
    rankRole: "all",
    rankExpanded: false,
    rankAgent: null,
    rankAgentQuery: "",
    view: null,
    generated: false,
    refreshTimer: null,
    loading: false,
    guideId: null
  };

  const heroState = {
    entries: [],
    index: 0,
    timer: null,
    hovered: false,
    focused: false,
    blocked: false
  };

  const gachaState = {
    featured: "sunbringer",
    pity: 0,
    total: 0,
    session: null,
    phase: "idle",
    timers: [],
    freqTimer: null,
    noiseFrame: null,
    filmActive: false,
    filmToken: 0,
    lastCount: 1,
    history: []
  };

  const $id = (id) => document.getElementById(id);
  let els = {};

  function collectEls() {
    els = {
      page: $id("zzzPage"),
      headerCount: $id("zzzHeaderCount"),
      statAgents: $id("zzzStatAgents"),
      statTeams: $id("zzzStatTeams"),
      startBuild: $id("zzzStartBuild"),
      heroDemo: $id("zzzHeroDemo"),
      heroShare: $id("zzzHeroShare"),
      heroVisual: $id("zzzHeroVisual"),
      heroStage: $id("zzzHeroStage"),
      heroSlides: $id("zzzHeroSlides"),
      heroMeta: $id("zzzHeroMeta"),
      heroThumbs: $id("zzzHeroThumbs"),
      heroPrev: $id("zzzHeroPrev"),
      heroNext: $id("zzzHeroNext"),
      heroCounter: $id("zzzHeroCounter"),
      heroIndex: $id("zzzHeroIndex"),
      heroGhost: $id("zzzHeroGhost"),
      heroTeamName: $id("zzzHeroTeamName"),
      heroTeamScore: $id("zzzHeroTeamScore"),
      heroMetrics: $id("zzzHeroMetrics"),
      tabsBar: $id("zzzTabsBar"),
      tabBadgeBuilder: $id("zzzTabBadgeBuilder"),
      tabBadgeRank: $id("zzzTabBadgeRank"),
      tabBadgeGacha: $id("zzzTabBadgeGacha"),
      quickGen: $id("zzzQuickGen"),
      deckStatus: $id("zzzDeckStatus"),
      selectedCount: $id("zzzSelectedCount"),
      clearSelected: $id("zzzClearSelected"),
      diceBtn: $id("zzzDiceBtn"),
      input: $id("zzzAgentInput"),
      searchWrap: $id("zzzSearchBox"),
      suggestions: $id("zzzSuggestions"),
      selectedChips: $id("zzzSelectedChips"),
      quickPicks: $id("zzzQuickPicks"),
      poolCoverage: $id("zzzPoolCoverage"),
      presetGrid: $id("zzzPresetGrid"),
      teamCount: $id("zzzTeamCount"),
      teamMode: $id("zzzTeamMode"),
      countHint: $id("zzzCountHint"),
      modeHint: $id("zzzModeHint"),
      generateBtn: $id("zzzGenerateBtn"),
      generateLabel: $id("zzzGenerateLabel"),
      investShell: $id("zzzInvestShell"),
      investToggle: $id("zzzInvestToggle"),
      investGrid: $id("zzzInvestGrid"),
      investWeaponCount: $id("zzzInvestWeaponCount"),
      investCineSum: $id("zzzInvestCineSum"),
      rosterSearch: $id("zzzRosterSearch"),
      rosterOnly: $id("zzzRosterOnly"),
      rosterSelectedMini: $id("zzzRosterSelectedMini"),
      rosterVisible: $id("zzzRosterVisible"),
      rosterFilters: $id("zzzRosterFilters"),
      rosterGrid: $id("zzzRosterGrid"),
      resultsSection: $id("zzzResultsSection"),
      summaryActions: $id("zzzSummaryActions"),
      shareBtn: $id("zzzShareBtn"),
      regenerateBtn: $id("zzzRegenerateBtn"),
      copyBtn: $id("zzzCopyBtn"),
      summary: $id("zzzSummary"),
      resultsNotice: $id("zzzResultsNotice"),
      results: $id("zzzResults"),
      pullPlan: $id("zzzPullPlan"),
      emptyState: $id("zzzEmptyState"),
      rankFilters: $id("zzzRankFilters"),
      rankMeta: $id("zzzRankMeta"),
      rankExpand: $id("zzzRankExpand"),
      rankAgentSearch: $id("zzzRankAgentSearch"),
      rankAgents: $id("zzzRankAgents"),
      rankFocus: $id("zzzRankFocus"),
      rankList: $id("zzzRankList"),
      tierAddTop: $id("zzzTierAddTop"),
      tierDistribution: $id("zzzTierDistribution"),
      tierList: $id("zzzTierList"),
      gachaSelect: $id("zzzGachaSelect"),
      gachaPoolNote: $id("zzzGachaPoolNote"),
      gachaPityCount: $id("zzzGachaPityCount"),
      gachaPityRemain: $id("zzzGachaPityRemain"),
      gachaPityTrack: $id("zzzGachaPityTrack"),
      gachaPityFill: $id("zzzGachaPityFill"),
      gachaPull1: $id("zzzGachaPull1"),
      gachaPull10: $id("zzzGachaPull10"),
      gachaDemo: $id("zzzGachaDemo"),
      gachaFeatured: $id("zzzGachaFeatured"),
      gachaFeaturedImg: $id("zzzGachaFeaturedImg"),
      gachaFeaturedName: $id("zzzGachaFeaturedName"),
      gachaFeaturedTitle: $id("zzzGachaFeaturedTitle"),
      gachaTotal: $id("zzzGachaTotal"),
      gachaHistoryClear: $id("zzzGachaHistoryClear"),
      gachaHistoryList: $id("zzzGachaHistoryList"),
      guideModal: $id("zzzGuideModal"),
      guidePanel: $id("zzzGuidePanel"),
      guideClose: $id("zzzGuideClose"),
      guideWatermark: $id("zzzGuideWatermark"),
      guideArtImg: $id("zzzGuideArtImg"),
      guideArtKicker: $id("zzzGuideArtKicker"),
      guideTitle: $id("zzzGuideTitle"),
      guideArtTitle: $id("zzzGuideArtTitle"),
      guideArtTags: $id("zzzGuideArtTags"),
      guideScroll: $id("zzzGuideScroll"),
      guideContent: $id("zzzGuideContent"),
      guidePrev: $id("zzzGuidePrev"),
      guideNext: $id("zzzGuideNext"),
      guideSelect: $id("zzzGuideSelect"),
      gachaModal: $id("zzzGachaModal"),
      gachaScreen: $id("zzzGachaScreen"),
      gachaNoise: $id("zzzGachaNoise"),
      gachaFilm: $id("zzzGachaFilm"),
      gachaHudPity: $id("zzzGachaHudPity"),
      gachaFootPity: $id("zzzGachaFootPity"),
      gachaMuteBtn: $id("zzzGachaMuteBtn"),
      gachaSkip: $id("zzzGachaSkip"),
      gachaClose: $id("zzzGachaClose"),
      gachaSearch: $id("zzzGachaSearch"),
      gachaFreq: $id("zzzGachaFreq"),
      gachaStatus: $id("zzzGachaStatus"),
      gachaFlash: $id("zzzGachaFlash"),
      gachaReveal: $id("zzzGachaReveal"),
      gachaRank: $id("zzzGachaRank"),
      gachaRevealImg: $id("zzzGachaRevealImg"),
      gachaRevealKicker: $id("zzzGachaRevealKicker"),
      gachaStageTitle: $id("zzzGachaStageTitle"),
      gachaRevealTitle: $id("zzzGachaRevealTitle"),
      gachaRevealTags: $id("zzzGachaRevealTags"),
      gachaStars: $id("zzzGachaStars"),
      gachaActions: $id("zzzGachaActions"),
      gachaResults: $id("zzzGachaResults"),
      gachaResultCount: $id("zzzGachaResultCount"),
      gachaResultGrid: $id("zzzGachaResultGrid"),
      gachaResultActions: $id("zzzGachaResultActions"),
      copyModal: $id("zzzCopyModal"),
      copyText: $id("zzzCopyText"),
      copyClose: $id("zzzCopyClose"),
      copyDone: $id("zzzCopyDone")
    };
  }

  /* ── helpers ─────────────────────────────────────────── */
  function toast(msg) {
    if (bridge && bridge.toast) bridge.toast(msg);
  }

  function randomFloat() {
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] / 4294967296;
    }
    return Math.random();
  }

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(randomFloat() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function monogramOf(c) {
    const clean = c.name.replace(/[「」·&\s]/g, "");
    return /^\d/.test(clean) ? clean.slice(0, 2) : Array.from(clean)[0] || "?";
  }

  function avatarMarkup(c, sizeClass = "s28") {
    const meta = elementMeta(c);
    return `<span class="zzz-av ${sizeClass}" style="--el:${meta.color};--av-bg:${meta.bg}">
      <span class="zzz-av-fb" aria-hidden="true">${esc(monogramOf(c))}</span>
      <img src="${ASSET_BASE}portraits/${c.id}.webp" alt="" loading="lazy" decoding="async">
    </span>`;
  }

  function glyphIcon(kind, file, label, extraClass = "") {
    if (!file) return "";
    const folder = kind === "el" ? "attributes" : "roles";
    return `<img class="zzz-glyph${extraClass ? " " + extraClass : ""}" src="${ASSET_BASE}icons/${folder}/${file}.webp" alt="" title="${esc(label)}" width="14" height="14" decoding="async">`;
  }
  const elementIcon = (el, cls = "") => glyphIcon("el", ELEMENT_ICONS[el], `${el}属性`, cls);
  const roleIcon = (role, cls = "") => glyphIcon("role", ROLE_ICONS[role], role, cls);

  function investmentOf(id) {
    if (!state.selected.includes(id)) return { weapon: false, weaponStars: 1, cinema: 0 };
    const saved = state.investments[id];
    if (!saved) return { weapon: false, weaponStars: 1, cinema: 0 };
    return {
      weapon: Boolean(saved.weapon),
      weaponStars: clamp(Math.round(Number(saved.weaponStars) || 1), 1, WEAPON_STARS),
      cinema: clamp(Math.round(Number(saved.cinema) || 0), 0, 6)
    };
  }

  function investmentBonus(id) {
    const inv = investmentOf(id);
    let bonus = inv.weapon ? WEAPON_BONUS + (inv.weaponStars - 1) * WEAPON_STAR_BONUS : 0;
    for (let lv = 1; lv <= inv.cinema; lv += 1) bonus += 1 + CINEMA_MILESTONE[lv];
    return bonus;
  }

  const effectiveTierScoreOf = (id) => tierScoreOf(id) + investmentBonus(id);

  function pairOf(a, b) {
    if (!a || !b || a === b) return 0;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    return pairIndex.get(key) || 0;
  }
  function pairSum(ids) {
    let total = 0;
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) total += pairOf(ids[i], ids[j]);
    }
    return total;
  }
  const avgEffectiveTier = (ids) => (ids.length ? ids.reduce((s, id) => s + effectiveTierScoreOf(id), 0) / ids.length : 60);
  function supportIndex(ids) {
    let v = 0;
    ids.forEach((id) => {
      const c = charById.get(id);
      if (!c) return;
      if (c.role === "支援") v += 2;
      else if (c.role === "防护") v += 1.6;
      else if (c.role === "击破") v += 0.7;
    });
    return v;
  }
  const signature = (team) => team.members.slice().sort().join("|");
  const teamTotal = (st, sy, co) => Number((st * 0.48 + sy * 0.32 + co * 0.2).toFixed(1));
  function gradeFor(total) {
    if (total >= 94) return "S+";
    if (total >= 89) return "S";
    if (total >= 84) return "A+";
    if (total >= 79) return "A";
    if (total >= 73) return "B+";
    return "B";
  }

  /* ── persistence (bridges cleanly into 拾音 MY.zzz) ──── */
  function serializeState() {
    const investments = {};
    Object.entries(state.investments).forEach(([id, v]) => {
      if (!v || (!v.weapon && !v.cinema)) return;
      if (!state.selected.includes(id)) return;
      investments[id] = {
        weapon: Boolean(v.weapon),
        weaponStars: clamp(Math.round(Number(v.weaponStars) || 1), 1, WEAPON_STARS),
        cinema: clamp(Math.round(Number(v.cinema) || 0), 0, 6)
      };
    });
    return {
      selected: state.selected.slice(),
      investments,
      count: state.count,
      mode: state.mode,
      gacha: {
        featured: gachaState.featured,
        pity: gachaState.pity,
        total: gachaState.total,
        history: gachaState.history.slice(0, GACHA_HISTORY_LIMIT)
      }
    };
  }

  function persist(markDirty = true) {
    if (markDirty) dirtySinceBoot = true;
    const payload = serializeState();
    try { bridge.saveUserZzz(payload); } catch (e) {}
  }

  function hydrate(raw, rerender = false) {
    if (!raw || typeof raw !== "object") return;
    if (Array.isArray(raw.selected)) {
      state.selected = [...new Set(raw.selected)].filter((id) => charById.has(id));
    }
    if ([1, 2, 3].includes(Number(raw.count))) state.count = Number(raw.count);
    if (raw.mode === "split" || raw.mode === "variants") state.mode = raw.mode;
    state.investments = {};
    if (raw.investments && typeof raw.investments === "object") {
      state.selected.forEach((id) => {
        const v = raw.investments[id];
        if (!v || typeof v !== "object") return;
        const weapon = Boolean(v.weapon);
        const weaponStars = clamp(Math.round(Number(v.weaponStars) || 1), 1, WEAPON_STARS);
        const cinema = clamp(Math.round(Number(v.cinema) || 0), 0, 6);
        if (weapon || cinema) state.investments[id] = { weapon, weaponStars, cinema };
      });
    }
    const g = raw.gacha;
    if (g && typeof g === "object") {
      if (g.featured && charById.has(g.featured)) gachaState.featured = g.featured;
      gachaState.pity = clamp(Math.round(Number(g.pity) || 0), 0, GACHA_PITY - 1);
      gachaState.total = Math.max(0, Math.round(Number(g.total) || 0));
      if (Array.isArray(g.history)) {
        gachaState.history = g.history
          .filter((item) => item && charById.has(item.id) && GACHA_RARITY[item.rarity])
          .slice(0, GACHA_HISTORY_LIMIT);
      }
    }
    if (rerender && initialized) {
      renderChips();
      setCount(state.count, false, false);
      setMode(state.mode, false, false);
      updateGachaUI();
      renderGachaHistory();
    }
  }

  /* ── tab switcher ────────────────────────────────────── */
  function markRankDirty() {
    if (state.activeTab === "rank") {
      rankDirty = false;
      renderRankList();
    } else {
      rankDirty = true;
      if (els.tabBadgeRank) els.tabBadgeRank.textContent = `${DATA.teams.length} 套`;
    }
  }

  function switchTab(tab, scrollTop = false) {
    const valid = ["builder", "rank", "tier", "gacha", "intel"];
    if (!valid.includes(tab)) return;
    state.activeTab = tab;
    if (els.tabsBar) {
      els.tabsBar.querySelectorAll("[data-zzz-tab]").forEach((btn) => {
        const active = btn.dataset.zzzTab === tab;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", String(active));
      });
    }
    if (els.page) {
      els.page.querySelectorAll("[data-zzz-panel]").forEach((panel) => {
        panel.classList.toggle("hidden", panel.dataset.zzzPanel !== tab);
      });
    }
    if (tab === "rank" && rankDirty) {
      rankDirty = false;
      renderRankList();
    }
    if (els.tabsBar) {
      const top = els.tabsBar.getBoundingClientRect().top;
      if (scrollTop || top < 60) {
        els.tabsBar.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }

  /* ── clipboard & copy ────────────────────────────────── */
  function fallbackCopy(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    area.remove();
    return ok;
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try { return fallbackCopy(text); } catch (e) { return false; }
  }

  function openCopyFallback(text) {
    if (!els.copyModal || !els.copyText) return;
    els.copyText.value = text;
    els.copyModal.classList.remove("hidden");
    syncBodyModalLock();
    setTimeout(() => {
      els.copyText.focus();
      els.copyText.select();
      els.copyText.scrollTop = 0;
    }, 40);
  }

  function closeCopyModal() {
    if (!els.copyModal || els.copyModal.classList.contains("hidden")) return;
    els.copyModal.classList.add("hidden");
    syncBodyModalLock();
  }

  function buildPoolShareText() {
    const names = state.selected.map((id) => {
      const c = charById.get(id);
      if (!c) return id;
      const inv = investmentOf(id);
      const tag = [inv.weapon ? `专武★${inv.weaponStars}` : "", inv.cinema ? `C${inv.cinema}` : ""].filter(Boolean).join("/");
      return tag ? `${c.name}(${tag})` : c.name;
    });
    const modeLabel = state.mode === "split" ? "多队分配" : "方案对比";
    return names.length
      ? `绝区零 ${DATA.version} 角色池（${names.length} 名｜${state.count} 队 · ${modeLabel}）：\n${names.join("、")}`
      : `绝区零 ${DATA.version} 配队终端（空池 · 版本答案模式｜${state.count} 队）`;
  }

  async function copySharePool() {
    const text = buildPoolShareText();
    if (await copyToClipboard(text)) {
      toast("角色池摘要已复制到剪贴板");
      return;
    }
    openCopyFallback(text);
    toast("已打开手动复制窗口");
  }

  function buildTeamText(team) {
    const members = team.members.map((id) => {
      const c = charById.get(id);
      if (!c) return id;
      const inv = investmentOf(id);
      const label = [inv.weapon ? `专武★${inv.weaponStars}` : "", inv.cinema ? `影画${inv.cinema}` : ""].filter(Boolean).join("·");
      return `${c.name}（${c.element}·${c.role}${label ? `｜${label}` : ""}）`;
    }).join(" / ");
    return [
      `绝区零 ${DATA.version} 配队 · ${team.name}`,
      `评级：${team.grade} ${team.total.toFixed(1)} ｜ 强度 ${Math.round(team.strength)} / 协同 ${Math.round(team.synergy)} / 容错 ${Math.round(team.comfort)}`,
      `成员：${members}`,
      `操作轴：${team.rotation}`,
      `说明：${team.desc}`
    ].join("\n");
  }

  async function copyTeam(index) {
    const team = state.view && state.view.teams && state.view.teams[index];
    if (!team) return;
    const text = buildTeamText(team);
    if (await copyToClipboard(text)) toast(`「${team.name}」已复制`);
    else openCopyFallback(text);
  }

  function buildCopyText() {
    const view = state.view;
    if (!view) return "";
    const lines = [
      `绝区零 ${DATA.version} 配队方案`,
      `模式：${view.mode === "split" ? "多队分配（角色不重复）" : "方案对比（围绕首位角色）"}`
    ];
    if (view.selected.length) {
      lines.push(`已选角色：${view.selected.map((id) => (charById.get(id) || {}).name || id).join("、")}`);
    }
    lines.push("");
    view.teams.forEach((team, idx) => {
      const members = team.members.map((id) => {
        const c = charById.get(id);
        if (!c) return id;
        const inv = investmentOf(id);
        const label = [inv.weapon ? `专武★${inv.weaponStars}` : "", inv.cinema ? `影画${inv.cinema}` : ""].filter(Boolean).join("·");
        return `${c.name}（${c.element}·${c.role}${label ? `｜${label}` : ""}）`;
      }).join(" / ");
      lines.push(`【队伍 ${idx + 1}】${team.name}｜${team.grade} ${team.total.toFixed(1)}`);
      lines.push(`成员：${members}`);
      lines.push(`说明：${team.desc}`);
      lines.push(`操作：${team.rotation}`);
      if (team.adjusted) lines.push("备注：已手动调整替补");
      lines.push("");
    });
    lines.push(`数据：绝区零 ${DATA.version} 社区环境强度 · 拾音内置配队终端`);
    return lines.join("\n");
  }

  async function copyPlan() {
    if (!state.view) { toast("请先生成配队"); return; }
    const text = buildCopyText();
    if (await copyToClipboard(text)) toast("配队方案已复制");
    else openCopyFallback(text);
  }

  /* ── indicators / coverage / presets ─────────────────── */
  function updateSelectionIndicators() {
    const n = state.selected.length;
    if (els.headerCount) els.headerCount.textContent = String(n);
    if (els.rosterSelectedMini) els.rosterSelectedMini.textContent = String(n);
    if (els.tabBadgeBuilder) {
      els.tabBadgeBuilder.textContent = state.view && state.view.teams.length
        ? `${n} 人 · ${state.view.teams.length} 队`
        : `${n} 人`;
    }
    if (els.deckStatus) {
      const possible = Math.min(3, Math.floor(n / 3));
      els.deckStatus.textContent = n
        ? `${String(n).padStart(2, "0")} SELECTED · ${possible ? `可组 ${possible} 队` : `差 ${3 - n} 人`}`
        : "STANDBY · 空池";
    }
  }

  function renderPoolCoverage() {
    if (!els.poolCoverage) return;
    const picked = state.selected.map((id) => charById.get(id)).filter(Boolean);
    if (!picked.length) {
      els.poolCoverage.innerHTML = `
        <div class="zzz-cov-head"><span class="mono">POOL ANALYSIS</span><span class="zzz-cov-badge">空池 · 版本答案</span></div>
        <p class="zzz-cov-empty">选 3 名以上可从池内智能拆队；留空直接生成 ${esc(DATA.version)} 版本答案。</p>`;
      return;
    }
    const elCounts = new Map();
    const roleCounts = new Map();
    picked.forEach((c) => {
      elCounts.set(c.element, (elCounts.get(c.element) || 0) + 1);
      roleCounts.set(c.role, (roleCounts.get(c.role) || 0) + 1);
    });
    const elements = [...elCounts.entries()].sort((a, b) => b[1] - a[1]);
    const possible = Math.min(3, Math.floor(picked.length / 3));
    const ready = picked.length >= 3;
    const segs = elements.map(([el, cnt]) => {
      const m = ELEMENT_META[el] || DEFAULT_ELEMENT;
      return `<i style="width:${((cnt / picked.length) * 100).toFixed(2)}%;background:${m.color}" title="${esc(el)} ×${cnt}"></i>`;
    }).join("");
    const roleTags = [...roleCounts.entries()].map(([role, cnt]) =>
      `<span class="zzz-cov-tag">${roleIcon(role, "sm")}${esc(role)}<b>${cnt}</b></span>`
    ).join("");
    els.poolCoverage.innerHTML = `
      <div class="zzz-cov-head">
        <span class="mono">POOL ANALYSIS · ${picked.length} 名</span>
        <span class="zzz-cov-badge${ready ? " is-ready" : ""}">${ready ? `可组 ${possible} 支队` : `还差 ${3 - picked.length} 名`}</span>
      </div>
      <div class="zzz-cov-bar">${segs}</div>
      <div class="zzz-cov-tags">${roleTags}</div>`;
  }

  function renderPresets() {
    if (!els.presetGrid) return;
    els.presetGrid.innerHTML = ROSTER_PRESETS.map((preset, idx) => {
      const agents = preset.ids.map((id) => charById.get(id)).filter(Boolean);
      return `<button type="button" class="zzz-preset-btn" data-preset="${idx}" title="载入「${esc(preset.name)}」">
        <div class="zzz-preset-top"><b>${esc(preset.name)}</b><small>${esc(preset.tag)}</small></div>
        <div class="zzz-preset-avs">${agents.map((c) => avatarMarkup(c, "s24")).join("")}</div>
      </button>`;
    }).join("");
    renderPresetStates();
  }

  function renderPresetStates() {
    if (!els.presetGrid) return;
    els.presetGrid.querySelectorAll("[data-preset]").forEach((btn) => {
      const p = ROSTER_PRESETS[Number(btn.dataset.preset)];
      const active = Boolean(p) && p.ids.every((id) => state.selected.includes(id));
      btn.classList.toggle("is-active", active);
    });
  }

  function applyPreset(preset, { generate = false } = {}) {
    if (!preset) return;
    state.selected = preset.ids.filter((id) => charById.has(id));
    state.investments = Object.fromEntries(
      Object.entries(state.investments).filter(([id]) => state.selected.includes(id))
    );
    if (els.input) { els.input.value = ""; closeSuggestions(); }
    if (generate) setCount(1, false);
    afterSelectionChange();
    renderRoster();
    if (generate) {
      switchTab("builder");
      requestGeneration({ scroll: true });
    } else {
      toast(`已载入「${preset.name}」，可继续增删角色`);
    }
  }

  function fillRandomPool() {
    const picks = shuffle(DATA.characters).slice(0, Math.min(9, DATA.characters.length)).map((c) => c.id);
    state.selected = picks;
    state.investments = {};
    if (els.input) { els.input.value = ""; closeSuggestions(); }
    afterSelectionChange();
    renderRoster();
    toast("已随机抽取 9 名代理人，点击「生成配队」查看方案");
  }

  function addManyAgents(ids, label) {
    let added = 0;
    ids.forEach((id) => {
      if (charById.has(id) && !state.selected.includes(id)) {
        state.selected.push(id);
        added += 1;
      }
    });
    if (!added) { toast(`${label} 代理人已全部在角色池中`); return; }
    afterSelectionChange();
    renderRoster();
    toast(`已加入 ${added} 名 ${label} 代理人`);
  }

  /* ── search suggestions ──────────────────────────────── */
  function searchCharacters(raw) {
    const q = normalize(raw);
    if (!q) {
      return DATA.characters.slice()
        .sort((a, b) => (DATA.tierScore[b.tier] || 0) - (DATA.tierScore[a.tier] || 0))
        .slice(0, 8);
    }
    const matches = [];
    SEARCH_INDEX.forEach((entry) => {
      let best = 0;
      entry.texts.forEach((t) => {
        if (t === q) best = Math.max(best, 120);
        else if (t.startsWith(q)) best = Math.max(best, 92);
        else if (t.includes(q)) best = Math.max(best, 58);
      });
      if (best) matches.push({ c: entry.c, score: best + (DATA.tierScore[entry.c.tier] || 0) * 0.08 - entry.order * 0.01 });
    });
    matches.sort((a, b) => b.score - a.score);
    return matches.slice(0, 9).map((m) => m.c);
  }

  function openSuggestions(q) {
    state.suggestionList = searchCharacters(q);
    state.activeSuggestion = normalize(q) && state.suggestionList.length ? 0 : -1;
    paintSuggestions();
    if (els.suggestions) els.suggestions.hidden = false;
    if (els.input) els.input.setAttribute("aria-expanded", "true");
  }

  function closeSuggestions() {
    if (els.suggestions) els.suggestions.hidden = true;
    if (els.input) els.input.setAttribute("aria-expanded", "false");
    state.activeSuggestion = -1;
  }

  function paintSuggestions() {
    if (!els.suggestions) return;
    if (!state.suggestionList.length) {
      els.suggestions.innerHTML = '<div class="zzz-sug-empty">没有找到对应代理人，换个名字或拼音试试。</div>';
      return;
    }
    els.suggestions.innerHTML = state.suggestionList.map((c, idx) => {
      const sel = state.selected.includes(c.id);
      return `<button type="button" class="zzz-sug-item${sel ? " is-selected" : ""}${idx === state.activeSuggestion ? " is-active" : ""}" data-sug-id="${c.id}" role="option">
        ${avatarMarkup(c, "s28")}
        <span class="zzz-sug-main">
          <b>${esc(c.name)}${c.isNew ? '<span class="zzz-new-flag">NEW</span>' : ""}</b>
          <small>${elementIcon(c.element, "sm")}${roleIcon(c.role, "sm")}${esc(c.element)} · ${esc(c.role)} / ${esc(c.faction)}</small>
        </span>
        <span class="zzz-sug-tier">${esc(c.tier)}</span>
        <span class="zzz-sug-add">${sel ? "✓" : "+"}</span>
      </button>`;
    }).join("");
  }

  function moveSuggestion(dir) {
    if (!state.suggestionList.length) return;
    const len = state.suggestionList.length;
    state.activeSuggestion = (state.activeSuggestion + dir + len) % len;
    const nodes = els.suggestions.querySelectorAll(".zzz-sug-item");
    nodes.forEach((n, i) => n.classList.toggle("is-active", i === state.activeSuggestion));
    if (nodes[state.activeSuggestion]) nodes[state.activeSuggestion].scrollIntoView({ block: "nearest" });
  }

  function chooseSuggestion(idx) {
    const c = state.suggestionList[idx];
    if (!c) return;
    if (state.selected.includes(c.id)) {
      toast(`${c.name} 已在角色池中`);
      closeSuggestions();
      return;
    }
    if (addAgent(c.id)) {
      els.input.value = "";
      els.input.focus();
      closeSuggestions();
    }
  }

  /* ── selection & investment ──────────────────────────── */
  function addAgent(id) {
    const c = charById.get(id);
    if (!c) return false;
    if (state.selected.includes(id)) { toast(`${c.name} 已在角色池中`); return false; }
    state.selected.push(id);
    afterSelectionChange();
    return true;
  }

  function removeAgent(id) {
    const i = state.selected.indexOf(id);
    if (i === -1) return;
    state.selected.splice(i, 1);
    afterSelectionChange();
  }

  function toggleAgent(id) {
    if (state.selected.includes(id)) removeAgent(id);
    else addAgent(id);
  }

  function afterSelectionChange() {
    renderChips();
    persist();
    scheduleRefresh();
  }

  function renderChips() {
    if (els.selectedChips) {
      if (!state.selected.length) {
        els.selectedChips.innerHTML = `<p class="zzz-chip-placeholder">尚未选择角色。点选右侧头像加入，或直接留空获取 ${esc(DATA.version)} 版本答案。</p>`;
      } else {
        els.selectedChips.innerHTML = state.selected.map((id) => {
          const c = charById.get(id);
          if (!c) return "";
          const m = elementMeta(c);
          return `<span class="zzz-chip" style="--el:${m.color}">
            ${avatarMarkup(c, "s24")}
            <b>${esc(c.name)}</b>
            <button type="button" class="zzz-chip-rm" data-remove="${c.id}" aria-label="移除${esc(c.name)}">×</button>
          </span>`;
        }).join("");
      }
    }
    if (els.selectedCount) els.selectedCount.textContent = `${state.selected.length} 名`;
    if (els.clearSelected) els.clearSelected.hidden = !state.selected.length;
    renderInvest();
    renderQuickPicks();
    updateTierSelection();
    renderPresetStates();
    renderPoolCoverage();
    markRankDirty();
    updateSelectionIndicators();
    if (state.rosterOnlySelected) renderRoster();
    else updateRosterSelection();
    updateRosterMeta(els.rosterGrid ? els.rosterGrid.querySelectorAll(".zzz-roster-tile").length : 0);
  }

  function updateInvestSummary() {
    const invs = state.selected.map((id) => investmentOf(id));
    if (els.investWeaponCount) els.investWeaponCount.textContent = String(invs.filter((x) => x.weapon).length);
    if (els.investCineSum) els.investCineSum.textContent = String(invs.reduce((s, x) => s + x.cinema, 0));
  }

  function engineInfo(name) {
    return (DATA.wengines || {})[name] || null;
  }
  function engineRecFor(id) {
    const rec = (DATA.engineRecs || {})[id];
    if (!rec) return null;
    const best = (rec.best || []).map(engineInfo).filter(Boolean);
    const alt = (rec.alt || []).map(engineInfo).filter(Boolean);
    if (!best.length && !alt.length) return null;
    return { best, alt, src: rec.src || "wiki" };
  }
  function engineThumbMarkup(id) {
    const rec = engineRecFor(id);
    const eng = rec && (rec.best[0] || rec.alt[0]);
    if (!eng) return '<span class="w-mark" aria-hidden="true">W</span>';
    return `<img src="${esc(engineImgUrl(eng.img))}" alt="" title="${esc(eng.name)}" loading="lazy" decoding="async">`;
  }

  function renderInvest() {
    if (!els.investShell || !els.investGrid) return;
    const has = state.selected.length > 0;
    els.investShell.hidden = !has;
    if (!has) {
      els.investGrid.innerHTML = "";
      updateInvestSummary();
      return;
    }
    const prevScroll = els.investGrid.scrollTop;
    els.investGrid.innerHTML = state.selected.map((id) => {
      const c = charById.get(id);
      if (!c) return "";
      const m = elementMeta(c);
      const inv = investmentOf(id);
      const bonus = investmentBonus(id);
      const stars = Array.from({ length: WEAPON_STARS }, (_, i) => i + 1)
        .map((s) => `<button type="button" class="zzz-star${s <= inv.weaponStars ? " is-on" : ""}" data-star-id="${c.id}" data-star="${s}" title="专武${s}星">★</button>`)
        .join("");
      return `<article class="zzz-invest-row" data-invest-id="${c.id}" style="--el:${m.color}">
        <div class="zzz-invest-top">
          ${avatarMarkup(c, "s34")}
          <div class="zzz-invest-copy">
            <b>${esc(c.name)}</b>
            <small>${elementIcon(c.element, "sm")}${roleIcon(c.role, "sm")}${esc(c.element)}·${esc(c.role)} / ${esc(c.tier)}</small>
          </div>
          <span class="zzz-invest-bonus${bonus ? " is-on" : ""}" title="养成评分加成">+${bonus.toFixed(1)}</span>
        </div>
        <div class="zzz-invest-ctrl">
          <button type="button" class="zzz-weapon-btn${inv.weapon ? " is-on" : ""}" data-weapon-id="${c.id}" aria-pressed="${inv.weapon}">
            ${engineThumbMarkup(c.id)}专武
          </button>
          <span class="zzz-stars"${inv.weapon ? "" : " hidden"}>${stars}</span>
          <label class="zzz-cine-ctrl">
            <span>影画</span>
            <select data-cine-id="${c.id}">
              ${Array.from({ length: 7 }, (_, lv) => `<option value="${lv}"${lv === inv.cinema ? " selected" : ""}>C${lv}</option>`).join("")}
            </select>
          </label>
        </div>
      </article>`;
    }).join("");
    els.investGrid.scrollTop = prevScroll;
    updateInvestSummary();
  }

  function refreshInvestmentRow(id) {
    if (!els.investGrid) return;
    const row = els.investGrid.querySelector(`[data-invest-id="${id}"]`);
    if (!row) return;
    const inv = investmentOf(id);
    const bonus = investmentBonus(id);
    const btn = row.querySelector("[data-weapon-id]");
    if (btn) { btn.classList.toggle("is-on", inv.weapon); btn.setAttribute("aria-pressed", String(inv.weapon)); }
    const stars = row.querySelector(".zzz-stars");
    if (stars) {
      stars.hidden = !inv.weapon;
      stars.querySelectorAll("[data-star]").forEach((s) => s.classList.toggle("is-on", Number(s.dataset.star) <= inv.weaponStars));
    }
    const sel = row.querySelector("[data-cine-id]");
    if (sel) sel.value = String(inv.cinema);
    const bEl = row.querySelector(".zzz-invest-bonus");
    if (bEl) { bEl.textContent = `+${bonus.toFixed(1)}`; bEl.classList.toggle("is-on", bonus > 0); }
    updateInvestSummary();
  }

  function setInvestment(id, patch) {
    if (!charById.has(id) || !state.selected.includes(id)) return;
    const cur = investmentOf(id);
    const next = {
      weapon: typeof patch.weapon === "boolean" ? patch.weapon : cur.weapon,
      weaponStars: patch.weaponStars === undefined ? cur.weaponStars : clamp(Math.round(Number(patch.weaponStars) || 1), 1, WEAPON_STARS),
      cinema: patch.cinema === undefined ? cur.cinema : clamp(Math.round(Number(patch.cinema) || 0), 0, 6)
    };
    if (next.weapon || next.cinema) state.investments[id] = next;
    else delete state.investments[id];
    refreshInvestmentRow(id);
    markRankDirty();
    persist();
    scheduleRefresh();
  }

  function renderQuickPicks() {
    if (!els.quickPicks) return;
    els.quickPicks.innerHTML = QUICK_IDS.map((id) => {
      const c = charById.get(id);
      if (!c) return "";
      const sel = state.selected.includes(id);
      return `<button type="button" class="zzz-quick-btn${sel ? " is-selected" : ""}" data-quick-id="${id}" title="${sel ? "移出" : "加入"}${esc(c.name)}">
        ${avatarMarkup(c, "s24")}
        <span class="q-name">${esc(c.name)}</span>
        <span class="q-mark">${sel ? "−" : "+"}</span>
      </button>`;
    }).join("");
  }

  /* ── visual roster ───────────────────────────────────── */
  function updateRosterMeta(vis) {
    if (els.rosterVisible) els.rosterVisible.textContent = `${String(vis).padStart(2, "0")} / ${DATA.characters.length} 代理人`;
    if (els.rosterSelectedMini) els.rosterSelectedMini.textContent = String(state.selected.length);
  }

  function renderRosterFilters() {
    if (!els.rosterFilters) return;
    const elPool = DATA.characters.filter((c) => state.rosterRole === "all" || c.role === state.rosterRole);
    const rolePool = DATA.characters.filter((c) => state.rosterElement === "all" || c.element === state.rosterElement);

    const elBtns = ROSTER_ELEMENTS.map((el) => {
      const act = state.rosterElement === el;
      const cnt = el === "all" ? "" : `<small>${elPool.filter((c) => c.element === el).length}</small>`;
      return `<button type="button" class="zzz-fpill${act ? " is-active" : ""}" data-roster-kind="element" data-roster-value="${esc(el)}">
        ${el === "all" ? "" : elementIcon(el, "sm")}${esc(el === "all" ? "全部" : el)}${cnt}
      </button>`;
    }).join("");

    const roleBtns = ROSTER_ROLES.map((role) => {
      const act = state.rosterRole === role;
      const cnt = role === "all" ? "" : `<small>${rolePool.filter((c) => c.role === role).length}</small>`;
      return `<button type="button" class="zzz-fpill${act ? " is-active" : ""}" data-roster-kind="role" data-roster-value="${esc(role)}">
        ${role === "all" ? "" : roleIcon(role, "sm")}${esc(role === "all" ? "全部" : role)}${cnt}
      </button>`;
    }).join("");

    els.rosterFilters.innerHTML = `
      <div class="zzz-filter-row"><span class="zzz-filter-label">属性</span><div class="zzz-filter-pills">${elBtns}</div></div>
      <div class="zzz-filter-row"><span class="zzz-filter-label">定位</span><div class="zzz-filter-pills">${roleBtns}</div></div>`;
  }

  function renderRoster() {
    if (!els.rosterGrid) return;
    const q = normalize(state.rosterQuery);
    const list = DATA.characters
      .filter((c) => (state.rosterElement === "all" || c.element === state.rosterElement)
        && (state.rosterRole === "all" || c.role === state.rosterRole)
        && (!state.rosterOnlySelected || state.selected.includes(c.id))
        && (!q || [c.name, c.pinyin, c.id, ...(c.aliases || [])].some((t) => normalize(t).includes(q))))
      .slice()
      .sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));

    if (!list.length) {
      els.rosterGrid.innerHTML = `<div class="zzz-roster-empty">
        <p>没有匹配当前筛选条件的代理人。</p>
        <button type="button" class="zzz-btn zzz-btn-ghost zzz-btn-sm" data-roster-reset>重置筛选</button>
      </div>`;
      updateRosterMeta(0);
      return;
    }

    els.rosterGrid.innerHTML = list.map((c) => {
      const m = elementMeta(c);
      const sel = state.selected.includes(c.id);
      return `<div class="zzz-roster-cell">
        <button type="button" class="zzz-roster-tile${sel ? " is-selected" : ""}" data-roster-id="${c.id}" style="--el:${m.color};--av-bg:${m.bg}" aria-pressed="${sel}" title="${esc(c.name)} · ${esc(c.element)}${esc(c.role)} · ${esc(c.tier)}">
          <span class="zzz-roster-art">
            <span class="zzz-roster-fb" aria-hidden="true">${esc(monogramOf(c))}</span>
            <img src="${ASSET_BASE}portraits/${c.id}.webp" alt="" loading="lazy" decoding="async">
          </span>
          <span class="zzz-roster-tier" data-t="${esc(c.tier)}">${esc(c.tier)}</span>
          <span class="zzz-roster-check" aria-hidden="true">✓</span>
          <span class="zzz-roster-foot">
            <span class="zzz-roster-icons">${elementIcon(c.element, "sm")}${roleIcon(c.role, "sm")}</span>
            <span class="zzz-roster-name">${esc(c.name)}</span>
          </span>
        </button>
        <button type="button" class="zzz-roster-guide" data-guide-id="${c.id}" title="查看${esc(c.name)}攻略档案">档案↗</button>
      </div>`;
    }).join("");
    updateRosterMeta(list.length);
  }

  function resetRosterFilters() {
    state.rosterElement = "all";
    state.rosterRole = "all";
    state.rosterQuery = "";
    state.rosterOnlySelected = false;
    if (els.rosterSearch) els.rosterSearch.value = "";
    if (els.rosterOnly) { els.rosterOnly.classList.remove("is-active"); els.rosterOnly.setAttribute("aria-pressed", "false"); }
    renderRosterFilters();
    renderRoster();
  }

  function updateRosterSelection() {
    if (!els.rosterGrid) return;
    els.rosterGrid.querySelectorAll("[data-roster-id]").forEach((btn) => {
      const sel = state.selected.includes(btn.dataset.rosterId);
      btn.classList.toggle("is-selected", sel);
      btn.setAttribute("aria-pressed", String(sel));
    });
  }

  /* ── controls ────────────────────────────────────────── */
  function setCount(count, refresh = true, save = true) {
    state.count = count;
    if (els.teamCount) {
      els.teamCount.querySelectorAll("button").forEach((b) => {
        const act = Number(b.dataset.count) === count;
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", String(act));
      });
    }
    const hints = { 1: "单队攻坚 / 3 席", 2: "式舆 2 队 / 6 席", 3: "危局 3 队 / 9 席" };
    if (els.countHint) els.countHint.textContent = hints[count] || "";
    if (save) persist();
    if (refresh) scheduleRefresh();
  }

  function setMode(mode, refresh = true, save = true) {
    state.mode = mode;
    if (els.teamMode) {
      els.teamMode.querySelectorAll("button").forEach((b) => {
        const act = b.dataset.mode === mode;
        b.classList.toggle("active", act);
        b.setAttribute("aria-pressed", String(act));
      });
    }
    if (els.modeHint) els.modeHint.textContent = mode === "split" ? "角色不重复" : "队友可重复";
    if (save) persist();
    if (refresh) scheduleRefresh();
  }

  function setLoading(loading) {
    state.loading = loading;
    if (els.generateBtn) els.generateBtn.classList.toggle("is-loading", loading);
    if (els.generateLabel) els.generateLabel.textContent = loading ? "正在计算最佳协同..." : "生成配队方案";
  }

  /* ── team evaluation & allocation engine (100% parity) ─ */
  function needRoles(role) {
    switch (role) {
      case "强攻": case "异常": case "命破": case "锋御": return [["击破"], ["支援", "防护"]];
      case "击破": return [["强攻", "异常", "命破", "锋御"], ["支援", "防护"]];
      case "支援": return [["强攻", "异常", "命破", "锋御"], ["击破", "防护"]];
      case "防护": return [["强攻", "异常", "命破", "锋御"], ["击破", "支援"]];
      default: return [["击破"], ["支援", "防护"]];
    }
  }

  function autoStats(memberIds) {
    const coreId = memberIds[0];
    const rest = memberIds.slice(1);
    const coreScore = tierScoreOf(coreId);
    const partnerAvg = rest.length ? rest.reduce((s, id) => s + tierScoreOf(id), 0) / rest.length : coreScore;
    const pairs = pairSum(memberIds);
    const supports = rest.filter((id) => { const r = charById.get(id).role; return r === "支援" || r === "防护"; }).length;
    const stuns = rest.filter((id) => charById.get(id).role === "击破").length;
    return {
      strength: clamp(coreScore * 0.62 + partnerAvg * 0.28 + 5 + pairs * 0.16, 50, 96),
      synergy: clamp(56 + pairs * 1.45 + supports * 3 + stuns * 2, 52, 97),
      comfort: clamp(68 + partnerAvg * 0.16 + supports * 6 + stuns * 1.5, 55, 97)
    };
  }

  function rankPartners(agent, source) {
    const [primaryNeeds, secondaryNeeds] = needRoles(agent.role);
    return source
      .filter((c) => c.id !== agent.id)
      .map((c) => {
        const pair = pairOf(agent.id, c.id);
        const needBonus = primaryNeeds.includes(c.role) ? 12 : secondaryNeeds.includes(c.role) ? 7 : 0;
        const score = effectiveTierScoreOf(c.id) * 0.5 + pair * 2.2 + needBonus
          + (c.element === agent.element ? 3 : 0) + (c.faction === agent.faction ? 2 : 0);
        return { c, score };
      })
      .sort((a, b) => b.score - a.score);
  }

  function mergePartnerPools(selPool, globPool) {
    const seen = new Set();
    return [...selPool, ...globPool].filter((e) => {
      if (seen.has(e.c.id)) return false;
      seen.add(e.c.id);
      return true;
    }).map((e) => e.c);
  }

  function pickAutoPartners(agent, variant, selectedSet, includeGlobal = true) {
    const [primaryNeeds, secondaryNeeds] = needRoles(agent.role);
    const selRoster = DATA.characters.filter((c) => selectedSet.has(c.id));
    const selRanked = rankPartners(agent, selRoster);
    const globRanked = includeGlobal ? rankPartners(agent, DATA.characters) : [];

    const primaryPool = includeGlobal
      ? mergePartnerPools(selRanked.filter((e) => primaryNeeds.includes(e.c.role)), globRanked.filter((e) => primaryNeeds.includes(e.c.role)))
      : selRanked.filter((e) => primaryNeeds.includes(e.c.role)).map((e) => e.c);
    const secondaryPool = includeGlobal
      ? mergePartnerPools(selRanked.filter((e) => secondaryNeeds.includes(e.c.role)), globRanked.filter((e) => secondaryNeeds.includes(e.c.role)))
      : selRanked.filter((e) => secondaryNeeds.includes(e.c.role)).map((e) => e.c);
    const fallbackPool = includeGlobal ? mergePartnerPools(selRanked, globRanked) : selRanked.map((e) => e.c);
    const used = new Set([agent.id]);
    const pick = (pool, off) => {
      const cands = pool.filter((c) => !used.has(c.id));
      return cands.length ? cands[off % cands.length] : null;
    };
    let first = pick(primaryPool, variant % 3) || pick(fallbackPool, variant);
    if (!first) return [];
    used.add(first.id);
    let second = pick(secondaryPool, Math.floor(variant / 3) + (variant % 2)) || pick(fallbackPool, variant + 1);
    return [first, second].filter(Boolean);
  }

  function autoTeamFor(agent, variant, selectedSet, { includeGlobal = true } = {}) {
    const partners = pickAutoPartners(agent, variant, selectedSet, includeGlobal);
    const members = [agent.id, ...partners.map((c) => c.id)];
    const stats = autoStats(members);
    const md = members.map((id) => charById.get(id));
    const dps = md.find((c) => ["强攻", "异常", "命破", "锋御"].includes(c.role)) || agent;
    const stun = md.find((c) => c.role === "击破");
    const sup = md.find((c) => c.role === "支援" || c.role === "防护");
    const seq = [];
    [stun, sup, dps, ...md].forEach((c) => { if (c && !seq.includes(c)) seq.push(c); });
    return {
      id: `auto-${agent.id}-${variant}`,
      name: `${agent.name} · ${partners.map((c) => c.name).join("+")}`,
      members,
      core: agent.id,
      strength: stats.strength,
      synergy: stats.synergy,
      comfort: stats.comfort,
      tags: [agent.element + "队", "自适应"],
      desc: `围绕${agent.name}自动拼出的队伍，按 ${DATA.version} 梯度与职业互补补位。${dps.name}是主要输出点，${stun ? stun.name + "负责打进失衡" : "击破位按账号选择"}，${sup ? sup.name + "负责增益与生存" : "辅助位按账号选择"}。`,
      rotation: `${seq.map((c) => c.name).join(" → ")}，在失衡窗口内集中结算。`,
      auto: true
    };
  }

  function presentTeam(raw) {
    const members = raw.members.slice();
    const invAvg = members.reduce((s, id) => s + investmentBonus(id), 0) / members.length;
    const strength = clamp(raw.strength + invAvg * 0.62, 40, 100);
    const synergy = clamp(raw.synergy + invAvg * 0.16, 40, 100);
    const comfort = clamp(raw.comfort + invAvg * 0.1, 40, 100);
    const total = teamTotal(strength, synergy, comfort);
    return {
      id: raw.id,
      name: raw.name,
      tags: raw.tags ? raw.tags.slice() : [],
      desc: raw.desc || "",
      rotation: raw.rotation || "",
      core: raw.core || members[0],
      members,
      baseMembers: members.slice(),
      baseMetrics: { strength, synergy, comfort },
      auto: Boolean(raw.auto),
      adjusted: false,
      strength, synergy, comfort, total,
      grade: gradeFor(total)
    };
  }

  function recalcTeam(team) {
    const delta = avgEffectiveTier(team.members) - avgEffectiveTier(team.baseMembers);
    const pairDelta = pairSum(team.members) - pairSum(team.baseMembers);
    const supDelta = supportIndex(team.members) - supportIndex(team.baseMembers);
    team.strength = clamp(team.baseMetrics.strength + delta * 0.42 + pairDelta * 0.12, 40, 100);
    team.synergy = clamp(team.baseMetrics.synergy + delta * 0.16 + pairDelta * 0.36, 40, 100);
    team.comfort = clamp(team.baseMetrics.comfort + supDelta * 3.2 + delta * 0.08, 40, 100);
    team.total = teamTotal(team.strength, team.synergy, team.comfort);
    team.grade = gradeFor(team.total);
  }

  function allocateSplit(selected, count) {
    const pool = [];
    const seen = new Set();
    const addPool = (team) => {
      const k = signature(team);
      if (seen.has(k)) return;
      seen.add(k);
      pool.push(team);
    };
    const selSet = new Set(selected);
    DATA.teams.forEach((tpl) => {
      if (selected.length && !tpl.members.every((id) => selSet.has(id))) return;
      addPool(presentTeam(tpl));
    });
    if (selected.length) {
      selected.forEach((id) => {
        const agent = charById.get(id);
        if (!agent) return;
        for (let v = 0; v < 3; v += 1) addPool(presentTeam(autoTeamFor(agent, v, selSet, { includeGlobal: false })));
      });
    }
    const eligible = pool.filter((t) => t.members.length === 3 && (!selected.length || t.members.every((id) => selSet.has(id))));
    const entries = eligible.map((team) => {
      let invBoost = 0;
      team.members.forEach((id) => { invBoost += investmentBonus(id); });
      let bonus = team.members.length * 84 + invBoost * 1.5;
      if (selected.length && team.core === selected[0]) bonus += 3;
      if (team.auto) bonus -= 4;
      return { team, score: team.total + bonus };
    }).sort((a, b) => b.score - a.score);

    const limit = count === 1 ? 1 : count === 2 ? 72 : 96;
    const cands = entries.slice(0, limit);
    let best = null;
    const evaluate = (combo) => {
      const used = new Set();
      let score = 0;
      const cores = new Set();
      const elsSet = new Set();
      for (const e of combo) {
        for (const mid of e.team.members) {
          if (used.has(mid)) return;
          used.add(mid);
        }
        score += e.score;
        cores.add(e.team.core);
        const core = charById.get(e.team.core);
        elsSet.add(core ? core.element : "?");
      }
      score += Math.max(0, cores.size - 1) * 1.1 + Math.max(0, elsSet.size - 1) * 0.5;
      if (!best || score > best.score + 1e-6) best = { score, combo: combo.map((e) => e.team) };
    };
    const greedy = [];
    const gUsed = new Set();
    for (const e of entries) {
      if (e.team.members.some((id) => gUsed.has(id))) continue;
      greedy.push(e);
      e.team.members.forEach((id) => gUsed.add(id));
      if (greedy.length === count) break;
    }
    if (greedy.length) evaluate(greedy);
    if (count === 1) cands.forEach((e) => evaluate([e]));
    else if (count === 2) {
      for (let i = 0; i < cands.length; i += 1) {
        for (let j = i + 1; j < cands.length; j += 1) evaluate([cands[i], cands[j]]);
      }
    } else {
      for (let i = 0; i < cands.length; i += 1) {
        for (let j = i + 1; j < cands.length; j += 1) {
          for (let k = j + 1; k < cands.length; k += 1) evaluate([cands[i], cands[j], cands[k]]);
        }
      }
    }
    let resultTeams = best ? best.combo.slice() : greedy.map((e) => e.team);
    if (selected.length && resultTeams.length < count) {
      const used = new Set(resultTeams.flatMap((t) => t.members));
      const unused = new Set(selected.filter((id) => !used.has(id)));
      while (unused.size >= 3 && resultTeams.length < count) {
        const extraCands = [...unused]
          .map((id) => charById.get(id)).filter(Boolean)
          .map((a) => presentTeam(autoTeamFor(a, resultTeams.length, unused, { includeGlobal: false })))
          .filter((t) => t.members.length === 3 && t.members.every((id) => unused.has(id)))
          .sort((a, b) => b.total - a.total);
        if (!extraCands.length) break;
        const extra = extraCands[0];
        resultTeams.push(extra);
        extra.members.forEach((id) => unused.delete(id));
      }
    }
    return resultTeams.slice().sort((a, b) => b.total - a.total);
  }

  function variantScore(team, primary, selected) {
    let s = team.total;
    if (team.auto) s -= 7;
    selected.forEach((id, i) => { if (i > 0 && team.members.includes(id)) s += 7; });
    if (team.core === primary.id) s += 1.5;
    return s;
  }

  function allocateVariants(selected, count) {
    const basePool = DATA.teams.map((tpl) => presentTeam(tpl));
    const primary = selected.length ? charById.get(selected[0]) : null;
    if (!primary) return basePool.slice().sort((a, b) => b.total - a.total).slice(0, count);
    const selSet = new Set(selected);
    const pool = [];
    const seen = new Set();
    const add = (team) => {
      if (!team.members.includes(primary.id) || team.members.length !== 3) return;
      if (!team.members.every((id) => selSet.has(id))) return;
      const k = signature(team);
      if (seen.has(k)) return;
      seen.add(k);
      pool.push(team);
    };
    basePool.forEach(add);
    for (let v = 0; v < 10; v += 1) add(presentTeam(autoTeamFor(primary, v, selSet, { includeGlobal: false })));
    pool.sort((a, b) => variantScore(b, primary, selected) - variantScore(a, primary, selected));
    return pool.slice(0, count).sort((a, b) => b.total - a.total);
  }

  /* ── generation & results rendering ──────────────────── */
  function scheduleRefresh() {
    if (!state.generated) return;
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(() => requestGeneration({ quiet: true }), 180);
  }

  function requestGeneration({ scroll = false, quiet = false } = {}) {
    const serial = ++generationSerial;
    if (quiet) { generateNow({ scroll: false, quiet: true, serial }); return; }
    setLoading(true);
    setTimeout(() => {
      if (serial !== generationSerial) return;
      generateNow({ scroll, quiet: false, serial });
    }, 220);
  }

  function showResultsNotice(title, msg) {
    if (!els.resultsNotice) return;
    els.resultsNotice.innerHTML = `<div class="zzz-sec-kicker">POOL CHECK // ${esc(DATA.version)}</div><h3>${esc(title)}</h3><p>${esc(msg)}</p>`;
    els.resultsNotice.hidden = false;
  }
  function hideResultsNotice() {
    if (els.resultsNotice) els.resultsNotice.hidden = true;
  }

  function generateNow({ scroll, quiet, serial }) {
    if (serial !== generationSerial) return;
    setLoading(false);
    const selected = state.selected.slice();
    const mode = state.mode;
    const count = state.count;

    if (selected.length && selected.length < 3) {
      state.view = null;
      if (els.results) { els.results.innerHTML = ""; els.results.dataset.count = "1"; }
      renderPullPlan();
      if (els.summary) { els.summary.classList.remove("is-visible"); els.summary.innerHTML = ""; }
      if (els.summaryActions) els.summaryActions.hidden = true;
      if (els.emptyState) els.emptyState.hidden = true;
      showResultsNotice(
        "角色池不足以组成完整队伍",
        `当前已选 ${selected.length} 名代理人，至少需要 3 名才能在池内组队（还需再选 ${3 - selected.length} 名），或清空角色池直接获取 ${DATA.version} 版本答案。`
      );
      updateSelectionIndicators();
      if (!quiet) {
        toast("至少需要 3 名已选代理人才能从池内组队");
        if (scroll && els.resultsSection) setTimeout(() => els.resultsSection.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      }
      return;
    }

    const splitCap = Math.floor(selected.length / 3);
    const effectiveCount = selected.length && mode === "split" ? Math.max(1, Math.min(count, splitCap)) : count;
    const teams = mode === "variants" ? allocateVariants(selected, count) : allocateSplit(selected, effectiveCount);

    if (!teams.length) {
      state.view = null;
      if (els.results) { els.results.innerHTML = ""; els.results.dataset.count = "1"; }
      renderPullPlan();
      if (els.summary) { els.summary.classList.remove("is-visible"); els.summary.innerHTML = ""; }
      if (els.summaryActions) els.summaryActions.hidden = true;
      if (els.emptyState) els.emptyState.hidden = true;
      showResultsNotice("没有找到可用配队", "当前角色池无法组成不重复的完整队伍，请增加代理人或减少队伍数量。");
      updateSelectionIndicators();
      return;
    }

    hideResultsNotice();
    const used = new Set(teams.flatMap((t) => t.members));
    const missing = selected.filter((id) => !used.has(id));
    state.view = { teams, selected, count, mode, missing: mode === "split" ? missing : [] };
    state.generated = true;

    if (els.results) {
      els.results.classList.remove("no-anim");
      els.results.dataset.count = String(teams.length);
      els.results.innerHTML = teams.map((t, i) => teamCardMarkup(t, i)).join("");
    }
    renderSummary();
    renderPullPlan();
    updateSelectionIndicators();
    if (els.emptyState) els.emptyState.hidden = true;
    if (els.summaryActions) els.summaryActions.hidden = false;

    if (!quiet) {
      if (selected.length && teams.length < count) {
        toast(`当前角色池仅够组成 ${teams.length} ${mode === "split" ? "支不重复队伍" : "套方案"}`);
      } else if (mode === "variants" && selected.length) {
        toast(`已生成 ${teams.length} 套围绕${(charById.get(selected[0]) || {}).name || "核心"}的对比方案`);
      } else {
        toast(`已生成 ${teams.length} 支高协同队伍`);
      }
      if (scroll && els.resultsSection) {
        setTimeout(() => els.resultsSection.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
      }
    }
  }

  function ringMarkup(label, value) {
    const v = Math.round(clamp(value, 0, 100));
    return `<div class="zzz-ring">
      <div class="zzz-ring-circle" style="--v:${v}"><b>${v}</b></div>
      <span>${label}</span>
    </div>`;
  }

  function agentCardMarkup(id, coreId) {
    const c = charById.get(id);
    if (!c) return "";
    const m = elementMeta(c);
    const isCore = id === coreId;
    const inv = investmentOf(id);
    const badges = [
      inv.weapon ? `<span class="zzz-inv-badge is-w">专武★${inv.weaponStars}</span>` : "",
      inv.cinema ? `<span class="zzz-inv-badge">C${inv.cinema}</span>` : ""
    ].filter(Boolean).join("");
    return `<article class="zzz-agent-card${isCore ? " is-core" : ""}" style="--el:${m.color}">
      <div class="zzz-agent-portrait" style="--av-bg:${m.bg}" data-guide-id="${c.id}" title="点击查看${esc(c.name)}攻略档案">
        <img class="portrait-art" src="${ASSET_BASE}portraits/${c.id}.webp" alt="${esc(c.name)}" loading="lazy" decoding="async">
        <span class="zzz-agent-icons">${elementIcon(c.element, "sm")}${roleIcon(c.role, "sm")}</span>
        ${isCore ? '<span class="zzz-core-tag">CORE</span>' : ""}
        ${badges ? `<span class="zzz-inv-badges">${badges}</span>` : ""}
      </div>
      <button type="button" class="zzz-agent-name" data-guide-id="${c.id}">${esc(c.name)}</button>
      <div class="zzz-agent-meta"><span class="t-pill">${esc(c.tier)}</span><span>${esc(c.faction)}</span></div>
    </article>`;
  }

  function getSwapOptions(index) {
    const view = state.view;
    if (!view) return [];
    const team = view.teams[index];
    const othersUsed = new Set();
    if (view.mode === "split") {
      view.teams.forEach((other, oi) => {
        if (oi !== index) other.members.forEach((id) => othersUsed.add(id));
      });
    }
    const curIds = new Set(team.members);
    const options = [];
    team.members.forEach((id, slot) => {
      if (id === team.core) return;
      const cur = charById.get(id);
      if (!cur) return;
      const source = view.selected.length ? DATA.characters.filter((c) => view.selected.includes(c.id)) : DATA.characters;
      const candidates = source
        .filter((c) => c.role === cur.role && !curIds.has(c.id) && !othersUsed.has(c.id))
        .map((c) => ({
          c,
          score: effectiveTierScoreOf(c.id) * 0.55 + pairOf(team.core, c.id) * 2
            + (c.element === cur.element ? 4 : 0) + (c.faction === cur.faction ? 2 : 0)
            + (state.selected.includes(c.id) ? 4 : 0)
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((e) => e.c);
      if (candidates.length) options.push({ slot, current: cur, candidates });
    });
    return options;
  }

  function teamCardMarkup(team, index) {
    const core = charById.get(team.core) || charById.get(team.members[0]);
    const tags = (team.tags || []).slice(0, 3).map((t) => `<span class="zzz-team-tag">${esc(t)}</span>`).join("");
    const swapRows = getSwapOptions(index).map((opt) => {
      const btns = opt.candidates.map((cand) =>
        `<button type="button" class="zzz-swap-btn" data-team="${index}" data-slot="${opt.slot}" data-swap-id="${cand.id}" title="用${esc(cand.name)}替换${esc(opt.current.name)}">${avatarMarkup(cand, "s24")}${esc(cand.name)}</button>`
      ).join("");
      return `<div class="zzz-swap-row"><span class="zzz-swap-label">替 ${esc(opt.current.name)}</span><div class="zzz-swap-list">${btns}</div></div>`;
    });
    const swapsHtml = swapRows.length
      ? swapRows.join("")
      : '<div class="zzz-swap-row"><span class="zzz-swap-label">同位替补</span><span class="zzz-swap-none">当前角色池暂无同定位替补</span></div>';

    const rotText = String(team.rotation || team.desc || "");
    const steps = rotText.split(/\s*→\s*/).map((s) => s.trim()).filter(Boolean);
    const rotHtml = steps.length
      ? `<ol class="zzz-rot-steps">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`
      : `<p class="zzz-team-desc">${esc(rotText)}</p>`;

    const status = team.adjusted ? "已手动替换替补" : team.auto ? "自适应组合" : `${DATA.version} 实战模板`;
    return `<article class="zzz-team-card" style="--i:${index}">
      <header class="zzz-team-head">
        <span class="zzz-team-no">T-${String(index + 1).padStart(2, "0")}</span>
        <div class="zzz-team-title">
          <div class="zzz-team-tags">${tags}</div>
          <h3>${esc(team.name)}</h3>
          <p class="zzz-team-sub">CORE ${esc(core ? core.name : "—")} // ${esc(core ? core.element + core.role : "")}</p>
        </div>
        <div class="zzz-grade" data-grade="${esc(team.grade)}"><small>GRADE</small><b>${esc(team.grade)}</b><span>${team.total.toFixed(1)}</span></div>
      </header>
      <div class="zzz-agent-row">${team.members.map((id) => agentCardMarkup(id, team.core)).join("")}</div>
      <div class="zzz-team-metrics-row">
        <div class="zzz-rings">
          ${ringMarkup("强度", team.strength)}
          ${ringMarkup("协同", team.synergy)}
          ${ringMarkup("容错", team.comfort)}
        </div>
        <p class="zzz-team-desc">${esc(team.desc)}</p>
      </div>
      <div class="zzz-rotation">
        <span class="zzz-rot-label">OPERATION AXIS / 操作轴</span>
        ${rotHtml}
      </div>
      <div class="zzz-swaps">${swapsHtml}</div>
      <footer class="zzz-team-foot">
        <span class="zzz-team-status"><i></i>${status}</span>
        <div class="zzz-team-foot-right">
          <button type="button" class="zzz-copy-one" data-team-copy="${index}">复制此队 ↗</button>
        </div>
      </footer>
    </article>`;
  }

  function renderSummary() {
    if (!state.view || !els.summary) return;
    const { teams, selected, mode } = state.view;
    const used = new Set(teams.flatMap((t) => t.members));
    const covered = selected.filter((id) => used.has(id));
    const avg = teams.reduce((s, t) => s + t.total, 0) / teams.length;
    const eligible = Math.min(selected.length, teams.length * 3);
    const missing = mode === "split" ? selected.filter((id) => !used.has(id)).length : 0;
    const primaryCovered = selected.length ? used.has(selected[0]) : false;

    const coverLabel = mode === "split" ? "池内覆盖" : "核心覆盖";
    const coverValue = mode === "split"
      ? (selected.length ? `${covered.length}/${eligible || Math.min(selected.length, teams.length * 3)}` : "版本答案")
      : (selected.length ? (primaryCovered ? "1 / 1" : "0 / 1") : "版本答案");
    const coverGood = mode === "split" ? (covered.length >= eligible && covered.length > 0) : primaryCovered;

    const tags = [
      `<span class="zzz-sum-tag">${mode === "split" ? "多队分配 · 不重复" : "方案对比 · 可复用"}</span>`,
      selected.length ? `<span class="zzz-sum-tag">角色池 ${selected.length} 名</span>` : `<span class="zzz-sum-tag is-good">${esc(DATA.version)} 版本答案池</span>`
    ];
    if (teams.length < state.view.count) tags.push(`<span class="zzz-sum-tag is-warn">池内仅够 ${teams.length} 队</span>`);
    if (missing) tags.push(`<span class="zzz-sum-tag">待命 ${missing} 名</span>`);

    els.summary.innerHTML = `
      <div class="zzz-sum-lead">
        <span class="zzz-sum-num">${String(teams.length).padStart(2, "0")}</span>
        <div class="zzz-sum-lead-copy">
          <span>MISSION SUMMARY</span>
          <b>${mode === "split" ? "支队伍已就绪" : "套方案已生成"}</b>
        </div>
      </div>
      <div class="zzz-sum-kpis">
        <div class="zzz-sum-kpi">
          <small>平均综合评分</small>
          <b class="${avg >= 90 ? "is-good" : avg < 75 ? "is-warn" : ""}">${avg.toFixed(1)}</b>
          <span class="zzz-sum-bar"><i style="width:${clamp(avg, 0, 100).toFixed(1)}%"></i></span>
        </div>
        <div class="zzz-sum-kpi">
          <small>上场代理人</small>
          <b>${used.size} 名</b>
          <span>${selected.length ? `精选自 ${selected.length} 人角色池` : `来自 ${esc(DATA.version)} 版本模板`}</span>
        </div>
        <div class="zzz-sum-kpi">
          <small>${coverLabel}</small>
          <b class="${coverGood ? "is-good" : ""}">${coverValue}</b>
          <span>${mode === "split" ? (selected.length ? `${missing} 名待命` : "未指定角色池") : (selected.length ? (primaryCovered ? "首位核心已上场" : "核心未上场") : "版本推荐")}</span>
        </div>
      </div>
      <div class="zzz-sum-tags">${tags.join("")}</div>`;
    els.summary.classList.add("is-visible");
  }

  function swapMember(teamIdx, slot, newId) {
    if (!state.view) return;
    const team = state.view.teams[teamIdx];
    if (!team) return;
    const next = charById.get(newId);
    const oldId = team.members[slot];
    if (!next || !oldId || oldId === newId) return;
    if (team.members.includes(newId)) { toast("该代理人已在队伍中"); return; }
    if (state.view.mode === "split") {
      if (state.view.teams.some((o, i) => i !== teamIdx && o.members.includes(newId))) {
        toast("该代理人已被其他队伍使用");
        return;
      }
    }
    team.members[slot] = newId;
    team.adjusted = true;
    recalcTeam(team);
    els.results.classList.add("no-anim");
    els.results.innerHTML = state.view.teams.map((t, i) => teamCardMarkup(t, i)).join("");
    renderSummary();
    toast(`${(charById.get(oldId) || {}).name || oldId} → ${next.name}，评分已实时重算`);
  }

  /* ── next pull plan ──────────────────────────────────── */
  function planSnapshot(pool) {
    const count = state.count;
    const eff = pool.length && state.mode === "split" ? Math.max(1, Math.min(count, Math.floor(pool.length / 3))) : count;
    const teams = state.mode === "variants" ? allocateVariants(pool, count) : allocateSplit(pool, eff);
    return { teams, total: Number(teams.reduce((s, t) => s + t.total, 0).toFixed(2)) };
  }

  function buildPullPlan() {
    const view = state.view;
    if (!view || !view.teams.length) return { items: [], mode: "none" };
    const owned = view.selected.length >= 3 ? view.selected.slice() : null;
    const ownedSet = new Set(owned || []);
    const curTotal = Number(view.teams.reduce((s, t) => s + t.total, 0).toFixed(2));
    const curSigs = new Set(view.teams.map((t) => signature(t)));
    const items = [];
    if (owned) {
      DATA.characters.forEach((cand) => {
        if (ownedSet.has(cand.id)) return;
        const plan = planSnapshot(owned.concat(cand.id));
        if (!plan.teams.length) return;
        const gain = Number((plan.total - curTotal).toFixed(2));
        if (gain <= 0.05) return;
        const fresh = plan.teams.find((t) => !curSigs.has(signature(t)));
        items.push({
          id: cand.id, character: cand, gain,
          kind: fresh ? "unlock" : "upgrade",
          reason: fresh
            ? `加入后可解锁「${fresh.name}」(${fresh.total.toFixed(1)} 分)，方案总分 ${curTotal.toFixed(1)} → ${plan.total.toFixed(1)}`
            : `方案总分 ${curTotal.toFixed(1)} → ${plan.total.toFixed(1)}，现有队伍上限明显提升`
        });
      });
      items.sort((a, b) => b.gain - a.gain || tierScoreOf(b.id) - tierScoreOf(a.id));
      if (items.length) return { items: items.slice(0, 3), mode: "personal", base: curTotal };
    }
    const fallback = DATA.characters
      .filter((c) => !ownedSet.has(c.id))
      .map((c) => {
        const asCore = DATA.teams.filter((t) => t.core === c.id).length;
        const tot = DATA.teams.filter((t) => t.members.includes(c.id)).length;
        return {
          id: c.id, character: c,
          gain: tierScoreOf(c.id) / 10 + asCore * 1.6 + tot * 0.5,
          kind: "priority",
          reason: tot
            ? `出现在 ${tot} 套上榜队伍${asCore ? `（${asCore} 套为核心）` : ""}，补齐版本广度的最高优先级`
            : `${c.tier} 梯度替补，池内缺位时优先考虑`
        };
      })
      .sort((a, b) => b.gain - a.gain)
      .slice(0, 3);
    return { items: fallback, mode: owned ? "maxed" : "version", base: curTotal };
  }

  function renderPullPlan() {
    if (!els.pullPlan) return;
    const plan = buildPullPlan();
    if (!plan.items.length) { els.pullPlan.hidden = true; els.pullPlan.innerHTML = ""; return; }
    const canGen = state.selected.length + 1 >= 3;
    const copy = {
      personal: { title: "抽到她，你的配队方案立刻升级", note: `模拟逐一加入 ${DATA.characters.length} 名候选人重算 · 当前基准 ${plan.base.toFixed(1)} 分` },
      maxed: { title: "当前方案已接近版本上限", note: `按 ${DATA.version} 版本配队广度给出下一步补强建议` },
      version: { title: `${DATA.version} 版本优先抽取建议`, note: "按当前环境强度与队伍覆盖率排序" }
    }[plan.mode] || { title: "接下来该抽谁", note: "" };

    els.pullPlan.hidden = false;
    els.pullPlan.innerHTML = `
      <header class="zzz-pull-head">
        <div>
          <div class="zzz-sec-kicker">NEXT PULL PLANNER // 补强模拟</div>
          <h3>${esc(copy.title)}</h3>
        </div>
        <p class="mono">${esc(copy.note)}</p>
      </header>
      <div class="zzz-pull-cards">${plan.items.map((item) => {
        const c = item.character;
        const m = elementMeta(c);
        const kLabel = { upgrade: "提升现有方案", unlock: "解锁新体系", priority: "版本优先级" }[item.kind];
        const delta = item.kind === "priority" ? "" : `<span class="zzz-pull-delta">+${item.gain.toFixed(1)}</span>`;
        return `<article class="zzz-pull-card" style="--el:${m.color}">
          <div class="zzz-pull-top">
            ${avatarMarkup(c, "s40")}
            <div class="zzz-pull-id">
              <b>${esc(c.name)}</b>
              <small>${elementIcon(c.element, "sm")}${roleIcon(c.role, "sm")}${esc(c.element)}·${esc(c.role)} / ${esc(c.tier)}</small>
              <span class="zzz-pull-kind">${kLabel}</span>
            </div>
            ${delta}
          </div>
          <p class="zzz-pull-reason">${esc(item.reason)}</p>
          <div class="zzz-pull-act">
            <button type="button" class="zzz-btn zzz-btn-primary zzz-btn-sm" data-pull-add="${c.id}">${canGen ? "加入并重算" : "加入角色池"}</button>
            <button type="button" class="zzz-btn zzz-btn-ghost zzz-btn-sm" data-pull-guide="${c.id}">攻略</button>
            <button type="button" class="zzz-btn zzz-btn-ghost zzz-btn-sm" data-pull-gacha="${c.id}">去抽取</button>
          </div>
        </article>`;
      }).join("")}</div>`;
  }

  /* ── meta squad ranking (50 templates) ───────────────── */
  function buildRankTeams() {
    return DATA.teams
      .map((raw) => presentTeam(raw))
      .sort((a, b) => b.total - a.total || b.strength - a.strength || String(a.name).localeCompare(String(b.name), "zh-Hans-CN"));
  }

  function rankRoleFacets(teams) {
    const map = new Map();
    teams.forEach((t) => {
      const core = charById.get(t.core);
      if (core) map.set(core.role, (map.get(core.role) || 0) + 1);
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }

  function renderRankFilters(teams) {
    if (!els.rankFilters) return;
    const facets = [{ role: "all", label: "全部核心", count: teams.length }, ...rankRoleFacets(teams).map(([role, count]) => ({ role, label: role, count }))];
    els.rankFilters.innerHTML = facets.map((f) =>
      `<button type="button" class="zzz-fpill${state.rankRole === f.role ? " is-active" : ""}" data-rank-role="${esc(f.role)}">${esc(f.label)}<small>${f.count}</small></button>`
    ).join("");
  }

  function rankAgentStats() {
    const map = new Map();
    rankTeams.forEach((t) => {
      t.members.forEach((id) => {
        const e = map.get(id) || { count: 0, core: 0 };
        e.count += 1;
        if (t.core === id) e.core += 1;
        map.set(id, e);
      });
    });
    return map;
  }

  function renderRankAgents() {
    if (!els.rankAgents) return;
    const stats = rankAgentStats();
    const q = normalize(state.rankAgentQuery);
    const list = DATA.characters
      .filter((c) => stats.has(c.id))
      .filter((c) => !q || normalize([c.name, c.pinyin, c.faction, ...(c.aliases || [])].join("")).includes(q))
      .sort((a, b) => stats.get(b.id).count - stats.get(a.id).count || String(a.name).localeCompare(String(b.name), "zh-Hans-CN"));
    const chips = [`<button type="button" class="zzz-rank-agent${state.rankAgent ? "" : " is-active"}" data-rank-agent="all"><span>全部队伍</span><b>${rankTeams.length}</b></button>`];
    list.forEach((c) => {
      chips.push(`<button type="button" class="zzz-rank-agent${state.rankAgent === c.id ? " is-active" : ""}" data-rank-agent="${c.id}">
        ${avatarMarkup(c, "s24")}<span>${esc(c.name)}</span><b>${stats.get(c.id).count}</b>
      </button>`);
    });
    els.rankAgents.innerHTML = chips.join("");
  }

  function renderRankFocus(agent, teams) {
    if (!els.rankFocus) return;
    if (!agent) { els.rankFocus.hidden = true; els.rankFocus.innerHTML = ""; return; }
    const coreCnt = teams.filter((t) => t.core === agent.id).length;
    const best = teams[0] || null;
    els.rankFocus.hidden = false;
    els.rankFocus.innerHTML = `
      ${avatarMarkup(agent, "s48")}
      <div class="zzz-rank-focus-copy">
        <div class="zzz-sec-kicker">AGENT FOCUS // ${esc(agent.element)}·${esc(agent.role)} · ${esc(agent.tier)}</div>
        <h3>${esc(agent.name)}<small>${teams.length} 套适配队伍 · 核心 ${coreCnt} 套 · 队友 ${teams.length - coreCnt} 套</small></h3>
        <p>${best ? `当前养成下最优配队：「${esc(best.name)}」(${best.total.toFixed(1)} 分)` : "暂无收录模板"}</p>
      </div>
      <div class="zzz-rank-focus-act">
        <button type="button" class="zzz-btn zzz-btn-ghost zzz-btn-sm" data-rank-agent-guide="${agent.id}">查看攻略</button>
        <button type="button" class="zzz-btn zzz-btn-primary zzz-btn-sm" data-rank-agent-clear>退出聚焦</button>
      </div>`;
  }

  function rbar(label, val) {
    const v = Math.round(clamp(val, 0, 100));
    return `<div class="zzz-rbar"><span>${label}</span><i><b style="width:${v}%"></b></i><em>${v}</em></div>`;
  }

  function rankRowMarkup(team, idx, ctx = {}) {
    const members = team.members.map((id) => charById.get(id)).filter(Boolean);
    const owned = members.length === team.members.length && members.every((c) => state.selected.includes(c.id));
    const core = charById.get(team.core);
    const focusId = ctx.focusId || null;
    const podiumCls = !focusId && idx < 3 ? ` is-podium-${idx + 1}` : "";
    const tags = team.tags.slice(0, 2).map((t) => `<span>${esc(t)}</span>`).join("");
    const focusTag = focusId ? `<span class="is-core">${team.core === focusId ? "她当核心" : "她当队友"}</span>` : "";
    const globTag = ctx.globalRank ? `<span>全局 #${ctx.globalRank}</span>` : "";
    return `<li class="zzz-rank-item${podiumCls}${owned ? " is-owned" : ""}">
      <div class="zzz-rank-no">
        <b>${String(idx + 1).padStart(2, "0")}</b>
        ${!focusId && idx < 3 ? `<span class="zzz-rank-medal">TOP ${idx + 1}</span>` : ""}
      </div>
      <div class="zzz-rank-id">
        <button type="button" class="zzz-rank-name" data-rank-axis aria-expanded="false">${esc(team.name)}<i>＋</i></button>
        <div class="zzz-rank-tags">${tags}<span class="is-core">核心 ${esc(core ? core.name : "—")}</span>${focusTag}${globTag}</div>
        <p class="zzz-rank-desc">${esc(team.desc)}</p>
        <div class="zzz-rank-axis"><strong>OPERATION AXIS / 操作轴</strong>${esc(team.rotation)}</div>
      </div>
      <div class="zzz-rank-squad">
        ${members.map((c) => `<button type="button" class="zzz-rank-man${c.id === team.core ? " is-core" : ""}${c.id === focusId ? " is-focus" : ""}" data-rank-guide="${c.id}" title="查看${esc(c.name)}攻略">
          ${avatarMarkup(c, "s34")}
          <span class="zzz-rank-man-name">${esc(c.name)}</span>
          <span class="zzz-rank-man-meta">${elementIcon(c.element, "sm")}${roleIcon(c.role, "sm")}${esc(c.tier)}</span>
        </button>`).join("")}
      </div>
      <div class="zzz-rank-score">
        <div class="zzz-grade" data-grade="${esc(team.grade)}"><small>GRADE</small><b>${esc(team.grade)}</b><span>${team.total.toFixed(1)}</span></div>
        <div class="zzz-rank-bars">${rbar("强", team.strength)}${rbar("协", team.synergy)}${rbar("容", team.comfort)}</div>
      </div>
      <div class="zzz-rank-act">
        <button type="button" class="zzz-btn zzz-btn-primary zzz-btn-sm" data-rank-load="${esc(team.id)}">载入并生成</button>
        <button type="button" class="zzz-btn zzz-btn-ghost zzz-btn-sm" data-rank-copy="${esc(team.id)}">复制队伍</button>
        <span class="zzz-rank-owned">${owned ? "✓ 池内齐人" : "点队名展操作轴"}</span>
      </div>
    </li>`;
  }

  function renderRankList() {
    if (!els.rankList) return;
    rankTeams = buildRankTeams();
    if (els.tabBadgeRank) els.tabBadgeRank.textContent = `${rankTeams.length} 套`;
    const globIdx = new Map(rankTeams.map((t, i) => [t.id, i + 1]));
    const focusAgent = state.rankAgent ? charById.get(state.rankAgent) : null;
    let agentPool = focusAgent ? rankTeams.filter((t) => t.members.includes(focusAgent.id)) : rankTeams;
    const pool = state.rankRole === "all"
      ? agentPool
      : agentPool.filter((t) => { const c = charById.get(t.core); return c && c.role === state.rankRole; });
    const visible = focusAgent ? pool : (state.rankExpanded ? pool : pool.slice(0, RANK_TOP));
    els.rankList.innerHTML = visible.length
      ? visible.map((t, i) => rankRowMarkup(t, i, { focusId: focusAgent ? focusAgent.id : null, globalRank: focusAgent ? globIdx.get(t.id) : null })).join("")
      : `<li class="zzz-card" style="padding:28px;text-align:center;color:var(--text-3)">暂无符合当前筛选条件的队伍。</li>`;
    renderRankAgents();
    renderRankFilters(agentPool);
    renderRankFocus(focusAgent, focusAgent ? visible : []);
    if (els.rankMeta) els.rankMeta.textContent = focusAgent ? `聚焦 · ${visible.length} 套` : `显示 ${visible.length} / ${pool.length} 套`;
    if (els.rankExpand) {
      els.rankExpand.hidden = Boolean(focusAgent);
      els.rankExpand.textContent = state.rankExpanded ? "收起至前十" : `展开全部 ${pool.length} 套`;
    }
  }

  /* ── tier list ───────────────────────────────────────── */
  function renderTierDistribution() {
    if (!els.tierDistribution) return;
    const counts = TIER_ORDER.map((t) => ({ tier: t, count: DATA.characters.filter((c) => c.tier === t).length }));
    const max = Math.max(1, ...counts.map((x) => x.count));
    els.tierDistribution.innerHTML = counts.map(({ tier, count }) => `
      <div class="zzz-tier-dist-row">
        <span>${esc(tier)}</span>
        <span class="zzz-tier-dist-bar"><i style="width:${((count / max) * 100).toFixed(1)}%"></i></span>
        <span>${count}</span>
      </div>`).join("");
  }

  function renderTierList() {
    if (!els.tierList) return;
    els.tierList.innerHTML = TIER_ORDER.map((tier) => {
      const list = DATA.characters.filter((c) => c.tier === tier);
      const agents = list.map((c) => {
        const m = elementMeta(c);
        const sel = state.selected.includes(c.id);
        return `<button type="button" class="zzz-tier-agent${sel ? " is-selected" : ""}" data-tier-agent="${c.id}" style="--el:${m.color}" aria-pressed="${sel}">
          ${avatarMarkup(c, "s28")}
          <span>${esc(c.name)}${c.isNew ? '<span class="zzz-new-flag">NEW</span>' : ""}</span>
          ${elementIcon(c.element, "sm")}${roleIcon(c.role, "sm")}
        </button>`;
      }).join("");
      return `<div class="zzz-tier-row" data-tier="${esc(tier)}">
        <div class="zzz-tier-label">
          <b>${esc(tier)}</b>
          <span>${esc(DATA.tierMeta[tier] || "")}</span>
          <button type="button" class="zzz-tier-add" data-tier-add="${esc(tier)}">+ 全员入池</button>
        </div>
        <div class="zzz-tier-agents">${agents}</div>
      </div>`;
    }).join("");
    renderTierDistribution();
  }

  function updateTierSelection() {
    if (!els.tierList) return;
    els.tierList.querySelectorAll("[data-tier-agent]").forEach((btn) => {
      const sel = state.selected.includes(btn.dataset.tierAgent);
      btn.classList.toggle("is-selected", sel);
      btn.setAttribute("aria-pressed", String(sel));
    });
  }

  /* ── agent guide / dossier modal ─────────────────────── */
  function guideTeamsFor(id) {
    const views = DATA.teams
      .filter((t) => t.members.includes(id))
      .map((t) => presentTeam(t))
      .sort((a, b) => (Number(b.core === id) - Number(a.core === id)) || b.total - a.total);
    if (!views.length) {
      const c = charById.get(id);
      if (c) views.push(presentTeam(autoTeamFor(c, 0, new Set([id]))));
    }
    return views.slice(0, 3);
  }

  function guidePartnersFor(id, limit = 4) {
    return DATA.characters
      .filter((c) => c.id !== id)
      .map((c) => ({ character: c, bonus: pairOf(id, c.id) }))
      .filter((e) => e.bonus > 0)
      .sort((a, b) => b.bonus - a.bonus)
      .slice(0, limit);
  }

  function guideInvestmentFor(c) {
    if (c.tier === "T0" || c.tier === "T0.5") return { weapon: "优先拉满", cinema: "C2 → C6", note: "版本核心，专武与关键影画优先投入，回报最直接。" };
    if (c.tier === "T1") return { weapon: "按队伍补", cinema: "C0 → C2", note: "稳定可用，先保证主C与关键辅助养成，再回头补强。" };
    return { weapon: "可选", cinema: "C0 → C1", note: "对策或过渡位，使用通用音擎即可，把资源留给版本核心。" };
  }

  function engineCardMarkup(eng, label, c) {
    if (!eng) return "";
    const own = Boolean(eng.related && c && eng.related.includes(c.name));
    const stat = [eng.role, eng.sub].filter(Boolean).join(" · ");
    return `<article class="zzz-engine-card${own ? " is-own" : ""}" data-rarity="${esc(eng.rarity || "")}">
      <div class="zzz-engine-art">
        <img src="${esc(engineImgUrl(eng.img))}" alt="${esc(eng.name)}" loading="lazy" decoding="async">
        <i class="zzz-engine-rar">${esc(eng.rarity || "")}</i>
      </div>
      <div class="zzz-engine-copy">
        <span class="zzz-engine-slot">${esc(label)}</span>
        <b>${esc(eng.name)}${own ? '<em class="zzz-engine-own">专属</em>' : ""}</b>
        <small>${esc(stat)}</small>
        <p>${eng.effectName ? `<strong>${esc(eng.effectName)}：</strong>` : ""}${esc(eng.desc || "")}</p>
      </div>
    </article>`;
  }

  function engineSectionMarkup(c) {
    const rec = engineRecFor(c.id);
    if (!rec) {
      return `<section class="zzz-gsec"><h4><span>05</span>音擎推荐</h4><p style="font-size:12.5px;color:var(--text-3)">暂未收录该代理人的音擎数据，按同职业高星音擎搭配即可。</p></section>`;
    }
    const best = rec.best[0] || null;
    const second = rec.best[1] || rec.alt[0] || null;
    const extras = rec.alt.filter((e) => e !== second).slice(0, 4);
    return `<section class="zzz-gsec">
      <h4><span>05</span>音擎推荐</h4>
      <div class="zzz-engine-grid">
        ${engineCardMarkup(best, "首选 · 毕业", c)}
        ${engineCardMarkup(second, "次选 · 下位", c)}
      </div>
      ${extras.length ? `<div class="zzz-engine-more"><span class="zzz-mono">更多可选</span>${extras.map((e) => `<span class="zzz-engine-mini" title="${esc(e.name)} · ${esc(e.effectName || "")}"><img src="${esc(engineImgUrl(e.img))}" alt="${esc(e.name)}" loading="lazy">${esc(e.name)} (${esc(e.rarity || "")})</span>`).join("")}</div>` : ""}
    </section>`;
  }

  function guideMarkup(c) {
    const rg = ROLE_GUIDES[c.role] || ROLE_GUIDES["强攻"];
    const eg = ELEMENT_GUIDES[c.element] || ELEMENT_GUIDES["物理"];
    const teams = guideTeamsFor(c.id);
    const partners = guidePartnersFor(c.id);
    const inv = guideInvestmentFor(c);
    const tNote = (TIER_GUIDE_NOTE[c.tier] || "").replace(/。$/, "");
    const bestTeam = teams[0] || null;
    const bestPartner = partners[0] || null;
    const faction = c.faction && c.faction !== "—" ? c.faction : "独立阵营";

    const teamsHtml = teams.map((team) => `
      <article class="zzz-gteam">
        <div class="zzz-gteam-top">
          <b>${esc(team.name)}</b>
          <span class="zzz-gteam-grade">${esc(team.grade)} · ${team.total.toFixed(1)}</span>
        </div>
        <div class="zzz-gteam-members">
          ${team.members.map((mid) => {
            const mc = charById.get(mid);
            if (!mc) return "";
            return `<button type="button" class="zzz-gmember${mid === c.id ? " is-focus" : ""}" data-guide-jump="${mc.id}">
              ${avatarMarkup(mc, "s28")}
              <div><b>${esc(mc.name)}</b><small>${esc(mc.element)}·${esc(mc.role)}</small></div>
            </button>`;
          }).join("")}
        </div>
        <p class="zzz-gteam-rot">${esc(team.rotation || team.desc || "")}</p>
      </article>`).join("");

    const partnersHtml = partners.length
      ? `<div class="zzz-gpartners">${partners.map((p) => `
          <button type="button" class="zzz-gpartner" data-guide-jump="${p.character.id}" title="查看${esc(p.character.name)}档案">
            ${avatarMarkup(p.character, "s40")}
            <b>${esc(p.character.name)}</b>
            <small>协同 +${p.bonus}</small>
          </button>`).join("")}</div>`
      : '<p style="font-size:12.5px;color:var(--text-3)">暂无专项协同记录，按「击破 + 支援 + 主C」互补配队即可。</p>';

    return `
      <p class="zzz-guide-summary">${c.title ? `「${esc(c.title)}」` : ""}${esc(c.name)}隶属${esc(faction)}，定位 ${esc(c.element)}·${esc(c.role)}，${esc(DATA.version)} 环境评级 ${esc(c.tier)}${tNote ? `（${esc(tNote)}）` : ""}。${rg.mechanic}${eg.mechanic}</p>
      <div class="zzz-guide-stats">
        <div class="zzz-guide-stat"><small>${esc(DATA.version)} 评级</small><b>${esc(c.tier)}</b><span>${esc(tNote)}</span></div>
        <div class="zzz-guide-stat"><small>精选队伍</small><b>${teams.length} 套</b><span>${bestTeam ? esc(bestTeam.name) : "待开发"}</span></div>
        <div class="zzz-guide-stat"><small>最佳搭档</small><b class="is-name">${bestPartner ? esc(bestPartner.character.name) + " +" + bestPartner.bonus : "按定位补位"}</b><span>${bestPartner ? "协同加成最高" : "职业互补"}</span></div>
      </div>
      <section class="zzz-gsec">
        <h4><span>01</span>机制拆解</h4>
        <div class="zzz-gcards">
          <article class="zzz-gcard"><span class="zzz-gcard-label">${roleIcon(c.role, "sm")}定位 · ${esc(c.role)}</span><p>${rg.mechanic}</p></article>
          <article class="zzz-gcard"><span class="zzz-gcard-label">${elementIcon(c.element, "sm")}属性 · ${esc(c.element)}</span><p>${eg.mechanic}</p></article>
          <article class="zzz-gcard"><span class="zzz-gcard-label">环境 · ${esc(c.tier)}</span><p>${tNote ? esc(tNote) + "。" : ""}${bestTeam ? `最契合队伍为「${esc(bestTeam.name)}」。` : ""}</p></article>
        </div>
      </section>
      <section class="zzz-gsec">
        <h4><span>02</span>技能与操作</h4>
        <div class="zzz-gtips">
          <div class="zzz-gtip"><b>技能优先级</b><p>${rg.skill}</p></div>
          <div class="zzz-gtip"><b>属性处理</b><p>${eg.tip}</p></div>
          <div class="zzz-gtip"><b>推荐循环</b><p>${bestTeam ? esc(bestTeam.rotation || rg.tip) : rg.tip}</p></div>
          <div class="zzz-gtip"><b>实战细节</b><p>${rg.tip}</p></div>
        </div>
      </section>
      <section class="zzz-gsec"><h4><span>03</span>推荐配队</h4><div class="zzz-gteams">${teamsHtml}</div></section>
      <section class="zzz-gsec"><h4><span>04</span>最佳搭档（点击可切换档案）</h4>${partnersHtml}</section>
      ${engineSectionMarkup(c)}
      <section class="zzz-gsec">
        <h4><span>06</span>养成建议</h4>
        <div class="zzz-ginvest">
          <div><small>专武优先度</small><b>${inv.weapon}</b></div>
          <div><small>影画目标</small><b>${inv.cinema}</b></div>
          <div><small>阵容定位</small><b>${rg.label}</b></div>
        </div>
        <p class="zzz-ginvest-note">${inv.note} 评分模型中：专武 1★ +4、5★ +8；影画按级累计并在 1/2/4/6 级获得额外节点加成。</p>
      </section>`;
  }

  function updateGuideSelect() {
    if (!els.guideSelect || !state.guideId) return;
    const sel = state.selected.includes(state.guideId);
    els.guideSelect.textContent = sel ? "移出角色池" : "加入角色池";
    els.guideSelect.classList.toggle("zzz-btn-ghost", sel);
    els.guideSelect.classList.toggle("zzz-btn-primary", !sel);
  }

  function openGuide(id) {
    const c = charById.get(id);
    if (!c || !els.guideModal) return;
    state.guideId = id;
    heroState.blocked = true;
    refreshHeroTimer();
    const m = elementMeta(c);
    const faction = c.faction && c.faction !== "—" ? c.faction : "独立阵营";
    if (els.guidePanel) els.guidePanel.style.setProperty("--el", m.color);
    if (els.guideWatermark) els.guideWatermark.textContent = monogramOf(c);
    if (els.guideArtKicker) els.guideArtKicker.textContent = `${faction} // ${c.tier} // ${c.element}·${c.role}`;
    if (els.guideTitle) els.guideTitle.textContent = c.name;
    if (els.guideArtTitle) els.guideArtTitle.textContent = c.title || `${c.element} · ${c.role}`;
    if (els.guideArtTags) {
      els.guideArtTags.innerHTML = `
        <span>${elementIcon(c.element, "sm")}${esc(c.element)}</span>
        <span>${roleIcon(c.role, "sm")}${esc(c.role)}</span>
        <span class="is-tier">${esc(c.tier)}</span>`;
    }
    if (els.guideArtImg) {
      els.guideArtImg.classList.remove("is-missing");
      els.guideArtImg.src = `${ASSET_BASE}fullart/${c.id}.webp`;
      els.guideArtImg.alt = `${c.name}立绘`;
    }
    if (els.guideContent) els.guideContent.innerHTML = guideMarkup(c);
    if (els.guideScroll) els.guideScroll.scrollTop = 0;
    updateGuideSelect();
    els.guideModal.classList.remove("hidden");
    syncBodyModalLock();
  }

  function closeGuide() {
    if (!els.guideModal || els.guideModal.classList.contains("hidden")) return;
    els.guideModal.classList.add("hidden");
    state.guideId = null;
    heroState.blocked = false;
    refreshHeroTimer();
    syncBodyModalLock();
  }

  function navigateGuide(dir) {
    if (!state.guideId) return;
    const idx = GUIDE_ORDER.findIndex((c) => c.id === state.guideId);
    if (idx === -1) return;
    const next = GUIDE_ORDER[(idx + dir + GUIDE_ORDER.length) % GUIDE_ORDER.length];
    openGuide(next.id);
  }

  /* ── hero showcase carousel ──────────────────────────── */
  function updateHeroMetric(key, val) {
    if (!els.heroMetrics) return;
    const bar = els.heroMetrics.querySelector(`[data-hero-metric="${key}"]`);
    const num = els.heroMetrics.querySelector(`[data-hero-value="${key}"]`);
    if (bar) bar.style.width = `${Math.round(val)}%`;
    if (num) num.textContent = String(Math.round(val));
  }

  function refreshHeroTimer() {
    if (heroState.timer) { clearTimeout(heroState.timer); heroState.timer = null; }
    if (!bridge.isOpen() || !heroState.entries.length || heroState.hovered || heroState.focused || heroState.blocked || document.hidden) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || heroState.entries.length < 2) return;
    heroState.timer = window.setTimeout(() => {
      heroState.timer = null;
      setHeroSlide(heroState.index + 1);
    }, HERO_ROTATE_MS);
  }

  function setHeroSlide(nextIdx) {
    const entries = heroState.entries;
    if (!entries.length) return;
    const idx = ((nextIdx % entries.length) + entries.length) % entries.length;
    heroState.index = idx;
    const c = entries[idx];
    const m = elementMeta(c);
    const faction = c.faction && c.faction !== "—" ? c.faction : "独立阵营";
    if (els.heroVisual) els.heroVisual.style.setProperty("--el", m.color);
    if (els.heroSlides) {
      els.heroSlides.querySelectorAll(".zzz-hero-slide").forEach((s, i) => s.classList.toggle("is-active", i === idx));
    }
    if (els.heroThumbs) {
      els.heroThumbs.querySelectorAll(".zzz-hero-thumb").forEach((t, i) => t.classList.toggle("is-active", i === idx));
    }
    const pad = String(idx + 1).padStart(2, "0");
    if (els.heroCounter) els.heroCounter.textContent = `${pad} / ${String(entries.length).padStart(2, "0")}`;
    if (els.heroIndex) els.heroIndex.textContent = pad;
    if (els.heroGhost) els.heroGhost.textContent = c.name;
    if (els.heroMeta) {
      els.heroMeta.innerHTML = `
        <span class="zzz-hero-kicker">${esc(faction)} // ${esc(c.tier)}</span>
        <b>${esc(c.name)}</b>
        <span class="zzz-hero-subtitle">${esc(c.title || c.element + "·" + c.role)}</span>
        <div class="zzz-hero-badges">
          <span>${elementIcon(c.element, "sm")}${esc(c.element)}</span>
          <span>${roleIcon(c.role, "sm")}${esc(c.role)}</span>
          <span class="tier">${esc(c.tier)}</span>
        </div>
        <button type="button" class="zzz-hero-guide-btn" data-hero-guide="${c.id}">查看作战档案 ↗</button>`;
      els.heroMeta.classList.remove("is-anim");
      void els.heroMeta.offsetWidth;
      els.heroMeta.classList.add("is-anim");
    }
    const team = guideTeamsFor(c.id)[0] || null;
    if (team && els.heroTeamName && els.heroTeamScore) {
      els.heroTeamName.textContent = team.name;
      els.heroTeamScore.textContent = `${team.grade} · ${team.total.toFixed(1)}`;
      els.heroTeamScore.style.color = GRADE_ACCENT[team.grade] || "#d8ff3e";
      updateHeroMetric("strength", team.strength);
      updateHeroMetric("synergy", team.synergy);
      updateHeroMetric("comfort", team.comfort);
    }
    refreshHeroTimer();
  }

  function renderHeroCarousel() {
    if (!els.heroSlides || !els.heroThumbs) return;
    heroState.entries = FEATURED_AGENT_IDS.map((id) => charById.get(id)).filter(Boolean);
    if (!heroState.entries.length) return;
    els.heroSlides.innerHTML = heroState.entries.map((c, i) => `
      <div class="zzz-hero-slide${i === 0 ? " is-active" : ""}">
        <img src="${ASSET_BASE}fullart/${c.id}.webp" alt="${esc(c.name)}立绘" decoding="async">
      </div>`).join("");
    els.heroThumbs.innerHTML = heroState.entries.map((c, i) => {
      const m = elementMeta(c);
      return `<button type="button" class="zzz-hero-thumb${i === 0 ? " is-active" : ""}" data-hero-index="${i}" style="--el:${m.color}" title="${esc(c.name)}">
        <img src="${ASSET_BASE}portraits/${c.id}.webp" alt="${esc(c.name)}">
      </button>`;
    }).join("");
    setHeroSlide(0);
  }

  /* ── gacha simulation ────────────────────────────────── */
  function gachaPools() {
    const featured = charById.get(gachaState.featured) || DATA.characters[0];
    const others = DATA.characters.filter((c) => c.id !== featured.id);
    return {
      featured,
      aPool: others.filter((c) => c.tier === "T0" || c.tier === "T0.5"),
      bPool: others.filter((c) => c.tier !== "T0" && c.tier !== "T0.5")
    };
  }
  const gachaRemaining = () => Math.max(1, GACHA_PITY - gachaState.pity);

  function populateGachaSelect() {
    if (!els.gachaSelect) return;
    els.gachaSelect.innerHTML = TIER_ORDER.map((tier) => {
      const list = DATA.characters.filter((c) => c.tier === tier);
      if (!list.length) return "";
      return `<optgroup label="${esc(tier)} · ${esc(DATA.tierMeta[tier] || "")}">
        ${list.map((c) => `<option value="${c.id}">${esc(c.name)} · ${esc(c.element)}${esc(c.role)}</option>`).join("")}
      </optgroup>`;
    }).join("");
    els.gachaSelect.value = gachaState.featured;
  }

  function updateGachaUI() {
    const { featured, aPool, bPool } = gachaPools();
    const m = elementMeta(featured);
    const rem = gachaRemaining();
    if (els.gachaPityCount) els.gachaPityCount.textContent = String(rem);
    if (els.tabBadgeGacha) els.tabBadgeGacha.textContent = `保底 ${rem}`;
    if (els.gachaHudPity) els.gachaHudPity.textContent = `S PITY ${rem}`;
    if (els.gachaFootPity) els.gachaFootPity.textContent = `距离 S 保底 ${rem} 抽`;
    if (els.gachaPoolNote) els.gachaPoolNote.textContent = `A 级池 ${aPool.length} 名 · B 级池 ${bPool.length} 名 · 仅「${featured.name}」为唯一 S 级`;
    if (els.gachaFeatured) els.gachaFeatured.style.setProperty("--el", m.color);
    if (els.gachaFeaturedImg) { els.gachaFeaturedImg.src = `${ASSET_BASE}fullart/${featured.id}.webp`; els.gachaFeaturedImg.alt = `${featured.name}立绘`; }
    if (els.gachaFeaturedName) els.gachaFeaturedName.textContent = featured.name;
    if (els.gachaFeaturedTitle) els.gachaFeaturedTitle.textContent = featured.title || `${featured.element} · ${featured.role}`;
    if (els.gachaSelect && els.gachaSelect.value !== featured.id) els.gachaSelect.value = featured.id;
    const made = clamp(gachaState.pity, 0, GACHA_PITY);
    if (els.gachaPityFill) els.gachaPityFill.style.width = `${((made / GACHA_PITY) * 100).toFixed(1)}%`;
    if (els.gachaPityRemain) els.gachaPityRemain.textContent = `距离 S 保底 ${rem} 抽`;
    if (els.gachaTotal) els.gachaTotal.textContent = `累计 ${gachaState.total} 抽`;
  }

  function renderGachaHistory() {
    if (!els.gachaHistoryList) return;
    if (els.gachaTotal) els.gachaTotal.textContent = `累计 ${gachaState.total} 抽`;
    if (!gachaState.history.length) {
      els.gachaHistoryList.innerHTML = '<p class="zzz-history-empty">还没有抽取记录。单抽或十连后，这里会保留最近 24 次信号。</p>';
      return;
    }
    els.gachaHistoryList.innerHTML = gachaState.history.map((item) => {
      const c = charById.get(item.id);
      if (!c) return "";
      const time = new Date(item.ts).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
      return `<button type="button" class="zzz-hist-item is-${item.rarity.toLowerCase()}" data-history-id="${c.id}">
        <span class="zzz-hist-rank">${item.rarity}</span>
        ${avatarMarkup(c, "s28")}
        <span class="zzz-hist-copy"><b>${esc(c.name)}</b><small>${time} · ${item.rarity}-RANK</small></span>
      </button>`;
    }).join("");
  }

  function pickRandom(list) {
    return list && list.length ? list[Math.floor(randomFloat() * list.length)] : null;
  }

  function createGachaResults(count, demo = false) {
    const { featured, aPool, bPool } = gachaPools();
    const results = [];
    for (let i = 0; i < count; i += 1) {
      let rarity = "S";
      if (!demo) {
        if (gachaState.pity + 1 >= GACHA_PITY) rarity = "S";
        else {
          const r = randomFloat();
          rarity = r < GACHA_S_RATE ? "S" : r < GACHA_S_RATE + GACHA_A_RATE ? "A" : "B";
        }
      }
      const character = rarity === "S" ? featured
        : rarity === "A" ? (pickRandom(aPool.length ? aPool : bPool) || featured)
        : (pickRandom(bPool.length ? bPool : aPool) || featured);
      results.push({ rarity, character });
      if (!demo) {
        if (rarity === "S") gachaState.pity = 0;
        else gachaState.pity += 1;
      }
    }
    if (!demo && count >= 10 && !results.some((x) => x.rarity !== "B")) {
      const idx = results.findIndex((x) => x.rarity === "B");
      if (idx !== -1) results[idx] = { rarity: "A", character: pickRandom(aPool.length ? aPool : bPool) || featured };
    }
    if (!demo) {
      gachaState.total += count;
      const ts = Date.now();
      results.slice().reverse().forEach((item) => {
        gachaState.history.unshift({ id: item.character.id, name: item.character.name, rarity: item.rarity, ts });
      });
      gachaState.history = gachaState.history.slice(0, GACHA_HISTORY_LIMIT);
      persist();
      updateGachaUI();
      renderGachaHistory();
    }
    return results;
  }

  function clearGachaTimers() {
    gachaState.timers.forEach((t) => clearTimeout(t));
    gachaState.timers = [];
  }
  function gachaDelay(fn, ms) {
    const t = window.setTimeout(fn, ms);
    gachaState.timers.push(t);
    return t;
  }
  function stopGachaFreq() {
    if (gachaState.freqTimer) { clearInterval(gachaState.freqTimer); gachaState.freqTimer = null; }
  }
  function startGachaFreq() {
    stopGachaFreq();
    const msgs = ["正在搜索信号...", "扫描频段 03...", "检测异常波形...", "正在锁定代理人信号..."];
    let tick = 0;
    gachaState.freqTimer = window.setInterval(() => {
      if (gachaState.phase !== "search") return;
      if (els.gachaFreq) {
        els.gachaFreq.textContent = `${String(Math.floor(randomFloat() * 100)).padStart(2, "0")}.${String(Math.floor(randomFloat() * 100)).padStart(2, "0")}`;
      }
      if (els.gachaStatus && tick % 18 === 0) {
        els.gachaStatus.textContent = msgs[Math.min(msgs.length - 1, Math.floor(tick / 18))];
      }
      tick += 1;
    }, 90);
  }
  function stopGachaNoise() {
    if (gachaState.noiseFrame) cancelAnimationFrame(gachaState.noiseFrame);
    gachaState.noiseFrame = null;
    if (els.gachaNoise) {
      const ctx = els.gachaNoise.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, els.gachaNoise.width, els.gachaNoise.height);
    }
  }
  function startGachaNoise() {
    const c = els.gachaNoise;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    c.width = 320; c.height = 180;
    const img = ctx.createImageData(c.width, c.height);
    const d = img.data;
    let last = 0;
    const draw = (t) => {
      if (gachaState.phase !== "search") return;
      if (t - last > 50) {
        for (let i = 0; i < d.length; i += 4) {
          const v = (randomFloat() * 255) | 0;
          d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 42;
        }
        ctx.putImageData(img, 0, 0);
        last = t;
      }
      gachaState.noiseFrame = requestAnimationFrame(draw);
    };
    gachaState.noiseFrame = requestAnimationFrame(draw);
  }
  function syncGachaMuteBtn() {
    if (!els.gachaMuteBtn || !els.gachaFilm) return;
    els.gachaMuteBtn.textContent = els.gachaFilm.muted ? "🔇 演出静音" : "🔊 演出有声";
  }
  function stopGachaFilm() {
    gachaState.filmToken += 1;
    gachaState.filmActive = false;
    if (els.gachaScreen) els.gachaScreen.classList.remove("has-film");
    if (els.gachaFilm) els.gachaFilm.pause();
  }
  function fallbackGachaSearch() {
    if (gachaState.phase !== "search" || !gachaState.filmActive) return;
    stopGachaFilm();
    startGachaNoise();
    startGachaFreq();
    const rar = gachaState.session && gachaState.session.best && gachaState.session.best.rarity;
    gachaDelay(() => revealGacha(), rar === "S" ? 2300 : rar === "A" ? 1600 : 1200);
  }
  function startGachaFilm() {
    const film = els.gachaFilm;
    if (!film || !els.gachaScreen) return false;
    film.pause();
    try { film.currentTime = 0; } catch (e) {}
    const musicOn = Boolean(bridge.isMusicPlaying && bridge.isMusicPlaying());
    film.volume = 0.55;
    // 如果拾音正在放音乐, 默认静音抽卡视频以免声音打架(用户可随时点右上角切有声)
    film.muted = musicOn;
    syncGachaMuteBtn();
    gachaState.filmActive = true;
    const token = ++gachaState.filmToken;
    const alive = () => token === gachaState.filmToken && gachaState.phase === "search" && gachaState.filmActive;
    els.gachaScreen.classList.add("has-film");
    let settled = false;
    const fail = () => { if (!settled && alive()) { settled = true; fallbackGachaSearch(); } };
    try {
      const p = film.play();
      if (p && typeof p.then === "function") {
        p.then(() => { settled = true; }).catch(() => {
          if (settled || !alive()) return;
          film.muted = true;
          syncGachaMuteBtn();
          const retry = film.play();
          if (retry && typeof retry.then === "function") retry.then(() => { settled = true; }).catch(fail);
          else fail();
        });
      }
    } catch (e) { fail(); return true; }
    const dur = Number.isFinite(film.duration) && film.duration > 0 ? film.duration : 5.2;
    gachaDelay(() => { if (gachaState.phase === "search" && gachaState.filmActive) revealGacha(); }, dur * 1000 + 1200);
    return true;
  }

  function renderGachaActions(target, phase) {
    if (!target || !gachaState.session) return;
    const s = gachaState.session;
    if (phase === "results") {
      target.innerHTML = `<button type="button" class="zzz-gacha-act-btn is-primary" data-gacha-action="again">${s.count >= 10 ? "再来十连" : "再抽一次"}</button>
        <button type="button" class="zzz-gacha-act-btn" data-gacha-action="exit">结束</button>`;
    } else if (s.count > 1) {
      target.innerHTML = `<button type="button" class="zzz-gacha-act-btn is-primary" data-gacha-action="view-all">查看全部结果</button>
        <button type="button" class="zzz-gacha-act-btn" data-gacha-action="exit">结束</button>`;
    } else {
      target.innerHTML = `<button type="button" class="zzz-gacha-act-btn is-primary" data-gacha-action="again">${s.demo ? "再演示一次" : "再抽一次"}</button>
        <button type="button" class="zzz-gacha-act-btn" data-gacha-action="exit">结束</button>`;
    }
  }

  function revealGacha() {
    if (!gachaState.session || gachaState.phase !== "search") return;
    clearGachaTimers();
    stopGachaFilm();
    stopGachaNoise();
    stopGachaFreq();
    gachaState.phase = "reveal";
    const { best, demo, count } = gachaState.session;
    const c = best.character;
    const r = best.rarity;
    const rank = GACHA_RARITY[r];
    const m = elementMeta(c);
    els.gachaScreen.className = `zzz-gacha-screen rarity-${r.toLowerCase()}`;
    els.gachaScreen.style.setProperty("--el", m.color);
    els.gachaScreen.style.setProperty("--rc", rank.color);
    els.gachaRank.textContent = r;
    els.gachaRevealImg.src = `${ASSET_BASE}fullart/${c.id}.webp`;
    els.gachaRevealImg.alt = `${c.name}立绘`;
    els.gachaRevealKicker.textContent = `${demo ? "DEMO // " : ""}${rank.label} // SIGNAL LOCKED`;
    els.gachaStageTitle.textContent = c.name;
    els.gachaRevealTitle.textContent = c.title || `${c.element} · ${c.role}`;
    els.gachaRevealTags.innerHTML = `
      <span>${elementIcon(c.element, "sm")}${esc(c.element)}</span>
      <span>${roleIcon(c.role, "sm")}${esc(c.role)}</span>
      <span>${esc(c.tier)}</span>
      ${r === "S" ? '<span class="is-s">UNIQUE S</span>' : ""}`;
    els.gachaStars.textContent = `${"★".repeat(rank.stars)}${"☆".repeat(5 - rank.stars)}`;
    els.gachaSearch.hidden = true;
    els.gachaReveal.hidden = false;
    els.gachaResults.hidden = true;
    els.gachaSkip.hidden = count <= 1;
    els.gachaFlash.classList.remove("is-active");
    void els.gachaFlash.offsetWidth;
    els.gachaFlash.classList.add("is-active");
    renderGachaActions(els.gachaActions, "reveal");
    els.gachaActions.hidden = false;
    if (count > 1) gachaDelay(() => showGachaResults(), 3400);
  }

  function showGachaResults() {
    if (!gachaState.session) return;
    clearGachaTimers();
    stopGachaFilm();
    stopGachaNoise();
    stopGachaFreq();
    gachaState.phase = "results";
    const results = gachaState.session.results;
    const counts = {};
    results.forEach((x) => { counts[x.character.id] = (counts[x.character.id] || 0) + 1; });
    const seen = {};
    els.gachaResultCount.textContent = `${results.length} RESULTS`;
    els.gachaResultGrid.innerHTML = results.map((item, idx) => {
      const c = item.character;
      const rank = GACHA_RARITY[item.rarity];
      const dup = counts[c.id] > 1 && (seen[c.id] = (seen[c.id] || 0) + 1) > 1;
      return `<article class="zzz-gacha-card rarity-${item.rarity.toLowerCase()}" style="--rc:${rank.color};--i:${idx}">
        <span class="zzz-gacha-card-rank">${item.rarity}</span>
        <span class="zzz-gacha-card-stars">${"★".repeat(rank.stars)}</span>
        <div class="zzz-gacha-card-art"><img src="${ASSET_BASE}portraits/${c.id}.webp" alt="${esc(c.name)}"></div>
        ${dup ? '<span class="zzz-gacha-card-dup">重复</span>' : ""}
        <div class="zzz-gacha-card-meta">
          <b>${esc(c.name)}</b>
          <small>${elementIcon(c.element, "sm")}${esc(c.element)} ${roleIcon(c.role, "sm")}${esc(c.role)}</small>
        </div>
      </article>`;
    }).join("");
    els.gachaSearch.hidden = true;
    els.gachaReveal.hidden = true;
    els.gachaResults.hidden = false;
    els.gachaSkip.hidden = true;
    renderGachaActions(els.gachaResultActions, "results");
  }

  function runGacha(count, demo = false) {
    if (!els.gachaModal) return;
    gachaState.lastCount = count;
    const results = createGachaResults(count, demo);
    const best = results.reduce((w, x) => (GACHA_RARITY[x.rarity].stars > GACHA_RARITY[w.rarity].stars ? x : w), results[0]);
    gachaState.session = { results, count, demo, best };
    gachaState.phase = "search";
    clearGachaTimers();
    stopGachaNoise();
    stopGachaFreq();
    heroState.blocked = true;
    refreshHeroTimer();
    els.gachaModal.classList.remove("hidden");
    syncBodyModalLock();
    updateGachaUI();
    els.gachaScreen.className = "zzz-gacha-screen";
    els.gachaSearch.hidden = false;
    els.gachaReveal.hidden = true;
    els.gachaResults.hidden = true;
    els.gachaActions.hidden = true;
    els.gachaSkip.hidden = false;
    els.gachaFlash.classList.remove("is-active");
    if (els.gachaFreq) els.gachaFreq.textContent = "00.00";
    if (els.gachaStatus) els.gachaStatus.textContent = "正在搜索信号...";
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gachaDelay(() => revealGacha(), 180);
      return;
    }
    startGachaFreq();
    if (startGachaFilm()) return;
    startGachaNoise();
    gachaDelay(() => revealGacha(), best.rarity === "S" ? 2300 : best.rarity === "A" ? 1600 : 1200);
  }

  function closeGacha() {
    if (!els.gachaModal || els.gachaModal.classList.contains("hidden")) return;
    clearGachaTimers();
    stopGachaFilm();
    stopGachaNoise();
    stopGachaFreq();
    gachaState.phase = "idle";
    gachaState.session = null;
    els.gachaModal.classList.add("hidden");
    heroState.blocked = false;
    refreshHeroTimer();
    syncBodyModalLock();
  }

  function hasModalOpen() {
    return Boolean(
      (els.copyModal && !els.copyModal.classList.contains("hidden")) ||
      (els.gachaModal && !els.gachaModal.classList.contains("hidden")) ||
      (els.guideModal && !els.guideModal.classList.contains("hidden"))
    );
  }

  function syncBodyModalLock() {
    document.body.classList.toggle("zzz-modal-open", hasModalOpen());
  }

  /* ── event bindings ──────────────────────────────────── */
  function bindEvents() {
    // 图片加载失败只作用在 ZZZ 内部容器, 不污染拾音图片
    [els.page, els.guideModal, els.gachaModal].filter(Boolean).forEach((root) => {
      root.addEventListener("error", (e) => {
        if (e.target instanceof HTMLImageElement) e.target.classList.add("is-missing");
      }, true);
    });

    // Tab 切换
    els.tabsBar?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-zzz-tab]");
      if (btn) switchTab(btn.dataset.zzzTab);
    });

    els.startBuild?.addEventListener("click", () => {
      switchTab("builder");
      els.tabsBar?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    els.heroDemo?.addEventListener("click", () => runGacha(1, true));
    els.heroShare?.addEventListener("click", copySharePool);
    els.quickGen?.addEventListener("click", () => {
      switchTab("builder");
      requestGeneration({ scroll: true });
    });

    // Hero 轮播
    if (els.heroVisual) {
      els.heroVisual.addEventListener("mouseenter", () => { heroState.hovered = true; refreshHeroTimer(); });
      els.heroVisual.addEventListener("mouseleave", () => { heroState.hovered = false; refreshHeroTimer(); });
      els.heroVisual.addEventListener("click", (e) => {
        const g = e.target.closest("[data-hero-guide]");
        if (g) { openGuide(g.dataset.heroGuide); return; }
        const t = e.target.closest("[data-hero-index]");
        if (t) setHeroSlide(Number(t.dataset.heroIndex));
      });
      els.heroPrev?.addEventListener("click", () => setHeroSlide(heroState.index - 1));
      els.heroNext?.addEventListener("click", () => setHeroSlide(heroState.index + 1));
    }
    document.addEventListener("visibilitychange", refreshHeroTimer);

    // 搜索框与联想
    els.input?.addEventListener("input", () => openSuggestions(els.input.value));
    els.input?.addEventListener("focus", () => openSuggestions(els.input.value));
    els.input?.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); if (els.suggestions.hidden) openSuggestions(els.input.value); else moveSuggestion(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); if (els.suggestions.hidden) openSuggestions(els.input.value); else moveSuggestion(-1); }
      else if (e.key === "Enter") {
        e.preventDefault();
        if (!state.suggestionList.length) { if (els.input.value.trim()) toast("没有找到对应代理人"); return; }
        chooseSuggestion(state.activeSuggestion >= 0 ? state.activeSuggestion : 0);
      } else if (e.key === "Escape") { e.stopPropagation(); closeSuggestions(); }
      else if (e.key === "Tab") closeSuggestions();
    });
    els.suggestions?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sug-id]");
      if (!btn) return;
      const idx = state.suggestionList.findIndex((c) => c.id === btn.dataset.sugId);
      if (idx >= 0) chooseSuggestion(idx);
    });
    els.page?.addEventListener("click", (e) => {
      if (els.searchWrap && !els.searchWrap.contains(e.target)) closeSuggestions();
    });

    // 已选 chips / 清空 / 随机 / 快速选择 / 预设
    els.selectedChips?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-remove]");
      if (btn) removeAgent(btn.dataset.remove);
    });
    els.clearSelected?.addEventListener("click", () => {
      if (!state.selected.length) return;
      state.selected = [];
      state.investments = {};
      afterSelectionChange();
      toast("已清空角色池与养成配置");
    });
    els.diceBtn?.addEventListener("click", fillRandomPool);
    els.quickPicks?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-quick-id]");
      if (b) toggleAgent(b.dataset.quickId);
    });
    els.presetGrid?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-preset]");
      if (b) applyPreset(ROSTER_PRESETS[Number(b.dataset.preset)]);
    });

    // 队伍数 / 模式 / 生成
    els.teamCount?.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-count]");
      if (b) setCount(Number(b.dataset.count));
    });
    els.teamMode?.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-mode]");
      if (b) setMode(b.dataset.mode);
    });
    els.generateBtn?.addEventListener("click", () => requestGeneration({ scroll: true }));

    // 养成调校
    els.investToggle?.addEventListener("click", () => {
      state.investCollapsed = !state.investCollapsed;
      els.investShell?.classList.toggle("is-collapsed", state.investCollapsed);
      els.investToggle.textContent = state.investCollapsed ? "展开调校" : "收起";
    });
    els.investGrid?.addEventListener("click", (e) => {
      const star = e.target.closest("[data-star-id]");
      if (star) { setInvestment(star.dataset.starId, { weapon: true, weaponStars: Number(star.dataset.star) }); return; }
      const wb = e.target.closest("[data-weapon-id]");
      if (wb) setInvestment(wb.dataset.weaponId, { weapon: !investmentOf(wb.dataset.weaponId).weapon });
    });
    els.investGrid?.addEventListener("change", (e) => {
      const sel = e.target.closest("[data-cine-id]");
      if (sel) setInvestment(sel.dataset.cineId, { cinema: Number(sel.value) });
    });

    // 视觉选角墙
    els.rosterFilters?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-roster-kind]");
      if (!b) return;
      if (b.dataset.rosterKind === "element") state.rosterElement = b.dataset.rosterValue;
      else state.rosterRole = b.dataset.rosterValue;
      renderRosterFilters();
      renderRoster();
    });
    els.rosterGrid?.addEventListener("click", (e) => {
      if (e.target.closest("[data-roster-reset]")) { resetRosterFilters(); return; }
      const g = e.target.closest("[data-guide-id]");
      if (g) { openGuide(g.dataset.guideId); return; }
      const t = e.target.closest("[data-roster-id]");
      if (t) toggleAgent(t.dataset.rosterId);
    });
    if (els.rosterSearch) {
      let rt = 0;
      els.rosterSearch.addEventListener("input", () => {
        clearTimeout(rt);
        rt = setTimeout(() => { state.rosterQuery = els.rosterSearch.value; renderRoster(); }, 100);
      });
    }
    els.rosterOnly?.addEventListener("click", () => {
      state.rosterOnlySelected = !state.rosterOnlySelected;
      els.rosterOnly.classList.toggle("is-active", state.rosterOnlySelected);
      els.rosterOnly.setAttribute("aria-pressed", String(state.rosterOnlySelected));
      renderRoster();
    });

    // 结果区
    els.shareBtn?.addEventListener("click", copySharePool);
    els.regenerateBtn?.addEventListener("click", () => requestGeneration({ scroll: true }));
    els.copyBtn?.addEventListener("click", copyPlan);
    els.results?.addEventListener("click", (e) => {
      const cp = e.target.closest("[data-team-copy]");
      if (cp) { copyTeam(Number(cp.dataset.teamCopy)); return; }
      const g = e.target.closest("[data-guide-id]");
      if (g) { openGuide(g.dataset.guideId); return; }
      const sw = e.target.closest("[data-swap-id]");
      if (sw) swapMember(Number(sw.dataset.team), Number(sw.dataset.slot), sw.dataset.swapId);
    });
    els.emptyState?.addEventListener("click", (e) => {
      const p = e.target.closest("[data-empty-preset]");
      if (p) { applyPreset(ROSTER_PRESETS[Number(p.dataset.emptyPreset)], { generate: true }); return; }
      const tab = e.target.closest("[data-jump-tab]");
      if (tab) switchTab(tab.dataset.jumpTab, true);
    });
    els.pullPlan?.addEventListener("click", (e) => {
      const add = e.target.closest("[data-pull-add]");
      if (add) {
        const id = add.dataset.pullAdd;
        const c = charById.get(id);
        if (c && addAgent(id)) toast(`已把 ${c.name} 加入角色池，方案已自动重算`);
        return;
      }
      const g = e.target.closest("[data-pull-guide]");
      if (g) { openGuide(g.dataset.pullGuide); return; }
      const ga = e.target.closest("[data-pull-gacha]");
      if (ga) {
        const id = ga.dataset.pullGacha;
        const c = charById.get(id);
        if (c) {
          gachaState.featured = id;
          persist();
          updateGachaUI();
          switchTab("gacha", true);
          toast(`信号搜索已切换为「${c.name}」限定卡池`);
        }
      }
    });

    // 排行区
    els.rankFilters?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-rank-role]");
      if (b) { state.rankRole = b.dataset.rankRole; renderRankList(); }
    });
    els.rankAgents?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-rank-agent]");
      if (b) { state.rankAgent = b.dataset.rankAgent === "all" ? null : b.dataset.rankAgent; renderRankList(); }
    });
    els.rankFocus?.addEventListener("click", (e) => {
      if (e.target.closest("[data-rank-agent-clear]")) { state.rankAgent = null; renderRankList(); return; }
      const g = e.target.closest("[data-rank-agent-guide]");
      if (g) openGuide(g.dataset.rankAgentGuide);
    });
    if (els.rankAgentSearch) {
      let qt = 0;
      els.rankAgentSearch.addEventListener("input", () => {
        clearTimeout(qt);
        qt = setTimeout(() => { state.rankAgentQuery = els.rankAgentSearch.value; renderRankAgents(); }, 110);
      });
    }
    els.rankExpand?.addEventListener("click", () => { state.rankExpanded = !state.rankExpanded; renderRankList(); });
    els.rankList?.addEventListener("click", (e) => {
      const ax = e.target.closest("[data-rank-axis]");
      if (ax) {
        const li = ax.closest(".zzz-rank-item");
        const open = li && li.classList.toggle("is-open");
        ax.setAttribute("aria-expanded", String(Boolean(open)));
        return;
      }
      const g = e.target.closest("[data-rank-guide]");
      if (g) { openGuide(g.dataset.rankGuide); return; }
      const cp = e.target.closest("[data-rank-copy]");
      if (cp) {
        const t = rankTeams.find((x) => x.id === cp.dataset.rankCopy);
        if (t) copyToClipboard(buildTeamText(t)).then((ok) => ok ? toast(`「${t.name}」已复制`) : openCopyFallback(buildTeamText(t)));
        return;
      }
      const ld = e.target.closest("[data-rank-load]");
      if (ld) {
        const t = rankTeams.find((x) => x.id === ld.dataset.rankLoad);
        if (t) applyPreset({ name: t.name, ids: t.members }, { generate: true });
      }
    });

    // 强度档案
    els.tierAddTop?.addEventListener("click", () => {
      addManyAgents(DATA.characters.filter((c) => c.tier === "T0").map((c) => c.id), "T0");
    });
    els.tierList?.addEventListener("click", (e) => {
      const addAll = e.target.closest("[data-tier-add]");
      if (addAll) {
        const tier = addAll.dataset.tierAdd;
        addManyAgents(DATA.characters.filter((c) => c.tier === tier).map((c) => c.id), tier);
        return;
      }
      const ag = e.target.closest("[data-tier-agent]");
      if (ag) toggleAgent(ag.dataset.tierAgent);
    });

    // 信号搜索
    els.gachaSelect?.addEventListener("change", () => {
      if (!charById.has(els.gachaSelect.value)) return;
      gachaState.featured = els.gachaSelect.value;
      persist();
      updateGachaUI();
    });
    els.gachaPull1?.addEventListener("click", () => runGacha(1));
    els.gachaPull10?.addEventListener("click", () => runGacha(10));
    els.gachaDemo?.addEventListener("click", () => runGacha(1, true));
    els.gachaHistoryList?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-history-id]");
      if (b) openGuide(b.dataset.historyId);
    });
    els.gachaHistoryClear?.addEventListener("click", () => {
      if (!gachaState.history.length) { toast("还没有可清空的抽取记录"); return; }
      gachaState.history = [];
      persist();
      renderGachaHistory();
      toast("抽取记录已清空");
    });

    // 版本情报互动按钮
    els.page?.addEventListener("click", (e) => {
      const arch = e.target.closest("[data-intel-preset]");
      if (arch) { applyPreset(ROSTER_PRESETS[Number(arch.dataset.intelPreset)], { generate: true }); return; }
      const jump = e.target.closest("[data-intel-tab]");
      if (jump) switchTab(jump.dataset.intelTab, true);
    });

    // 攻略弹窗
    els.guideClose?.addEventListener("click", closeGuide);
    els.guideModal?.addEventListener("click", (e) => {
      if (e.target === els.guideModal) { closeGuide(); return; }
      const jump = e.target.closest("[data-guide-jump]");
      if (jump) openGuide(jump.dataset.guideJump);
    });
    els.guidePrev?.addEventListener("click", () => navigateGuide(-1));
    els.guideNext?.addEventListener("click", () => navigateGuide(1));
    els.guideSelect?.addEventListener("click", () => {
      const id = state.guideId;
      const c = charById.get(id);
      if (!c) return;
      if (state.selected.includes(id)) { removeAgent(id); toast(`${c.name} 已移出角色池`); }
      else if (addAgent(id)) toast(`${c.name} 已加入角色池`);
      updateGuideSelect();
    });

    // 抽卡影院弹窗
    els.gachaClose?.addEventListener("click", closeGacha);
    els.gachaMuteBtn?.addEventListener("click", () => {
      if (!els.gachaFilm) return;
      els.gachaFilm.muted = !els.gachaFilm.muted;
      syncGachaMuteBtn();
    });
    els.gachaSkip?.addEventListener("click", () => {
      if (gachaState.phase === "search") revealGacha();
      else if (gachaState.phase === "reveal" && (gachaState.session && gachaState.session.count > 1)) showGachaResults();
    });
    els.gachaFilm?.addEventListener("ended", () => { if (gachaState.phase === "search") revealGacha(); });
    els.gachaFilm?.addEventListener("error", fallbackGachaSearch);
    els.gachaModal?.addEventListener("click", (e) => {
      const act = e.target.closest("[data-gacha-action]");
      if (!act) return;
      const a = act.dataset.gachaAction;
      if (a === "exit") closeGacha();
      else if (a === "view-all") showGachaResults();
      else if (a === "again") runGacha(gachaState.lastCount, Boolean(gachaState.session && gachaState.session.demo));
    });

    // 手动复制弹窗
    els.copyClose?.addEventListener("click", closeCopyModal);
    els.copyDone?.addEventListener("click", closeCopyModal);
    els.copyModal?.addEventListener("click", (e) => { if (e.target === els.copyModal) closeCopyModal(); });
  }

  /* ── public host API ─────────────────────────────────── */
  function init(hostBridge) {
    if (initialized) return;
    if (hostBridge) bridge = Object.assign({}, bridge, hostBridge);
    collectEls();
    if (!els.page) return;
    initialized = true;

    const saved = bridge.getUserZzz ? bridge.getUserZzz() : null;
    if (saved) hydrate(saved, false);

    if (els.statAgents) els.statAgents.textContent = String(DATA.characters.length);
    if (els.statTeams) els.statTeams.textContent = String(DATA.teams.length);

    renderPresets();
    renderRosterFilters();
    renderRoster();
    renderTierList();
    renderChips();
    setCount(state.count, false, false);
    setMode(state.mode, false, false);
    populateGachaSelect();
    updateGachaUI();
    renderGachaHistory();
    renderHeroCarousel();
    bindEvents();
  }

  function handleKeydown(e) {
    if (els.copyModal && !els.copyModal.classList.contains("hidden")) {
      if (e.key === "Escape") { closeCopyModal(); return true; }
      return false;
    }
    if (els.gachaModal && !els.gachaModal.classList.contains("hidden")) {
      if (e.key === "Escape") { closeGacha(); return true; }
      return true;
    }
    if (els.guideModal && !els.guideModal.classList.contains("hidden")) {
      if (e.key === "Escape") { closeGuide(); return true; }
      if (e.key === "ArrowLeft") { e.preventDefault(); navigateGuide(-1); return true; }
      if (e.key === "ArrowRight") { e.preventDefault(); navigateGuide(1); return true; }
      return false;
    }
    if (els.suggestions && !els.suggestions.hidden && e.key === "Escape") {
      closeSuggestions();
      return true;
    }
    return false;
  }

  window.ShiyinZZZ = {
    init,
    onOpen() {
      if (!initialized) init();
      refreshHeroTimer();
    },
    onClose() {
      closeGuide();
      closeGacha();
      closeCopyModal();
      closeSuggestions();
      if (heroState.timer) { clearTimeout(heroState.timer); heroState.timer = null; }
    },
    syncFromUserData(saved) {
      if (dirtySinceBoot) return;
      hydrate(saved, true);
    },
    handleKeydown,
    hasModalOpen,
    switchTab,
    openGuide,
    closeGuide,
    runGacha,
    closeGacha,
    applyPresetByIndex(idx, generate = false) { applyPreset(ROSTER_PRESETS[idx], { generate }); },
    generate(opts) { requestGeneration(opts); },
    getState() {
      return {
        initialized,
        activeTab: state.activeTab,
        selected: state.selected.slice(),
        investments: JSON.parse(JSON.stringify(state.investments)),
        count: state.count,
        mode: state.mode,
        teamsCount: state.view ? state.view.teams.length : 0,
        teams: state.view ? state.view.teams.map((t) => ({ id: t.id, name: t.name, grade: t.grade, total: t.total, members: t.members.slice() })) : [],
        rankCount: rankTeams.length || DATA.teams.length,
        gacha: { featured: gachaState.featured, pity: gachaState.pity, total: gachaState.total, historyCount: gachaState.history.length },
        guideId: state.guideId,
        gachaPhase: gachaState.phase,
        modalOpen: hasModalOpen()
      };
    }
  };
})();
