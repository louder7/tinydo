function settle(balances) {
  const creditors = [];
  const debtors = [];

  (balances || []).forEach((balance) => {
    // 脏数据（NaN、字符串）一律按 0 处理，否则减法会污染余额并让下面的循环永不收敛。
    const amountFen = Number.isFinite(balance.amountFen) ? balance.amountFen : 0;
    if (amountFen > 0) {
      creditors.push({ ...balance, amountFen });
    }
    if (amountFen < 0) {
      debtors.push({ ...balance, amountFen: -amountFen });
    }
  });

  creditors.sort((a, b) => b.amountFen - a.amountFen);
  debtors.sort((a, b) => b.amountFen - a.amountFen);

  const transactions = [];
  let creditorIndex = 0;
  let debtorIndex = 0;
  // 每轮至少清空一侧，正常最多走 creditors+debtors 步；留出余量兜底，杜绝卡死。
  let steps = creditors.length + debtors.length + 1;

  while (creditorIndex < creditors.length && debtorIndex < debtors.length && steps > 0) {
    steps -= 1;
    const creditor = creditors[creditorIndex];
    const debtor = debtors[debtorIndex];
    const amountFen = Math.min(creditor.amountFen, debtor.amountFen);

    if (amountFen > 0) {
      transactions.push({
        from: debtor.memberId,
        fromName: debtor.name,
        to: creditor.memberId,
        toName: creditor.name,
        amountFen
      });
    }

    creditor.amountFen -= amountFen;
    debtor.amountFen -= amountFen;

    if (creditor.amountFen === 0) {
      creditorIndex += 1;
    }
    if (debtor.amountFen === 0) {
      debtorIndex += 1;
    }
  }

  return transactions;
}

module.exports = {
  settle
};
