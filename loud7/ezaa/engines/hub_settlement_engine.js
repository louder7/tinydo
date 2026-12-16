// 队长代收：所有成员只与指定的“队长”（组织者）发生转账。
// 每个非队长成员按自己的净额全额与队长结清；队长的净额由这些转账自动抵平
// （全团零和，队长的收支差恰好等于其本人 balance）。
function settle(balances, hubMemberId) {
  const hub = (balances || []).find((balance) => balance.memberId === hubMemberId);
  if (!hub) {
    return [];
  }

  const transactions = [];
  for (const balance of balances) {
    // 脏数据按 0 处理，避免生成 NaN 金额。
    const amountFen = Number.isFinite(balance.amountFen) ? balance.amountFen : 0;
    if (balance.memberId === hubMemberId || amountFen === 0) {
      continue;
    }
    if (amountFen < 0) {
      transactions.push({
        from: balance.memberId,
        fromName: balance.name,
        to: hub.memberId,
        toName: hub.name,
        amountFen: -amountFen
      });
    } else {
      transactions.push({
        from: hub.memberId,
        fromName: hub.name,
        to: balance.memberId,
        toName: balance.name,
        amountFen
      });
    }
  }

  return transactions;
}

module.exports = {
  settle
};
