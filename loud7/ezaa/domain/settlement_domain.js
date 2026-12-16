const greedySettlementEngine = require('../engines/greedy_settlement_engine');
const exactMinTransferEngine = require('../engines/exact_min_transfer_engine');
const hubSettlementEngine = require('../engines/hub_settlement_engine');

const SETTLEMENT_STRATEGY = {
  GREEDY_MIN_COUNT: 'greedy_min_count',
  EXACT_MIN_COUNT: 'exact_min_count',
  HUB_ORGANIZER: 'hub_organizer'
};

// 「最少转账」只在人数可控时给理论最优解，页面据此提示用户。
const MAX_EXACT_MEMBERS = exactMinTransferEngine.MAX_EXACT_MEMBERS;

function isExactSettlementFeasible(balances) {
  const involved = (balances || []).filter((balance) => balance.amountFen !== 0).length;
  return involved <= MAX_EXACT_MEMBERS;
}

function generateSettlement(balances, options) {
  const strategy = options && options.strategy
    ? options.strategy
    : SETTLEMENT_STRATEGY.GREEDY_MIN_COUNT;

  if (strategy === SETTLEMENT_STRATEGY.EXACT_MIN_COUNT) {
    return exactMinTransferEngine.settle(balances);
  }

  if (strategy === SETTLEMENT_STRATEGY.HUB_ORGANIZER) {
    const hubMemberId = options && options.hubMemberId;
    // 缺少队长（组织者）时回退到快速结算，保证总能给出方案。
    if (hubMemberId) {
      return hubSettlementEngine.settle(balances, hubMemberId);
    }
  }

  return greedySettlementEngine.settle(balances);
}

module.exports = {
  SETTLEMENT_STRATEGY,
  MAX_EXACT_MEMBERS,
  isExactSettlementFeasible,
  generateSettlement
};
