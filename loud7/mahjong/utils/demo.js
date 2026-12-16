// 演示牌桌：不依赖云开发，用同一计分引擎算出的样例数据（含规则文档 §八 逐笔样例）。
// 用途：产品所有者/验收人快速查看真实页面效果；不写入任何数据。
var scorer = require('./scorer.js');
var rp = require('./rule_profile.js');

var PLAYERS = [
  { id: 'p1', name: '张三', seat: 0 },
  { id: 'p2', name: '李四', seat: 1 },
  { id: 'p3', name: '王五', seat: 2 },
  { id: 'p4', name: '赵六', seat: 3 }
];

var ROUND_INPUTS = [
  {
    // 规则文档 §八：张三自摸平胡清一色+暗杠+4鸡8分；李四负鸡2；赵六听牌
    label: '样例·规则文档第八章',
    input: {
      players: ['p1', 'p2', 'p3', 'p4'],
      outcome: { type: 'zimo', winnerId: 'p1' },
      hand: { specials: ['qingyise'] },
      gangs: [{ type: 'ankong', ownerId: 'p1' }],
      baoting: {},
      ting: { p1: true, p2: false, p3: false, p4: true },
      chickens: [
        { ownerId: 'p1', kind: 'c2', counted: true },
        { ownerId: 'p1', kind: 'c2', counted: true },
        { ownerId: 'p1', kind: 'c2', counted: true },
        { ownerId: 'p1', kind: 'c2', counted: true },
        { ownerId: 'p2', kind: 'c2', counted: true }
      ],
      burned: []
    }
  },
  {
    // 点炮杀报：李四开局报听点炮王五清一色 → 李四付100
    label: '样例·点炮杀报',
    input: {
      players: ['p1', 'p2', 'p3', 'p4'],
      outcome: { type: 'dianpao', winnerId: 'p3', discarderId: 'p2' },
      hand: { specials: ['qingyise'] },
      gangs: [],
      baoting: { p2: 'opening' },
      ting: {},
      chickens: [],
      burned: []
    }
  },
  {
    label: '样例·将被作废的一局（流局）',
    revoked: true,
    input: {
      players: ['p1', 'p2', 'p3', 'p4'],
      outcome: { type: 'draw' },
      gangs: [{ type: 'zhigang', ownerId: 'p4', victimId: 'p1' }],
      baoting: {},
      ting: {},
      chickens: [],
      burned: []
    }
  }
];

function buildDemoGame() {
  var rounds = ROUND_INPUTS.map(function (r, i) {
    var res = scorer.scoreRound(r.input);
    return {
      id: 'demo-r' + i,
      seq: i + 1,
      createdAt: Date.now() - (ROUND_INPUTS.length - i) * 3600000,
      input: r.input,
      result: {
        transfers: res.transfers,
        mergedTransfers: res.mergedTransfers,
        net: res.net,
        warnings: res.warnings
      },
      revoked: !!r.revoked
    };
  });
  // 人工调整笔（赵六→张三 10）
  var adjNet = { p1: 10, p2: 0, p3: 0, p4: -10 };
  rounds.push({
    id: 'demo-a1', seq: 4, system: 'manual-adjust', createdAt: Date.now(),
    input: { players: PLAYERS },
    result: {
      transfers: [{ from: 'p4', to: 'p1', amount: 10, category: 'manual', note: '上桌漏记补平（人工调整）' }],
      mergedTransfers: [{ from: 'p4', to: 'p1', amount: 10, category: 'manual', note: '上桌漏记补平（人工调整）' }],
      net: adjNet, warnings: ['本条为人工调整，非自动结算']
    },
    revoked: false
  });

  var totalNet = {};
  PLAYERS.forEach(function (p) { totalNet[p.id] = 0; });
  rounds.forEach(function (r) {
    if (r.revoked) return;
    Object.keys(r.result.net).forEach(function (pid) { totalNet[pid] += r.result.net[pid]; });
  });

  return {
    _id: 'demo',
    code: 'DEMO',
    name: '示例牌桌（离线演示）',
    ruleProfile: rp.defaultRule(),
    players: PLAYERS,
    rounds: rounds,
    totalNet: totalNet,
    createdAt: Date.now(),
    demo: true
  };
}

module.exports = { buildDemoGame: buildDemoGame, DEMO_PLAYERS: PLAYERS };
