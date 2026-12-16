// 麻将计分 · 规则档案（纯数据 + 归一校验）
//
// 规则来源：docs/mahjong/规则档案.md（分值参数）
// 算法来源：docs/mahjong/贵州捉鸡麻将计分规则.md（本文件不含算法，只含数值）
//
// 设计要点：
//  - 计分引擎不接受任何散落的分值常量，只认 resolveRule() 出来的一份档案。
//  - 档案在建桌时冻结进 mj_games.ruleProfile，之后不可改；没有该字段的老桌回落 DEFAULT_RULE。
//  - normalizeRule 负责「脏数据也能安全算分」：补默认、取整夹范围、去重、截断。
//  - 牌型 id 是存档键：内置 6 个 id 永不变（历史局依赖），用户新增的自定义牌型由调用方生成稳定 id。

'use strict';

// —— 分值范围（防止脏数据把分数算爆，也防止前端传 1e308）——
var MAX_SCORE = 1000;
var MAX_SPECIALS = 20; // 牌型数量上限，防文档膨胀
var MAX_NAME_LEN = 20; // 档案名
var MAX_SPECIAL_NAME_LEN = 12; // 单个牌型名
var ID_RE = /^[A-Za-z0-9_-]{1,32}$/; // 牌型 id 合法字符

// —— 鸡的四档是固定结构（普通/冲锋跟冲/金鸡/冲锋金鸡），只有分值可改 ——
// 记一局页的牌位色/鸟形与 record_build 的 c2/c4/c8/c16 都按这四档走，不要变成可增删项。
var CHICKEN_KEYS = ['c2', 'c4', 'c8', 'c16'];
var CHICKEN_LABEL = { c2: '普通', c4: '冲锋/跟冲', c8: '金鸡', c16: '冲锋金鸡' };
// 牌桌最多 8 张固定鸡（幺鸡 4 + 八筒 4），是牌面事实而非规则参数
var MAX_CHICKEN_SLOTS = 8;

var GANG_KEYS = ['ankong', 'bugang', 'zhigang', 'hanbao'];
var GANG_LABEL = { ankong: '暗杠', bugang: '补杠', zhigang: '点杠', hanbao: '憨包杠' };

// 内置牌型 id：历史存档键，永不修改、永不删除
var BUILTIN_SPECIALS = [
  { id: 'daiduidui', name: '大对子', points: 20 },
  { id: 'xiaoqidui', name: '小七对', points: 30 },
  { id: 'jingougou', name: '金钩钩', points: 30 },
  { id: 'longqidui', name: '龙七对', points: 50 },
  { id: 'dilong', name: '地龙', points: 50 },
  { id: 'qingyise', name: '清一色', points: 50 }
];

// 默认档案 = docs/mahjong/贵州捉鸡麻将计分规则.md §二的原值。
// 任何老牌桌（mj_games 无 ruleProfile 字段）都按这份算，历史分数一分不变。
function defaultRule() {
  return {
    name: '贵州捉鸡',
    pinghu: 10,
    gangshangKaihua: 10,
    specials: BUILTIN_SPECIALS.map(function (s) {
      return { id: s.id, name: s.name, points: s.points };
    }),
    baoting: { opening: 50, afterDiscard: 30 },
    gangs: { ankong: 10, bugang: 10, zhigang: 10, hanbao: 0 },
    chickens: { c2: 2, c4: 4, c8: 8, c16: 16 }
  };
}

// —— 单个分值归一：取整 + 夹到 [0, MAX_SCORE]，非法（NaN/null/负）落回 fallback ——
function score(v, fallback) {
  var n = typeof v === 'number' ? v : parseInt(v, 10);
  if (typeof n !== 'number' || isNaN(n) || !isFinite(n)) return fallback;
  n = Math.round(n);
  if (n < 0) return 0;
  if (n > MAX_SCORE) return MAX_SCORE;
  return n;
}

function text(v, max, fallback) {
  var s = typeof v === 'string' ? v.trim() : '';
  if (!s) return fallback;
  return s.length > max ? s.slice(0, max) : s;
}

// 牌型 id 兜底：没有合法 id 时生成一个。调用方若需要跨次稳定，应自己传入稳定 id。
var seq = 0;
function genId() {
  seq += 1;
  return 'c' + Date.now().toString(36) + seq.toString(36);
}

// 牌型列表归一：id 去重（后者覆盖前者）、空名丢弃、分值夹范围、名字截断、数量封顶。
// 保留输入顺序（用户排的顺序就是记一局页 chip 的顺序）。
function normalizeSpecials(list, def) {
  var base = def || defaultRule().specials;
  if (!Array.isArray(list)) return base;
  var out = [];
  var seen = {};
  for (var i = 0; i < list.length && out.length < MAX_SPECIALS; i++) {
    var it = list[i];
    if (!it || typeof it !== 'object') continue;
    var id = typeof it.id === 'string' ? it.id.trim() : '';
    if (!ID_RE.test(id)) id = genId();
    var name = text(it.name, MAX_SPECIAL_NAME_LEN, '');
    if (!name) continue; // 空名牌型没有意义，直接丢
    if (Object.prototype.hasOwnProperty.call(seen, id)) {
      // 同 id 后者覆盖前者（改名/改分），保持原位置
      out[seen[id]] = { id: id, name: name, points: score(it.points, 0) };
    } else {
      seen[id] = out.length;
      out.push({ id: id, name: name, points: score(it.points, 0) });
    }
  }
  return out;
}

function pickMap(src, keys, base, fallbackVal) {
  var out = {};
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    out[k] = score(src ? src[k] : undefined, base[k] === undefined ? fallbackVal : base[k]);
  }
  return out;
}

// 把任意来源（数据库字段、客户端提交、模板）归一成一份可安全算分的档案。
// 纯函数、幂等：normalizeRule(normalizeRule(x)) === normalizeRule(x)
function normalizeRule(raw) {
  var d = defaultRule();
  var r = raw && typeof raw === 'object' ? raw : {};
  return {
    name: text(r.name, MAX_NAME_LEN, d.name),
    pinghu: score(r.pinghu, d.pinghu),
    gangshangKaihua: score(r.gangshangKaihua, d.gangshangKaihua),
    specials: normalizeSpecials(r.specials, d.specials),
    baoting: {
      opening: score(r.baoting && r.baoting.opening, d.baoting.opening),
      afterDiscard: score(r.baoting && r.baoting.afterDiscard, d.baoting.afterDiscard)
    },
    gangs: pickMap(r.gangs, GANG_KEYS, d.gangs, 0),
    chickens: pickMap(r.chickens, CHICKEN_KEYS, d.chickens, 0)
  };
}

// 牌桌文档 → 档案。老桌（无 ruleProfile）返回默认档案。
function resolveRule(stored) {
  return normalizeRule(stored);
}

// 档案里某牌型的分值；不存在返回 null（由调用方决定报错还是忽略）
function specialPoints(rule, id) {
  var list = (rule && rule.specials) || [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) return list[i].points;
  }
  return null;
}

// 牌型 id → 显示名（牌桌页渲染历史局用；未知 id 原样返回，不吞掉）
function specialName(rule, id) {
  var list = (rule && rule.specials) || [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) return list[i].name;
  }
  return id;
}

// 记一局页的牌型选项模型：{key, label, points}
function specialOptions(rule) {
  return ((rule && rule.specials) || []).map(function (s) {
    return { key: s.id, label: s.name, points: s.points, text: s.name + ' +' + s.points };
  });
}

function chickenPoints(rule, key) {
  return (rule && rule.chickens && rule.chickens[key]) || 0;
}

function gangPoints(rule, key) {
  return (rule && rule.gangs && rule.gangs[key]) || 0;
}

function baotingPoints(rule, kind) {
  if (!rule || !rule.baoting) return 0;
  return kind === 'opening' ? rule.baoting.opening : (kind === 'afterDiscard' ? rule.baoting.afterDiscard : 0);
}

// 报听档的显示文案（记一局页收起态标签用）
function baotingLabel(rule, kind) {
  if (kind === 'opening') return '开局报' + baotingPoints(rule, 'opening');
  if (kind === 'afterDiscard') return '首张后' + baotingPoints(rule, 'afterDiscard');
  return '';
}

// —— 客户端伪造防线 ——
// 客户端提交的 chickens[].points 不可信：按档案重算，只保留「事实」（谁持有、哪一档、是否已计入）。
// 引擎算分时另带 rule 字段；落库的 input 不含 rule（牌桌文档里已冻结一份，无需每局再存快照）。
function applyRule(input, rule) {
  var r = normalizeRule(rule);
  var out = {};
  for (var k in input) {
    if (Object.prototype.hasOwnProperty.call(input, k)) out[k] = input[k];
  }
  // 兼容已发布的旧客户端：改造前的 payload 只有 points、没有 kind。
  // 这类记录不能剥掉 points 就完事——那会让旧客户端记的每一局鸡分静默变成 0，
  // 而零和校验仍然通过（牌友以为记了 60 分，实际 0 分），是最难发现的一类错误。
  // 因此：有 kind 时以档案为准（points 一律丢弃，客户端伪造无效）；
  //       没有 kind 时保留原 points 供引擎兜底，并标记 kindFromLegacy。
  out.chickens = (input.chickens || []).map(function (c) {
    if (c.kind) {
      return { ownerId: c.ownerId, kind: c.kind, counted: !!c.counted };
    }
    return {
      ownerId: c.ownerId,
      kind: null,
      kindFromLegacy: true,
      legacyPoints: Math.max(0, Math.round(Number(c.points) || 0)),
      counted: !!c.counted
    };
  });
  return out;
}

module.exports = {
  MAX_SCORE: MAX_SCORE,
  MAX_SPECIALS: MAX_SPECIALS,
  MAX_NAME_LEN: MAX_NAME_LEN,
  MAX_SPECIAL_NAME_LEN: MAX_SPECIAL_NAME_LEN,
  MAX_CHICKEN_SLOTS: MAX_CHICKEN_SLOTS,
  CHICKEN_KEYS: CHICKEN_KEYS,
  CHICKEN_LABEL: CHICKEN_LABEL,
  GANG_KEYS: GANG_KEYS,
  GANG_LABEL: GANG_LABEL,
  BUILTIN_SPECIALS: BUILTIN_SPECIALS,
  defaultRule: defaultRule,
  normalizeRule: normalizeRule,
  resolveRule: resolveRule,
  applyRule: applyRule,
  specialPoints: specialPoints,
  specialName: specialName,
  specialOptions: specialOptions,
  chickenPoints: chickenPoints,
  gangPoints: gangPoints,
  baotingPoints: baotingPoints,
  baotingLabel: baotingLabel,
  genId: genId
};
