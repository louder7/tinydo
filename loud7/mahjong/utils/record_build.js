// 记局页「按人头计数」→ 引擎逐笔输入的换算与校验（纯函数，可单测）。
// 捆绑与校验规则（docs/mahjong/ 两份规则文档）：
//  - 抢杠胡只能抢「补杠」（暗杠四张自摸不可抢；点杠已完成不可抢）→ 类型锁定为 bugang。
//  - 杠上炮：放炮者需选定被取消的杠类型（暗/补/点杠补牌后出炮均可能）。
//  - 被取消的杠从用户点的计数中「消耗」一笔转为 canceled（留痕、不计分）；没点则报阻断错误。
//  - 点杠每笔独立选出牌者（支持一人多笔点杠不同出牌者、多人点同一人的杠）。
//  - 鸡分「在桌面」才计分；「手里未打出」只留痕（chickensHand），双方都不收付。
//  - 鸡只输出档位 kind（c2/c4/c8/c16），**不输出分值**：单张分由本桌规则档案决定，
//    由引擎/云函数读档案算（客户端传的分值不可信，见 docs/mahjong/规则档案.md §4）。

'use strict';

var rp = require('./rule_profile.js');

var GANG_KEYS = ['ankong', 'bugang', 'zhigang', 'hanbao'];
var CHICKEN_KEYS = ['c2', 'c4', 'c8', 'c16'];
var GANG_LABEL = { ankong: '暗杠', bugang: '补杠', zhigang: '点杠', hanbao: '憨包杠' };

// 返回 { burned, cancel: { pid: type } }；抢杠胡的取消类型固定为补杠。
function deriveGangBinding(state) {
  var burned = [];
  var cancel = {};
  var type = state.outcomeType;
  if ((type === 'qianggang' || type === 'gangshangpao') && state.victimId) {
    burned = [state.victimId];
    cancel[state.victimId] = type === 'qianggang' ? 'bugang' : (state.cannonType || 'bugang');
  }
  return { burned: burned, cancel: cancel };
}

function clampN(v, max) {
  var n = v | 0;
  return Math.max(0, Math.min(max, n));
}

function buildRoundInput(state) {
  var players = state.players;
  var errors = [];
  var warnings = [];
  var rule = rp.normalizeRule(state.rule);
  var binding = deriveGangBinding(state);
  var gangs = [];

  players.forEach(function (pid) {
    var counts = (state.gangCounts || {})[pid] || {};
    var cancelType = binding.cancel[pid] || null;
    var cancelPending = !!cancelType;

    if (cancelType && clampN(counts[cancelType], 4) < 1) {
      var who = nameOf(state, pid);
      errors.push(
        state.outcomeType === 'qianggang'
          ? '抢杠胡：' + who + ' 还没有点被抢的那笔补杠，请在「杠」段给 ' + who + ' 点 1 笔补杠。'
          : '杠上炮：' + who + ' 还没有点 ' + GANG_LABEL[cancelType] + '，请先点上那一笔杠。'
      );
    }

    GANG_KEYS.forEach(function (k) {
      var n = clampN(counts[k], 4);
      var validN = n;
      if (cancelPending && cancelType === k && n > 0) {
        validN = n - 1;
        cancelPending = false;
        var cz = { type: k, ownerId: pid, canceled: true };
        if (k === 'zhigang') cz.victimId = victimAt(state, pid, 0);
        gangs.push(cz);
      }
      for (var i = 0; i < validN; i++) {
        var g = { type: k, ownerId: pid, canceled: false };
        if (k === 'zhigang') {
          var v = victimAt(state, pid, cancelType === 'zhigang' && !cancelPending && n > validN ? i + 1 : i);
          if (!v) {
            errors.push(nameOf(state, pid) + ' 的第' + (i + 1) + '笔点杠还没选出牌者（谁点的杠谁付' + rp.gangPoints(rule, 'zhigang') + '）。');
          } else if (v === pid) {
            errors.push(nameOf(state, pid) + ' 的点杠出牌者不能是本人。');
          } else {
            g.victimId = v;
          }
        }
        gangs.push(g);
      }
    });

    // 漏记被取消杠时补一笔取消留痕（已报错阻断，这里只为数据完整）
    if (cancelPending && cancelType) {
      var cg = { type: cancelType, ownerId: pid, canceled: true };
      if (cancelType === 'zhigang') cg.victimId = victimAt(state, pid, 0);
      gangs.push(cg);
    }
  });

  var input = {
    players: players.slice(),
    // 本桌规则档案随事实一起走：本地预览与云端重算必须用同一份，否则两边分数会不一致
    rule: rule,
    outcome: { type: state.outcomeType },
    hand: { specials: (state.specials || []).slice(), gangshangKaihua: !!state.gangshangKaihua },
    baoting: state.baoting || {},
    ting: state.ting || {},
    gangs: gangs,
    chickens: [],
    chickensHand: {},
    burned: binding.burned,
    manualTransfers: (state.manualTransfers || []).map(function (m) {
      return { from: m.from, to: m.to, amount: m.amount | 0, note: m.note || '人工调整' };
    })
  };

  if (state.outcomeType !== 'draw') {
    input.outcome.winnerId = state.winnerId;
    if (state.outcomeType === 'dianpao' || state.outcomeType === 'gangshangpao' || state.outcomeType === 'qianggang') {
      input.outcome.discarderId = state.victimId;
    }
    var winnerBao = (state.baoting || {})[state.winnerId];
    if (winnerBao) input.hand.winnerBaoting = winnerBao;
  }

  if (state.chickenMode === 'manual') {
    input.manualChicken = state.manualChicken || {};
  } else {
    players.forEach(function (pid) {
      var cc = (state.chickenCounts || {})[pid] || {};
      CHICKEN_KEYS.forEach(function (k) {
        var n = clampN(cc[k], rp.MAX_CHICKEN_SLOTS);
        for (var i = 0; i < n; i++) input.chickens.push({ ownerId: pid, kind: k, counted: true });
      });
      var hand = clampN(cc.hand, rp.MAX_CHICKEN_SLOTS);
      if (hand) input.chickensHand[pid] = hand; // 手里未打出：留痕不计分
    });
  }

  return { input: input, errors: errors, warnings: warnings, burned: binding.burned, cancel: binding.cancel };
}

function victimAt(state, pid, i) {
  var list = (state.gangVictims || {})[pid] || [];
  return list[i] || null;
}
function nameOf(state, pid) {
  var p = (state.playerInfo || []).find(function (x) { return x.id === pid; });
  return p ? p.name : pid;
}

module.exports = {
  buildRoundInput: buildRoundInput,
  deriveGangBinding: deriveGangBinding,
  GANG_KEYS: GANG_KEYS,
  CHICKEN_KEYS: CHICKEN_KEYS,
  GANG_LABEL: GANG_LABEL
};
