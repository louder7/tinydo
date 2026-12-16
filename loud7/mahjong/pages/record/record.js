const api = require('../../utils/api.js');
const scorer = require('../../utils/scorer.js');
const build = require('../../utils/record_build.js');
const rp = require('../../utils/rule_profile.js');

var OUTCOME_TYPES = [
  { key: 'draw', label: '流局' },
  { key: 'zimo', label: '自摸' },
  { key: 'dianpao', label: '点炮胡' },
  { key: 'gangshangpao', label: '杠上炮' },
  { key: 'qianggang', label: '抢杠胡' }
];
// 牌型选项由本桌规则档案生成（可增删改名改分），不再写死
var GANG_COLS = [
  { key: 'ankong', label: '暗杠' },
  { key: 'bugang', label: '补杠' },
  { key: 'zhigang', label: '点杠' },
  { key: 'hanbao', label: '憨包杠' }
];
var CHICKEN_COLS = [
  { key: 'c2', label: '普通' },
  { key: 'c4', label: '冲锋' },
  { key: 'c8', label: '金鸡' },
  { key: 'c16', label: '冲金' },
  { key: 'hand', label: '手里', noScore: true }
];
// 抽屉里录入特殊鸡；牌位上的鸟形种类见下方 KIND。
var BAOTING_OPTS = [];
var CANNON_TYPES = [
  { key: 'ankong', label: '暗杠' }, { key: 'bugang', label: '补杠' }, { key: 'zhigang', label: '点杠' }
];
var GANG_LABEL = build.GANG_LABEL;
var CHICKEN_SLOT_MAX = rp.MAX_CHICKEN_SLOTS; // 幺鸡 + 八筒，单局固定鸡上限 8 张（牌面事实，非规则参数）

// 牌位种类：0 空 · 1 普通（桌面）· 2 手里未打出 · 3 冲锋 · 4 金鸡 · 5 冲锋金鸡
var KIND_EMPTY = 0, KIND_TABLE = 1, KIND_HAND = 2, KIND_CHONG = 3, KIND_JIN = 4, KIND_CHONGJIN = 5;
var KIND_ORDER = {};
KIND_ORDER[KIND_TABLE] = 0; KIND_ORDER[KIND_CHONG] = 1; KIND_ORDER[KIND_JIN] = 2;
KIND_ORDER[KIND_CHONGJIN] = 3; KIND_ORDER[KIND_HAND] = 4; KIND_ORDER[KIND_EMPTY] = 5;
var KIND_OF_KEY = { c4: KIND_CHONG, c8: KIND_JIN, c16: KIND_CHONGJIN };
var KEY_OF_KIND = { 3: 'c4', 4: 'c8', 5: 'c16' };

var CAT_SHORT = { hu: '胡', gang: '杠', chicken: '鸡', shabao: '杀报', manual: '人工' };

// —— 全部文案由本桌规则档案生成（docs/mahjong/规则档案.md）——
// 牌型可增删改名，所以 specials 每次都从 rule 现算；报听档与鸡档提示同理。
function buildRuleViews(rule) {
  var r = rp.normalizeRule(rule);
  return {
    rule: r,
    specials: rp.specialOptions(r),
    baotingOpts: [
      { key: '', label: '未报' },
      { key: 'opening', label: '开局报' + r.baoting.opening },
      { key: 'afterDiscard', label: '首张后' + r.baoting.afterDiscard }
    ],
    baotingLabel: { opening: rp.baotingLabel(r, 'opening'), afterDiscard: rp.baotingLabel(r, 'afterDiscard') },
    specialCols: [
      { key: 'c4', label: '冲锋/跟冲', hint: rp.CHICKEN_LABEL.c4 + ' ' + r.chickens.c4 + ' 分' },
      { key: 'c8', label: '金鸡', hint: rp.CHICKEN_LABEL.c8 + ' ' + r.chickens.c8 + ' 分' },
      { key: 'c16', label: '冲锋金鸡', hint: rp.CHICKEN_LABEL.c16 + ' ' + r.chickens.c16 + ' 分' }
    ],
    chickenColsView: CHICKEN_COLS.map(function (c) {
      if (c.noScore) return c;
      return { key: c.key, label: c.label, hint: rp.CHICKEN_LABEL[c.key] + ' ' + r.chickens[c.key] + ' 分' };
    })
  };
}

function zeroRow(cols) {
  var o = {};
  cols.forEach((c) => { o[c.key] = 0; });
  return o;
}
function emptySlots() {
  var a = [];
  for (var i = 0; i < CHICKEN_SLOT_MAX; i++) a.push(KIND_EMPTY);
  return a;
}
// 牌位按位置固定，点哪亮哪；只补齐长度，不重排（重排会让「点第 6 格亮第 1 格」）
function normalizeSlots(slots) {
  var out = slots.slice(0, CHICKEN_SLOT_MAX);
  while (out.length < CHICKEN_SLOT_MAX) out.push(KIND_EMPTY);
  return out;
}
function countKind(slots, kind) {
  return slots.filter(function (s) { return s === kind; }).length;
}
// 胡牌者一定听牌：这是推导出来的事实，不靠用户手动点亮（也关不掉）。
function isWinner(d, pid) {
  return d.outcomeType !== 'draw' && !!d.players[d.winnerIndex] && d.players[d.winnerIndex].id === pid;
}
function effTing(d, pid) {
  return isWinner(d, pid) || !!d.tingSel[pid];
}

Page({
  data: {
    gameId: '',
    players: [],
    playerNames: [],
    outcomeTypes: OUTCOME_TYPES,
    outcomeType: 'zimo',
    winnerIndex: 0,
    discarderIndex: 1,
    rule: rp.defaultRule(),
    ruleName: rp.defaultRule().name,
    specials: [],
    specialSel: {},
    gangshangKaihua: false,
    baotingOpts: [],
    baotingSel: {},
    baotingRows: [],
    baotingTags: [],
    tingSel: {},
    gangCols: GANG_COLS,
    gangCounts: {},      // pid -> {ankong,bugang,zhigang,hanbao}（本局发生的笔数，含将被取消的）
    gangVictims: {},     // pid -> [出牌者pid,...] 与点杠笔数一一对应
    gangVictimIdx: {},   // pid -> [picker下标,...]
    gangRows: [],        // 展示模型：{ id,name,parts,hasAny,victims,mustText,cancelLabel }
    chickenColsView: CHICKEN_COLS,
    specialCols: [],
    cannonTypes: CANNON_TYPES,
    cannonType: 'bugang',
    gangBinding: null,
    chickenMode: 'count',
    chickenCounts: {},   // pid -> {c2,c4,c8,c16,hand}（由牌位推导，供计分引擎使用）
    chickenSlots: {},    // pid -> [kind × 8] 牌位：普通/手里点选，特殊鸡由抽屉生成对应颜色的鸟
    chickenRows: [],     // 展示模型：{ id,name,slots,ting,over,handBlocked }
    slotMax: CHICKEN_SLOT_MAX,
    manualChicken: {},
    manualTransfers: [],
    manualRows: [],      // 展示模型：{i,fromName,toName}
    manualUnlocked: false, // 第 6 段只在点过结算预览后出现
    sheet: { open: false, mode: '', pid: '', name: '' },
    preview: null,
    warnings: [],
    netList: [],
    submitting: false
  },

  onLoad(options) {
    this.setData({ gameId: options.gameId });
  },

  onShow() {
    var that = this;
    // 记一局是多步录入页：本页一旦已初始化（有未保存的录入内容），onShow 就不得重新拉取，
    // 否则切后台回前台、从别的页面返回、原生面板关闭都会把整屏录入静默清空。
    if (that._ready) return;
    var g = getApp().globalData.currentGame;
    if (g && g.gameId === that.data.gameId) {
      that.setupPlayers(g.players, g.ruleProfile);
      return;
    }
    api.getGame(this.data.gameId).then((game) => that.setupPlayers(game.players, game.ruleProfile))
      .catch(() => wx.showToast({ title: '加载牌桌失败', icon: 'none' }));
  },

  setupPlayers(players, ruleProfile) {
    this._ready = true;
    players = players.slice().sort((a, b) => a.seat - b.seat);
    // 本桌规则档案：建桌时冻结，老桌无此字段则回落默认档案（分数与今天一致）
    var views = buildRuleViews(ruleProfile);
    var baotingSel = {}, tingSel = {}, gangCounts = {}, chickenCounts = {}, chickenSlots = {},
      manualChicken = {}, gangVictims = {}, gangVictimIdx = {};
    players.forEach((p) => {
      baotingSel[p.id] = ''; tingSel[p.id] = false;
      gangCounts[p.id] = zeroRow(GANG_COLS);
      chickenCounts[p.id] = zeroRow(CHICKEN_COLS);
      chickenSlots[p.id] = emptySlots();
      gangVictims[p.id] = []; gangVictimIdx[p.id] = [];
      manualChicken[p.id] = { positive: 0, negative: 0 };
    });
    this.setData({
      players, playerNames: players.map((p) => p.name),
      baotingSel, tingSel, gangCounts, chickenCounts, chickenSlots, manualChicken,
      gangVictims, gangVictimIdx,
      manualTransfers: [], specialSel: {}, preview: null, netList: [], warnings: [],
      manualUnlocked: false,
      sheet: { open: false, mode: '', pid: '', name: '' },
      outcomeType: 'zimo', cannonType: 'bugang',
      rule: views.rule, ruleName: views.rule.name,
      specials: views.specials, baotingOpts: views.baotingOpts,
      specialCols: views.specialCols, chickenColsView: views.chickenColsView
    });
    this.refreshDerived();
  },

  // —— 派生展示模型（杠摘要与必选提醒、报听摘要、鸡牌位、捆绑提示、人工调整行）——
  refreshDerived() {
    var d = this.data;
    var binding = build.deriveGangBinding({
      outcomeType: d.outcomeType,
      victimId: (d.outcomeType === 'qianggang' || d.outcomeType === 'gangshangpao') && d.players[d.discarderIndex] ? d.players[d.discarderIndex].id : null,
      cannonType: d.cannonType
    });
    var gangRows = d.players.map((p) => {
      var counts = d.gangCounts[p.id];
      var cancelType = binding.cancel[p.id] || null;
      var parts = [];
      var victims = [];
      GANG_COLS.forEach(function (c) {
        var n = counts[c.key] || 0;
        if (n > 0) parts.push({ key: c.key, text: c.label + '×' + n });
      });
      var nZhi = counts.zhigang || 0;
      var start = cancelType === 'zhigang' && nZhi > 0 ? 1 : 0; // 被取消的那笔占用第1个出牌者位
      for (var i = start; i < nZhi; i++) {
        victims.push({ i: i, name: d.playerNames[d.gangVictimIdx[p.id][i]] || '未选' });
      }
      var mustType = cancelType && (counts[cancelType] || 0) < 1 ? cancelType : null;
      return {
        id: p.id, name: p.name, parts, victims,
        ting: effTing(d, p.id), tingLocked: isWinner(d, p.id),
        hasAny: parts.length > 0,
        mustText: mustType
          ? (d.outcomeType === 'qianggang' ? '被抢杠：必补 1 笔补杠' : '杠上炮：必补 1 笔' + GANG_LABEL[mustType])
          : '',
        cancelLabel: (cancelType && !mustType) ? (GANG_LABEL[cancelType] + ' 1笔已自动取消·不计分') : ''
      };
    });
    var baotingRows = d.players.map((p) => {
      var key = d.baotingSel[p.id] || '';
      var opt = d.baotingOpts.filter(function (o) { return o.key === key; })[0];
      // 标签文案来自本桌档案（不同桌分值不同），不能写死
      return { id: p.id, name: p.name, key, text: key ? (opt ? opt.label : rp.baotingLabel(d.rule, key)) : '' };
    });
    var baotingTags = baotingRows.filter(function (r) { return r.text; });
    var chickenRows = d.players.map((p) => {
      var cc = d.chickenCounts[p.id];
      var slots = normalizeSlots(d.chickenSlots[p.id] || emptySlots());
      d.chickenSlots[p.id] = slots;
      cc.c2 = countKind(slots, KIND_TABLE);
      cc.c4 = countKind(slots, KIND_CHONG);
      cc.c8 = countKind(slots, KIND_JIN);
      cc.c16 = countKind(slots, KIND_CHONGJIN);
      cc.hand = countKind(slots, KIND_HAND);
      var total = cc.c2 + cc.c4 + cc.c8 + cc.c16 + cc.hand;
      var ting = effTing(d, p.id);
      return {
        id: p.id, name: p.name, slots, ting,
        hasAny: total > 0,
        over: total > CHICKEN_SLOT_MAX,
        handBlocked: ting && cc.hand > 0
      };
    });
    var gangBinding = null;
    if (binding.burned.length) {
      var victim = d.players.find((p) => p.id === binding.burned[0]);
      gangBinding = {
        burnedName: victim ? victim.name : '',
        cancelNote: d.outcomeType === 'qianggang'
          ? '被抢的只能是补杠（暗杠/点杠不可抢），该笔自动取消、不计分'
          : '杠上炮的那笔' + GANG_LABEL[binding.cancel[binding.burned[0]]] + '自动取消、不计分',
        burnNote: '正鸡清零不收取，负鸡照付；以前完成的杠保留'
      };
    }
    var manualRows = d.manualTransfers.map((m, i) => ({
      i, fromName: d.playerNames[m.fromIndex], toName: d.playerNames[m.toIndex]
    }));
    this.setData({ gangRows, baotingRows, baotingTags, chickenRows, gangBinding, manualRows, chickenCounts: d.chickenCounts });
  },

  // —— 结果 ——
  pickOutcome(e) {
    var t = e.currentTarget.dataset.key;
    this.setData({ outcomeType: t, preview: null });
    this.refreshDerived();
  },
  onWinner(e) {
    this.setData({ winnerIndex: +e.detail.value, preview: null });
    this.refreshDerived();
  },
  onDiscard(e) {
    this.setData({ discarderIndex: +e.detail.value, preview: null });
    this.refreshDerived();
  },
  onCannonType(e) {
    this.setData({ cannonType: e.currentTarget.dataset.key, preview: null });
    this.refreshDerived();
  },

  // —— 牌型 / 听牌 ——
  toggleSpecial(e) {
    var k = e.currentTarget.dataset.key; var s = this.data.specialSel;
    s[k] = !s[k]; this.setData({ specialSel: s, preview: null });
  },
  toggleKaihua() { this.setData({ gangshangKaihua: !this.data.gangshangKaihua, preview: null }); },
  toggleTing(e) {
    var pid = e.currentTarget.dataset.pid;
    var d = this.data;
    if (isWinner(d, pid)) {
      wx.showToast({ title: '胡牌者一定听牌', icon: 'none' });
      return;
    }
    var t = d.tingSel; t[pid] = !t[pid];
    this.setData({ tingSel: t, preview: null });
    this.refreshDerived();
  },

  // —— 抽屉：加杠 / 报听 / 加特殊鸡 ——
  openSheet(mode, pid) {
    var p = this.data.players.find(function (x) { return x.id === pid; });
    var title = mode === 'gang' ? '加杠' : (mode === 'baoting' ? '报听' : '加特殊鸡');
    this.setData({ sheet: { open: true, mode: mode, pid: pid, name: p ? p.name : '', title: title }, preview: null });
  },
  openGangSheet(e) { this.openSheet('gang', e.currentTarget.dataset.pid); },
  // 报听低频：入口不带人 → 抽屉里先选人；点已有标签则带着人进来改
  openBaotingSheet(e) {
    var pid = (e && e.currentTarget && e.currentTarget.dataset.pid) || '';
    var p = this.data.players.find(function (x) { return x.id === pid; });
    this.setData({ sheet: { open: true, mode: 'baoting', pid: pid, name: p ? p.name : '', title: '报听' }, preview: null });
  },
  sheetPickPlayer(e) {
    var pid = e.currentTarget.dataset.pid;
    var p = this.data.players.find(function (x) { return x.id === pid; });
    this.setData({ 'sheet.pid': pid, 'sheet.name': p ? p.name : '' });
  },
  openChickenSheet(e) { this.openSheet('chicken', e.currentTarget.dataset.pid); },
  closeSheet() {
    this.setData({ sheet: { open: false, mode: '', pid: '', name: '', title: '' } });
  },
  // 抽屉打开时挡住背后页面滚动（catchtouchmove 需要一个真实存在的处理函数）
  noop() {},

  // —— 杠：按人头在抽屉里录入笔数 ——
  onGangStep(e) {
    var pid = e.currentTarget.dataset.pid, key = e.currentTarget.dataset.key, delta = +e.currentTarget.dataset.d;
    var d = this.data;
    var gc = d.gangCounts;
    var next = Math.max(0, Math.min(4, (gc[pid][key] || 0) + delta));
    gc[pid][key] = next;
    if (key === 'zhigang') {
      var gv = d.gangVictims[pid] || []; var gi = d.gangVictimIdx[pid] || [];
      while (gv.length < next) {
        var def = (d.players.findIndex((p) => p.id !== pid)); // 默认第一个非本人
        gv.push(d.players[def] ? d.players[def].id : null); gi.push(def);
      }
      while (gv.length > next) { gv.pop(); gi.pop(); }
      d.gangVictims[pid] = gv; d.gangVictimIdx[pid] = gi;
      this.setData({ gangCounts: gc, gangVictims: d.gangVictims, gangVictimIdx: d.gangVictimIdx, preview: null });
    } else {
      this.setData({ gangCounts: gc, preview: null });
    }
    this.refreshDerived();
  },
  onGangVictim(e) {
    var pid = e.currentTarget.dataset.pid, i = +e.currentTarget.dataset.i, idx = +e.detail.value;
    var d = this.data;
    var target = d.players[idx];
    if (!target || target.id === pid) { wx.showToast({ title: '出牌者不能是杠家本人', icon: 'none' }); return; }
    var gv = d.gangVictims[pid]; var gi = d.gangVictimIdx[pid];
    gv[i] = target.id; gi[i] = idx;
    this.setData({ gangVictims: d.gangVictims, gangVictimIdx: d.gangVictimIdx, preview: null });
    this.refreshDerived();
  },

  // —— 报听：低频，默认只显示结果，改动进抽屉选 ——
  pickBaoting(e) {
    var pid = e.currentTarget.dataset.pid, k = e.currentTarget.dataset.key;
    var b = this.data.baotingSel; b[pid] = (b[pid] === k ? '' : k);
    this.setData({ baotingSel: b, preview: null });
    this.refreshDerived();
  },

  // —— 鸡：牌位三态（虚线=没有 / 彩色=桌面计分 / 黑白=手里未打出），特殊鸡由抽屉生成对应颜色的鸟 ——
  setChickenMode(e) { this.setData({ chickenMode: e.currentTarget.dataset.mode, preview: null }); },
  tapChickenSlot(e) {
    var d = this.data;
    var pid = e.currentTarget.dataset.pid, i = +e.currentTarget.dataset.index;
    var slots = (d.chickenSlots[pid] || emptySlots()).slice();
    var filled = slots.filter(function (s) { return s > 0; }).length;
    var cur = slots[i] || 0;
    if (cur === KIND_CHONG || cur === KIND_JIN || cur === KIND_CHONGJIN) {
      wx.showToast({ title: '特殊鸡请在「加特殊鸡」里调整', icon: 'none' });
      return;
    }
    var allowHand = !effTing(d, pid);
    if (cur === KIND_EMPTY) {
      if (filled >= CHICKEN_SLOT_MAX) { wx.showToast({ title: '单局固定鸡最多 8 张', icon: 'none' }); return; }
      slots[i] = KIND_TABLE; // 点第几格就亮第几格
    } else if (cur === KIND_TABLE) {
      slots[i] = allowHand ? KIND_HAND : KIND_EMPTY; // 听牌者没有“手里未打出”这一步
    } else {
      slots[i] = KIND_EMPTY;
    }
    d.chickenSlots[pid] = normalizeSlots(slots);
    this.setData({ chickenSlots: d.chickenSlots, preview: null });
    this.refreshDerived();
  },
  onChickenStep(e) {
    var pid = e.currentTarget.dataset.pid, key = e.currentTarget.dataset.key, delta = +e.currentTarget.dataset.d;
    var d = this.data;
    var kind = KIND_OF_KEY[key];
    if (!kind) { this.tapChickenSlot({ currentTarget: { dataset: { pid: pid, index: 0 } } }); return; }
    var slots = (d.chickenSlots[pid] || emptySlots()).slice();
    var filled = slots.filter(function (s) { return s > 0; }).length;
    if (delta > 0) {
      if (filled >= CHICKEN_SLOT_MAX) { wx.showToast({ title: '单局固定鸡最多 8 张', icon: 'none' }); return; }
      var at = slots.indexOf(KIND_EMPTY);
      slots[at < 0 ? filled : at] = kind;
    } else {
      var drop = slots.lastIndexOf(kind);
      if (drop < 0) return;
      slots[drop] = KIND_EMPTY;
    }
    d.chickenSlots[pid] = normalizeSlots(slots);
    this.setData({ chickenSlots: d.chickenSlots, preview: null });
    this.refreshDerived();
  },
  onMcInput(e) {
    var pid = e.currentTarget.dataset.pid, side = e.currentTarget.dataset.side;
    var mc = this.data.manualChicken; mc[pid] = mc[pid] || { positive: 0, negative: 0 };
    mc[pid][side] = parseInt(e.detail.value, 10) || 0;
    this.setData({ manualChicken: mc, preview: null });
  },

  // —— 本局人工调整（只在点过结算预览后出现）——
  addManual() {
    var m = this.data.manualTransfers.concat([{ fromIndex: 0, toIndex: 1, amount: '', note: '' }]);
    this.setData({ manualTransfers: m, preview: null, manualUnlocked: true });
    this.refreshDerived();
  },
  delManual(e) {
    var m = this.data.manualTransfers.slice(); m.splice(e.currentTarget.dataset.index, 1);
    this.setData({ manualTransfers: m, preview: null });
    this.refreshDerived();
  },
  manualFrom(e) { var m = this.data.manualTransfers.slice(); m[e.currentTarget.dataset.index].fromIndex = +e.detail.value; this.setData({ manualTransfers: m, preview: null }); this.refreshDerived(); },
  manualTo(e) { var m = this.data.manualTransfers.slice(); m[e.currentTarget.dataset.index].toIndex = +e.detail.value; this.setData({ manualTransfers: m, preview: null }); this.refreshDerived(); },
  manualAmount(e) { var m = this.data.manualTransfers.slice(); m[e.currentTarget.dataset.index].amount = e.detail.value; this.setData({ manualTransfers: m, preview: null }); },
  manualNote(e) { var m = this.data.manualTransfers.slice(); m[e.currentTarget.dataset.index].note = e.detail.value; this.setData({ manualTransfers: m, preview: null }); },

  buildInput() {
    var d = this.data;
    var players = d.players.map((p) => p.id);
    var victimId = (d.outcomeType === 'dianpao' || d.outcomeType === 'gangshangpao' || d.outcomeType === 'qianggang')
      ? players[d.discarderIndex] : null;
    var state = {
      players,
      playerInfo: d.players,
      // 本桌规则档案：本地预览与云端重算用同一份，否则两边分数会不一致
      rule: d.rule,
      outcomeType: d.outcomeType,
      winnerId: d.outcomeType !== 'draw' ? players[d.winnerIndex] : null,
      victimId,
      specials: Object.keys(d.specialSel).filter((k) => d.specialSel[k]),
      gangshangKaihua: d.gangshangKaihua,
      baoting: Object.keys(d.baotingSel).filter((pid) => d.baotingSel[pid]).reduce((o, pid) => { o[pid] = d.baotingSel[pid]; return o; }, {}),
      ting: players.reduce((o, pid) => { o[pid] = effTing(d, pid); return o; }, {}),
      gangCounts: d.gangCounts,
      gangVictims: d.gangVictims,
      cannonType: d.cannonType,
      chickenMode: d.chickenMode,
      chickenCounts: d.chickenCounts,
      manualChicken: d.manualChicken,
      manualTransfers: d.manualTransfers.map((m) => ({ from: players[m.fromIndex], to: players[m.toIndex], amount: parseInt(m.amount, 10) || 0, note: m.note || '人工调整' }))
    };
    this._buildResult = build.buildRoundInput(state);
    return this._buildResult.input;
  },

  nameMap() {
    var m = {}; this.data.players.forEach((p) => { m[p.id] = p.name; }); return m;
  },

  decorate(result) {
    var nm = this.nameMap();
    var transfers = (result.mergedTransfers || []).map((t) => ({
      from: nm[t.from], to: nm[t.to], amount: t.amount,
      cat: CAT_SHORT[t.category] || t.category, category: t.category, note: t.note, count: t.count
    }));
    var netList = this.data.players.map((p) => {
      var v = result.net[p.id] || 0;
      return { id: p.id, name: p.name, v, text: api.fmtSigned(v), cls: v > 0 ? 'net-pos' : v < 0 ? 'net-neg' : 'net-zero' };
    });
    var totalNet = netList.reduce((acc, n) => acc + n.v, 0);
    return { transfers, netList, totalNet, zeroSum: totalNet === 0 };
  },

  // 牌位/鸡数与固定鸡上限、听牌态的一致性提醒（不阻断，只显式告知）
  selfChecks() {
    var out = [];
    this.data.chickenRows.forEach(function (r) {
      if (r.over) out.push(r.name + '：本局鸡数超过 8 张固定鸡，请核对是否多点。');
      if (r.handBlocked) out.push(r.name + '：已听牌，手里未打出的鸡不该出现，请点掉黑白牌位。');
    });
    return out;
  },

  onPreview() {
    var input = this.buildInput();
    var errs = this._buildResult.errors || [];
    if (errs.length) {
      wx.showModal({ title: '先把关联补齐', content: errs.join('\n'), showCancel: false });
      return;
    }
    var result = scorer.scoreRound(input); // 本地即时预览；入账时服务端重算为准
    if (!result.ok) {
      wx.showModal({ title: '还不能结算', content: (result.errors || []).join('；'), showCancel: false });
      return;
    }
    if (!result.zeroSumOk) {
      wx.showModal({ title: '分数不平', content: '四家净分合计不为0，请检查录入。', showCancel: false });
      return;
    }
    var dec = this.decorate(result);
    var warnings = (this._buildResult.warnings || []).concat(result.warnings || []).concat(this.selfChecks());
    // 预览成功后才解锁第 7 段「人工调整」；此后不因重新预览而收回
    this.setData({ preview: dec, netList: dec.netList, warnings, manualUnlocked: true }, function () {
      wx.pageScrollTo({ selector: '#preview', duration: 300, fail: function () {} });
    });
  },

  onSubmit() {
    if (this.data.gameId === 'demo') {
      wx.showModal({ title: '这是演示桌', content: '预览用的是真实计分引擎，算分准确；正式记分请在小程序首页开一桌真实牌局。', showCancel: false });
      return;
    }
    if (!this.data.preview) { wx.showToast({ title: '请先预览核对', icon: 'none' }); return; }
    if (this.data.submitting) return;
    var that = this;
    this.setData({ submitting: true });
    wx.showLoading({ title: '入账中' });
    api.call('mahjong-submit-round', { gameId: this.data.gameId, input: this.buildInput(), dryRun: false })
      .then((res) => {
        wx.hideLoading(); that.setData({ submitting: false });
        if (!res.ok) { wx.showModal({ title: '入账失败', content: (res.error || '') + ' ' + ((res.details || []).join('；')), showCancel: false }); return; }
        wx.showToast({ title: '已入账', icon: 'success' });
        setTimeout(() => wx.navigateBack(), 700);
      })
      .catch((err) => { wx.hideLoading(); that.setData({ submitting: false }); wx.showModal({ title: '入账失败', content: err.message, showCancel: false }); });
  }
});
