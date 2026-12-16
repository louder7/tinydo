// 贵州捉鸡麻将 · 本桌计分引擎（纯函数，无平台依赖）
// 输入一局的全部事实，输出逐笔转账明细 + 四人净分 + 校验。
// 算法来源：docs/mahjong/贵州捉鸡麻将计分规则.md
// 分值来源：docs/mahjong/规则档案.md —— 本引擎不含任何分值常量，全部读 input.rule
// 计算顺序来源：docs/mahjong/麻将计分小程序开发交接.md §3
//
// 设计要点：
//  - 全部结算都表达为 transfers: { from, to, amount, category, note }
//    每笔 from 减、to 加同一整数，天然零和，可逐笔追溯。
//  - 分值一律来自 input.rule（牌桌冻结的规则档案）。缺 rule 时按默认档案（贵州原值）算，
//    以便老牌桌与既有测试逐分不变。
//  - 未确认分支不静默猜值：由上层 UI 要求人工调整笔（category='manual'）或标记 warning。
//  - 引擎不判断牌型是否成立（这是记分器不是对战器），只按录入事实算分。

'use strict';

var ruleProfile = require('./rule_profile.js');

function ruleOf(input) {
  return ruleProfile.normalizeRule(input && input.rule);
}

// 单玩家对某局是否听牌；胡牌者视作听牌（交接 §2「听牌」行）
function isTing(input, playerId) {
  if (input.outcome && input.outcome.winnerId === playerId) return true;
  var t = input.ting || {};
  return !!t[playerId];
}

function isBurned(input, playerId) {
  var b = input.burned || [];
  return b.indexOf(playerId) >= 0;
}

// —— 胡牌牌型分（一份）（规则 §二 + 交接 §3 步骤2）——
// hand = { specials: [..], winnerBaoting: 'opening'|'afterDiscard'|null, gangshangKaihua: bool }
// 分值全部读档案：pinghu / specials[i].points / baoting / gangshangKaihua
function handScore(hand, rule) {
  hand = hand || {};
  var r = ruleProfile.normalizeRule(rule);
  var specials = hand.specials || [];
  var hasSpecial = specials.length > 0;
  var bao = ruleProfile.baotingPoints(r, hand.winnerBaoting);
  var s = 0;
  if (hasSpecial) {
    for (var i = 0; i < specials.length; i++) {
      s += ruleProfile.specialPoints(r, specials[i]) || 0;
    }
    s += bao; // 大牌型可额外叠加报听分
  } else {
    // 仅平胡（可带杠上开花）：平胡报听用报听分替代平胡分，不额外叠加
    s = bao > 0 ? bao : r.pinghu;
  }
  if (hand.gangshangKaihua) s += r.gangshangKaihua; // 杠上开花额外加分，可叠加任意牌型
  return s;
}

// payer 因自摸向 winner 支付牌型分时，若 payer 已报听则触发杀报（规则 §二·杀报）
function selfDrawPayerAmount(payerBaoKind, S, winnerHand, rule) {
  if (!payerBaoKind) return S;
  var bao = ruleProfile.baotingPoints(rule, payerBaoKind);
  var winnerOnlyPinghu = !winnerHand || !(winnerHand.specials && winnerHand.specials.length > 0);
  var winnerSelfBaoting = winnerHand && !!winnerHand.winnerBaoting;
  if (winnerOnlyPinghu && !winnerSelfBaoting) {
    // 平胡不额外叠加：报听人只付报听分替代平胡分
    return bao;
  }
  // 大牌型：牌型分 + 报听分
  return S + bao;
}

// 把一局算成一串逐笔转账。返回 { transfers, warnings }
function buildTransfers(input) {
  var rule = ruleOf(input);
  var players = input.players.map(function (p) {
    return typeof p === 'string' ? p : p.id;
  });
  var others = function (id) {
    return players.filter(function (p) {
      return p !== id;
    });
  };
  var transfers = [];
  var warnings = [];
  function T(from, to, amount, category, note) {
    amount = Math.round(amount);
    if (amount === 0) return;
    if (amount < 0) {
      // 不允许负转账；出现即为录入/规则冲突
      warnings.push('负转账被拦截：' + from + '→' + to + ' ' + amount + '（' + (note || category) + '）');
      return;
    }
    transfers.push({ from: from, to: to, amount: amount, category: category, note: note || category });
  }

  var outcome = input.outcome || {};
  var type = outcome.type;

  // ============ 1. 胡牌牌型分（流局无此项）============
  if (type !== 'draw') {
    var winner = outcome.winnerId;
    var S = handScore(input.hand, rule);
    var discarderBaoMap = input.baoting || {}; // {playerId: 'opening'|'afterDiscard'}
    if (type === 'zimo') {
      others(winner).forEach(function (p) {
        var amt = selfDrawPayerAmount(discarderBaoMap[p], S, input.hand, rule);
        var cat = 'hu';
        var note = '牌型分（自摸）';
        if (discarderBaoMap[p]) {
          cat = 'shabao';
          note = '杀报·被自摸（含报听分）';
        }
        T(p, winner, amt, cat, note);
      });
    } else if (type === 'dianpao' || type === 'gangshangpao') {
      // 只有放炮者向胡牌者支付一份牌型分（交接：普通点炮一人付一份）
      var disc = outcome.discarderId;
      var amt2 = S;
      var cat2 = 'hu';
      var note2 = type === 'gangshangpao' ? '牌型分（杠上炮·一份）' : '牌型分（点炮）';
      if (discarderBaoMap[disc]) {
        // 点炮杀报：放炮的报听人额外/替代支付报听分（规则 §二·点炮杀报）
        var bao2 = ruleProfile.baotingPoints(rule, discarderBaoMap[disc]);
        var winnerOnlyPinghu = !input.hand || !(input.hand.specials && input.hand.specials.length > 0);
        var winnerSelfBao = input.hand && !!input.hand.winnerBaoting;
        amt2 = winnerOnlyPinghu && !winnerSelfBao ? bao2 : S + bao2;
        cat2 = 'shabao';
        note2 = '杀报·点炮（放炮报听人独付）';
      }
      T(disc, winner, amt2, cat2, note2);
    } else if (type === 'qianggang') {
      // 被抢杠者一人向其余三家各支付一份牌型分（规则 §三·抢杠；交接：独付三份）
      var victim = outcome.discarderId; // 被抢者（补杠者）
      others(victim).forEach(function (p) {
        var n = p === winner ? '牌型分（抢杠·被抢者付胡家）' : '牌型分（抢杠·被抢者付旁家）';
        T(victim, p, S, 'hu', n);
      });
      if (discarderBaoMap[victim]) {
        warnings.push('被抢杠者同时是报听人，杀报规则未明确覆盖，请人工核对是否需调整。');
      }
    }
  }

  // ============ 2. 杠分（规则 §四；听牌状态不影响杠分）============
  var gangs = input.gangs || [];
  gangs.forEach(function (g) {
    if (g.canceled) return; // 本次被烧/被抢的杠取消
    var owner = g.ownerId;
    if (g.type === 'ankong' || g.type === 'bugang') {
      var each = ruleProfile.gangPoints(rule, g.type);
      others(owner).forEach(function (p) {
        T(p, owner, each, 'gang', (g.type === 'ankong' ? '暗杠' : '补杠') + '·每家' + each);
      });
    } else if (g.type === 'zhigang') {
      // 点杠：仅出牌者给杠家
      var zhi = ruleProfile.gangPoints(rule, 'zhigang');
      T(g.victimId, owner, zhi, 'gang', '点杠·出牌者' + zhi);
    } else if (g.type === 'hanbao') {
      // 憨包杠 不产生转账（通常 0 分，只作平胡接炮资格）
    } else {
      warnings.push('未知杠类型：' + g.type);
    }
  });

  // ============ 3. 鸡分结算（规则 §五 §六 §七；交接 §3 步骤4-6）============
  // 每张鸡记录：{ ownerId, kind, counted }
  //   ownerId：最终归属者（碰/杠转移后即接手者；未打出/未被他家取走则仍是打出者）
  //   kind：c2 普通 / c4 冲锋跟冲 / c8 金鸡 / c16 冲锋金鸡（固定四档）
  //   单张分由 rule.chickens[kind] 决定；客户端传的 points 不可信，kind 在时一律以档案为准
  //   kindFromLegacy：已发布的旧客户端只传 points 没有 kind，此时用 legacyPoints 兜底
  //     （见 rule_profile.applyRule 的兼容说明；不兜底会让旧客户端的鸡分静默变 0）
  //   counted：是否已打出或碰杠在桌面（手中未打出不计）
  var chickens = input.chickens || [];
  var posByPlayer = {};
  var negByPlayer = {};
  players.forEach(function (p) {
    posByPlayer[p] = 0;
    negByPlayer[p] = 0;
  });
  chickens.forEach(function (c) {
    if (!c.counted) return; // 手中未打出的鸡不计
    var points = c.kind
      ? ruleProfile.chickenPoints(rule, c.kind)
      : (c.kindFromLegacy ? (c.legacyPoints || 0) : (c.points || 0));
    var owner = c.ownerId;
    var tingOwner = isTing(input, owner);
    if (tingOwner && !isBurned(input, owner)) {
      posByPlayer[owner] = (posByPlayer[owner] || 0) + points; // 听牌者收正鸡
    } else if (!tingOwner) {
      // 未听牌者：自己已打出且仍归自己的鸡 = 负鸡（烧鸡负鸡不清零，仍保留）
      negByPlayer[owner] = (negByPlayer[owner] || 0) + points;
    }
    // 烧鸡的听牌者：正鸡清零，不收取（上面已排除）
  });

  var collectors = players.filter(function (p) {
    return isTing(input, p) && !isBurned(input, p);
  }); // 有权收鸡分者
  var anyCollector = collectors.length > 0;

  // 3a. 正鸡：每个听牌且未烧的持有者，就其正鸡分向另外三家各收
  players.forEach(function (o) {
    var pos = posByPlayer[o] || 0;
    if (pos <= 0) return;
    others(o).forEach(function (q) {
      T(q, o, pos, 'chicken', '正鸡分');
    });
  });
  // 3b. 负鸡：每个未听牌者，就其负鸡分向每位收鸡者各付
  players.forEach(function (n) {
    var neg = negByPlayer[n] || 0;
    if (neg <= 0) return;
    if (!anyCollector) return; // 全员未听（无收鸡者）：不结鸡
    collectors.forEach(function (c2) {
      if (c2 === n) return;
      T(n, c2, neg, 'chicken', '负鸡分');
    });
  });

  // 责任鸡等未覆盖的按对象差异化份额：交给人工调整笔（见 manualTransfers）。
  // 若录入 manualChicken（人工核对的每人正/负鸡分），用它覆盖自动鸡分。
  if (input.manualChicken) {
    // 撤销上面自动生成的鸡分笔，改用人工分（保留可追溯：改为 manual 类别）
    transfers = transfers.filter(function (t) {
      return t.category !== 'chicken';
    });
    var mc = input.manualChicken; // { playerId: {positive, negative} }
    players.forEach(function (o) {
      var entry = mc[o] || {};
      var pos = entry.positive || 0;
      var neg = entry.negative || 0;
      if (pos > 0) {
        others(o).forEach(function (q) {
          T(q, o, pos, 'chicken', '正鸡分（人工核对）');
        });
      }
      if (neg > 0) {
        collectors.forEach(function (c2) {
          if (c2 === o) return;
          T(o, c2, neg, 'chicken', '负鸡分（人工核对）');
        });
      }
    });
  }

  // ============ 4. 人工调整笔（未确认分支的显式入口，交接 §1/§2）============
  (input.manualTransfers || []).forEach(function (m) {
    T(m.from, m.to, m.amount, 'manual', m.note || '人工调整');
  });

  return { transfers: transfers, warnings: warnings };
}

// 合并同方向（from,to,category 相同）的转账为可读明细；保留类别可追溯
function mergeTransfers(transfers) {
  var map = {};
  transfers.forEach(function (t) {
    var key = t.from + '|' + t.to + '|' + t.category + '|' + t.note;
    if (map[key]) map[key].amount += t.amount;
    else map[key] = { from: t.from, to: t.to, amount: t.amount, category: t.category, note: t.note, count: 1 };
  });
  var out = Object.keys(map).map(function (k) {
    return map[k];
  });
  out.sort(function (a, b) {
    return (
      a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || b.amount - b.amount
    );
  });
  return out;
}

function computeNet(players, transfers) {
  var net = {};
  players.forEach(function (p) {
    net[p] = 0;
  });
  transfers.forEach(function (t) {
    net[t.from] -= t.amount;
    net[t.to] += t.amount;
  });
  return net;
}

function validate(input) {
  var errors = [];
  var players = (input.players || []).map(function (p) {
    return typeof p === 'string' ? p : p.id;
  });
  if (players.length !== 4) errors.push('必须四位玩家');
  var seen = {};
  players.forEach(function (p) {
    if (seen[p]) errors.push('玩家ID重复：' + p);
    seen[p] = true;
  });
  var outcome = input.outcome || {};
  if (outcome.type !== 'draw') {
    if (!outcome.winnerId || !seen[outcome.winnerId]) errors.push('缺少有效胡牌者');
    if (
      (outcome.type === 'dianpao' || outcome.type === 'gangshangpao' || outcome.type === 'qianggang') &&
      (!outcome.discarderId || !seen[outcome.discarderId])
    ) {
      errors.push('点炮/杠上炮/抢杠需有效放炮或被抢者');
    }
  }
  // 牌型必须在档案中存在：牌型被改名/删除后历史局仍靠 id 解析，
  // 新局里出现未知 id 说明录入或档案有问题，静默按 0 计会算错分。
  var rule = ruleOf(input);
  var hand = input.hand || {};
  (hand.specials || []).forEach(function (id) {
    if (ruleProfile.specialPoints(rule, id) === null) {
      errors.push('本桌规则里没有这个牌型：' + id);
    }
  });
  return errors;
}

// 主入口
function scoreRound(input) {
  var errors = validate(input);
  if (errors.length) {
    return { ok: false, errors: errors, transfers: [], net: null, warnings: [] };
  }
  var players = input.players.map(function (p) {
    return typeof p === 'string' ? p : p.id;
  });
  var built = buildTransfers(input);
  var net = computeNet(players, built.transfers);
  var sum = players.reduce(function (acc, p) {
    return acc + net[p];
  }, 0);
  var zeroSumOk = sum === 0;
  if (!zeroSumOk) {
    built.warnings.push('四家净分合计不为0（=' + sum + '），请检查录入。');
  }
  return {
    ok: true,
    errors: [],
    transfers: built.transfers,
    mergedTransfers: mergeTransfers(built.transfers),
    net: net,
    zeroSumOk: zeroSumOk,
    warnings: built.warnings
  };
}

module.exports = {
  scoreRound: scoreRound,
  handScore: handScore,
  SPECIAL_POINTS: ruleProfile.BUILTIN_SPECIALS.reduce(function (o, s) {
    o[s.id] = s.points;
    return o;
  }, {}), // 兼容旧引用；新代码用 ruleProfile.specialPoints(rule, id)
  validate: validate
};
