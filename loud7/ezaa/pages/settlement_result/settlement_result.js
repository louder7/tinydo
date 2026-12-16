const { calculateBalancesByCurrency, summarizeExpensesByCurrency } = require('../../domain/balance_domain');
const {
  SETTLEMENT_STRATEGY,
  isExactSettlementFeasible,
  generateSettlement
} = require('../../domain/settlement_domain');
const { resolveOrganizerOpenid } = require('../../domain/member_domain');
const tripRepository = require('../../data/trip_repository');
const { formatFen } = require('../../utils/money');

const STRATEGIES = [
  { id: SETTLEMENT_STRATEGY.GREEDY_MIN_COUNT, name: '快速结算' },
  { id: SETTLEMENT_STRATEGY.EXACT_MIN_COUNT, name: '最少转账' },
  { id: SETTLEMENT_STRATEGY.HUB_ORGANIZER, name: '队长代收' }
];

// 小程序运行环境不保证 Array.prototype.flatMap，统一用 reduce 摊平。
function flatten(lists) {
  return lists.reduce((all, list) => all.concat(list || []), []);
}

function timeText(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function paymentKey(payment) {
  return `${payment.from}|${payment.to}|${payment.currency}|${payment.amountFen}`;
}

Page({
  data: {
    loading: true,
    strategyIndex: 0,
    strategy: STRATEGIES[0].id,
    strategyName: STRATEGIES[0].name,
    strategyNames: STRATEGIES.map((strategy) => strategy.name),
    exactFallback: false,
    banner: { memberCount: 0, billCount: 0, totals: [] },
    settlementGroups: [],
    myDues: [],
    myReceivables: [],
    myRecords: [],
    pendingCount: 0,
    paidCount: 0,
    summaryText: '',
    tripName: '',
    rulesOpen: false
  },

  onLoad(options) { this.tripId = options.tripId; },
  onShow() { if (this.tripId) return this.loadSettlement(); },
  onPullDownRefresh() { this.loadSettlement().finally(() => wx.stopPullDownRefresh()); },

  onStrategyChange(event) {
    const strategyIndex = Number(event.detail.value);
    this.setData({
      strategyIndex,
      strategy: STRATEGIES[strategyIndex].id,
      strategyName: STRATEGIES[strategyIndex].name
    });
    this.loadSettlement();
  },

  async loadSettlement() {
    try {
      const trip = await tripRepository.getTrip(this.tripId);
      this.trip = trip;
      const openid = await getApp().loadOpenId();
      const members = trip.members || [];
      const me = members.find((member) => member.openid === openid);
      const myMemberId = me ? me.id : '';
      const organizerOpenid = resolveOrganizerOpenid(trip);
      const hubMember = members.find((member) => member.openid && member.openid === organizerOpenid)
        || members.find((member) => member.status !== 'exited')
        || members[0];
      const hubMemberId = hubMember ? hubMember.id : '';
      const nameOf = (memberId) => (members.find((member) => member.id === memberId) || {}).name || '历史成员';

      const payments = trip.payments || [];
      const paidIds = {};
      payments.forEach((payment) => { paidIds[paymentKey(payment)] = payment.id; });
      const activeMembers = members.filter((member) => member && member.status !== 'exited');
      const activeRecords = (trip.expenses || []).filter((record) => (record.status || 'active') === 'active');
      const expenseSummaries = summarizeExpensesByCurrency(trip.expenses || [], members);
      const banner = {
        memberCount: activeMembers.length,
        billCount: activeRecords.length,
        totals: expenseSummaries.map((item) => `${item.currency} ${formatFen(item.totalFen)}`)
      };

      const balanceGroups = calculateBalancesByCurrency(trip.expenses || [], members);
      const settlementGroups = balanceGroups.map((group) => {
        const expenseSummary = expenseSummaries.find((item) => item.currency === group.currency);
        const transactions = generateSettlement(group.balances, {
          strategy: this.data.strategy,
          hubMemberId
        }).map((transaction) => ({
          ...transaction,
          fromName: transaction.fromName || nameOf(transaction.from),
          toName: transaction.toName || nameOf(transaction.to),
          currency: group.currency,
          key: `${transaction.from}|${transaction.to}|${group.currency}|${transaction.amountFen}`,
          amountText: formatFen(transaction.amountFen),
          paidId: paidIds[`${transaction.from}|${transaction.to}|${group.currency}|${transaction.amountFen}`] || ''
        }));
        const people = group.balances.map((balance) => ({
          ...balance,
          avatarText: String(balance.name || '?').charAt(0),
          directionText: balance.amountFen < 0 ? '应付' : balance.amountFen > 0 ? '应收' : '已平衡',
          balanceClass: balance.amountFen < 0 ? 'owes' : balance.amountFen > 0 ? 'receives' : 'even',
          amountText: formatFen(Math.abs(balance.amountFen))
        }));
        return {
          currency: group.currency,
          people,
          transactions,
          expenseCount: expenseSummary ? expenseSummary.count : 0,
          expenseTotalText: formatFen(expenseSummary ? expenseSummary.totalFen : 0)
        };
      });
      // 「最少转账」人数过多时服务端算法会自动回退快速结算，如实告知。
      const exactFallback = this.data.strategy === SETTLEMENT_STRATEGY.EXACT_MIN_COUNT
        && balanceGroups.some((group) => !isExactSettlementFeasible(group.balances));

      const allTransactions = flatten(settlementGroups.map((group) => group.transactions));
      const toDueRow = (transaction, group) => ({
        ...transaction,
        key: `${group.currency}_${transaction.key}`,
        toAvatar: String(transaction.toName || '?').charAt(0),
        payText: `${formatFen(transaction.amountFen)} ${group.currency}`,
        statusText: '未支付',
        stateClass: 'pending-owe'
      });
      const toReceiveRow = (transaction, group) => ({
        ...transaction,
        key: `${group.currency}_${transaction.key}`,
        fromAvatar: String(transaction.fromName || '?').charAt(0),
        payText: `${formatFen(transaction.amountFen)} ${group.currency}`,
        statusText: '待收款',
        stateClass: 'pending-get'
      });
      const myDues = flatten(settlementGroups.map((group) => group.transactions
        .filter((transaction) => transaction.from === myMemberId && !transaction.paidId)
        .map((transaction) => toDueRow(transaction, group))));
      const myReceivables = flatten(settlementGroups.map((group) => group.transactions
        .filter((transaction) => transaction.to === myMemberId && !transaction.paidId)
        .map((transaction) => toReceiveRow(transaction, group))));
      const myRecords = payments
        .filter((payment) => payment.from === myMemberId || payment.to === myMemberId)
        .slice()
        .reverse()
        .map((payment) => {
          const fromMember = members.find((member) => member.id === payment.from);
          const canUnmark = (fromMember && fromMember.openid === openid) || organizerOpenid === openid;
          return {
            ...payment,
            fromName: nameOf(payment.from),
            toName: nameOf(payment.to),
            avatarText: String(payment.from === myMemberId ? nameOf(payment.to) : nameOf(payment.from)).charAt(0),
            payText: `${formatFen(payment.amountFen)} ${payment.currency}`,
            timeText: timeText(payment.createdAt),
            direction: payment.from === myMemberId ? '应付' : '应收',
            statusText: '已付清',
            canUnmark
          };
        });

      this.setData({
        tripName: trip.name,
        banner,
        settlementGroups,
        exactFallback,
        myDues,
        myReceivables,
        myRecords,
        pendingCount: myDues.length + myReceivables.length,
        paidCount: myRecords.length,
        summaryText: allTransactions
          .map((transaction) => `${transaction.fromName} 转给 ${transaction.toName} ${transaction.amountText} ${transaction.currency}`).join('\n'),
        loading: false
      });
    } catch (error) {
      this.setData({ loading: false, settlementGroups: [], myDues: [], myReceivables: [], myRecords: [], pendingCount: 0, paidCount: 0 });
      wx.showModal({ title: '无法生成结算方案', content: error.message || '当前策略无法完整结清账务', showCancel: false });
    }
  },

  async toggleDue(event) {
    const due = this.data.myDues.find((item) => item.key === event.currentTarget.dataset.key);
    if (!due || !this.trip) return;
    const confirmed = await new Promise((resolve) => {
      wx.showModal({
        title: '确认已付清？',
        content: `确认已转给 ${due.toName} ${due.payText}？确认后会记入支付记录。`,
        confirmText: '已付清',
        cancelText: '再想想',
        success: (response) => resolve(response.confirm),
        fail: () => resolve(false)
      });
    });
    if (!confirmed) return;
    try {
      const result = await tripRepository.markPayment(this.trip._id, this.trip.version,
        { from: due.from, to: due.to, currency: due.currency, amountFen: due.amountFen });
      if (!result.ok) throw new Error(result.message || '标记失败');
      await this.loadSettlement();
    } catch (error) {
      wx.showToast({ title: error.message || '标记失败', icon: 'none' });
    }
  },

  async toggleReceive(event) {
    const item = this.data.myReceivables.find((record) => record.key === event.currentTarget.dataset.key);
    if (!item || !this.trip) return;
    const confirmed = await new Promise((resolve) => {
      wx.showModal({
        title: '确认已收到？',
        content: `确认已收到 ${item.fromName} 的 ${item.payText}？确认后会记入支付记录。`,
        confirmText: '已收到',
        cancelText: '再想想',
        success: (response) => resolve(response.confirm),
        fail: () => resolve(false)
      });
    });
    if (!confirmed) return;
    try {
      const result = await tripRepository.markPayment(this.trip._id, this.trip.version,
        { from: item.from, to: item.to, currency: item.currency, amountFen: item.amountFen });
      if (!result.ok) throw new Error(result.message || '标记失败');
      await this.loadSettlement();
    } catch (error) {
      wx.showToast({ title: error.message || '标记失败', icon: 'none' });
    }
  },

  // 已付清记录：本人或组织者可取消标记，其余情况只是不可点。
  onDoneTap(event) {
    const record = this.data.myRecords.find((item) => item.id === event.currentTarget.dataset.id);
    if (!record) return;
    if (!record.canUnmark) {
      return wx.showToast({ title: '只有付款人本人或组织者可以取消标记', icon: 'none' });
    }
    this.unmarkRecord(event);
  },

  async unmarkRecord(event) {
    const record = this.data.myRecords.find((item) => item.id === event.currentTarget.dataset.id);
    if (!record || !record.canUnmark || !this.trip) return;
    const confirmed = await new Promise((resolve) => {
      wx.showModal({
        title: '取消付清标记？',
        content: `将撤销“${record.fromName} → ${record.toName} ${record.payText}”的已付记录。`,
        confirmText: '取消标记',
        cancelText: '保留',
        success: (response) => resolve(response.confirm),
        fail: () => resolve(false)
      });
    });
    if (!confirmed) return;
    try {
      const result = await tripRepository.unmarkPayment(this.trip._id, this.trip.version, record.id);
      if (!result.ok) throw new Error(result.message || '操作失败');
      await this.loadSettlement();
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败', icon: 'none' });
    }
  },

  copyAll() {
    if (this.data.summaryText) {
      wx.setClipboardData({ data: this.data.summaryText });
    }
  },

  // 规则说明是低频阅读内容，收进底部抽屉，正文只留一行入口
  openRules() {
    this.setData({ rulesOpen: true });
  },

  closeRules() {
    this.setData({ rulesOpen: false });
  },

  noop() {}
});
