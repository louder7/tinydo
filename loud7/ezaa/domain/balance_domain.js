const { splitAmountEvenly } = require('../utils/money');

function calculateBalances(expenses, members, currency) {
  const balances = {};
  const targetCurrency = currency || 'CNY';

  members.forEach((member) => {
    balances[member.id] = {
      memberId: member.id,
      name: member.name,
      status: member.status,
      amountFen: 0
    };
  });

  expenses.filter((expense) => {
    return (expense.status || 'active') === 'active'
      && (expense.currency || 'CNY') === targetCurrency;
  }).forEach((expense) => {
    const kind = expense.kind || 'expense';

    if (kind === 'income') {
      applyIncome(balances, expense);
      return;
    }

    if (kind === 'transfer') {
      applyTransfer(balances, expense);
      return;
    }

    applyExpense(balances, expense);
  });

  return Object.keys(balances).map((memberId) => balances[memberId]);
}

function calculateBalancesByCurrency(expenses, members) {
  const currencies = [...new Set(expenses.filter((expense) => {
    return (expense.status || 'active') === 'active';
  }).map((expense) => expense.currency || 'CNY'))];

  return currencies.map((currency) => {
    return {
      currency,
      balances: calculateBalances(expenses, members, currency)
    };
  });
}

function summarizeExpensesByCurrency(records, members) {
  const groups = {};
  (records || []).forEach((record) => {
    if ((record.status || 'active') !== 'active' || (record.kind || 'expense') !== 'expense') return;
    const currency = record.currency || 'CNY';
    if (!groups[currency]) {
      groups[currency] = {
        currency, count: 0, totalFen: 0,
        people: (members || []).map((member) => ({ memberId: member.id, name: member.name, paidFen: 0, shareFen: 0 }))
      };
    }
    const group = groups[currency];
    group.count++;
    group.totalFen += record.amountFen;
    const person = (id) => {
      let found = group.people.find((item) => item.memberId === id);
      if (!found) {
        found = { memberId: id, name: id, paidFen: 0, shareFen: 0 };
        group.people.push(found);
      }
      return found;
    };
    person(record.payer).paidFen += record.amountFen;
    splitAmountEvenly(record.amountFen, record.participants.length).forEach((share, index) => {
      person(record.participants[index]).shareFen += share;
    });
  });
  return Object.values(groups);
}

function applyExpense(balances, expense) {
    ensureBalance(balances, expense.payer);
    balances[expense.payer].amountFen += expense.amountFen;

    const shares = splitAmountEvenly(expense.amountFen, expense.participants.length);
    expense.participants.forEach((memberId, index) => {
      ensureBalance(balances, memberId);
      balances[memberId].amountFen -= shares[index];
    });
}

function applyIncome(balances, income) {
  ensureBalance(balances, income.receiver);
  balances[income.receiver].amountFen -= income.amountFen;

  const shares = splitAmountEvenly(income.amountFen, income.beneficiaries.length);
  income.beneficiaries.forEach((memberId, index) => {
    ensureBalance(balances, memberId);
    balances[memberId].amountFen += shares[index];
  });
}

function applyTransfer(balances, transfer) {
  ensureBalance(balances, transfer.from);
  ensureBalance(balances, transfer.to);
  balances[transfer.from].amountFen += transfer.amountFen;
  balances[transfer.to].amountFen -= transfer.amountFen;
}

function ensureBalance(balances, memberId) {
  if (!balances[memberId]) {
    balances[memberId] = {
      memberId,
      name: memberId,
      status: 'exited',
      amountFen: 0
    };
  }
}

module.exports = {
  calculateBalances,
  calculateBalancesByCurrency,
  summarizeExpensesByCurrency
};
