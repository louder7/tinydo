const greedySettlementEngine = require('./greedy_settlement_engine');

// 精确算法要枚举成员子集（2^n）并做子集划分动态规划（约 3^n），
// 人数一多就会长时间卡住页面甚至被微信杀掉；超过上限直接回退快速结算。
const MAX_EXACT_MEMBERS = 14;

function settle(balances) {
  const nonZeroBalances = (balances || []).filter((balance) => {
    return Number.isFinite(balance.amountFen) && balance.amountFen !== 0;
  });
  if (nonZeroBalances.length === 0) {
    return [];
  }
  if (nonZeroBalances.length > MAX_EXACT_MEMBERS) {
    return greedySettlementEngine.settle(nonZeroBalances);
  }

  const groups = findMaxZeroSumGroups(nonZeroBalances);
  return groups.reduce((all, group) => all.concat(greedySettlementEngine.settle(group)), []);
}

function findMaxZeroSumGroups(balances) {
  const totalMasks = 1 << balances.length;
  const sums = Array(totalMasks).fill(0);
  const zeroSumMasks = new Set();

  for (let mask = 1; mask < totalMasks; mask += 1) {
    const bit = mask & -mask;
    const index = Math.log2(bit);
    sums[mask] = sums[mask ^ bit] + balances[index].amountFen;

    if (sums[mask] === 0) {
      zeroSumMasks.add(mask);
    }
  }

  const dp = Array(totalMasks).fill(-Infinity);
  const previous = Array(totalMasks).fill(null);
  dp[0] = 0;

  for (let mask = 1; mask < totalMasks; mask += 1) {
    let subset = mask;
    while (subset > 0) {
      if (zeroSumMasks.has(subset) && dp[mask ^ subset] + 1 > dp[mask]) {
        dp[mask] = dp[mask ^ subset] + 1;
        previous[mask] = subset;
      }
      subset = (subset - 1) & mask;
    }
  }

  const groups = [];
  let mask = totalMasks - 1;
  while (mask > 0) {
    const subset = previous[mask] || mask;
    groups.push(maskToBalances(subset, balances));
    mask ^= subset;
  }

  return groups;
}

function maskToBalances(mask, balances) {
  const group = [];
  for (let index = 0; index < balances.length; index += 1) {
    if (mask & (1 << index)) {
      group.push(balances[index]);
    }
  }
  return group;
}

module.exports = {
  settle,
  MAX_EXACT_MEMBERS
};
