const { getCategoriesByKind } = require('../../config/categories');
const categoryEmoji = require('../../config/category_emoji');
const { CURRENCIES } = require('../../config/currencies');
const { RECORD_KIND } = require('../../domain/expense_domain');
const { getActiveMembers } = require('../../domain/member_domain');
const tripRepository = require('../../data/trip_repository');
const { parseYuanToFen } = require('../../utils/money');

const app = getApp();
const KINDS = [
  { id: RECORD_KIND.EXPENSE, name: '支出', emoji: '💸' },
  { id: RECORD_KIND.INCOME, name: '收入', emoji: '💰' },
  { id: RECORD_KIND.TRANSFER, name: '转账', emoji: '🔄' }
];

Page({
  data: {
    loading: true,
    submitting: false,
    trip: null,
    amount: '',
    note: '',
    kindIndex: 0,
    kind: KINDS[0].id,
    kinds: KINDS,
    categoryEmoji,
    currencyIndex: 0,
    currencyNames: CURRENCIES.map((currency) => `${currency.name} ${currency.code}`),
    memberNames: [],
    members: [],
    payerIndex: 0,
    receiverIndex: 0,
    fromIndex: 0,
    toIndex: 1,
    selectedParticipants: [],
    selectedBeneficiaries: [],
    participantsMode: 'all',
    beneficiariesMode: 'all',
    categoryIndex: -1,
    categories: getCategoriesByKind(KINDS[0].id),
    showAllCategories: false
  },

  async onLoad(options) {
    this.tripId = options.tripId;
    await this.loadTrip();
  },

  onAmountInput(event) {
    this.setData({ amount: event.detail.value });
  },

  onNoteInput(event) {
    this.setData({ note: event.detail.value });
  },

  onKindChange(event) {
    const kindIndex = Number(event.currentTarget.dataset.index);
    const kind = KINDS[kindIndex].id;
    const categories = getCategoriesByKind(kind);
    this.setData({
      kindIndex,
      kind,
      categoryIndex: -1,
      categories,
      showAllCategories: false,
      participantsMode: 'all',
      beneficiariesMode: 'all'
    });
  },

  setParticipantsMode(event) {
    this.setData({ participantsMode: event.currentTarget.dataset.mode });
  },

  setBeneficiariesMode(event) {
    this.setData({ beneficiariesMode: event.currentTarget.dataset.mode });
  },

  onCurrencyChange(event) {
    this.setData({ currencyIndex: Number(event.detail.value) });
  },

  onMemberIndexChange(event) {
    const field = event.currentTarget.dataset.field;
    this.setData({ [field]: Number(event.detail.value) });
  },

  onCategoryChange(event) {
    this.setData({ categoryIndex: Number(event.currentTarget.dataset.index) });
  },

  toggleCategories() {
    this.setData({ showAllCategories: !this.data.showAllCategories });
  },

  onParticipantsChange(event) {
    const selectedParticipants = event.detail.value;
    this.setData({
      selectedParticipants,
      members: markSelections(this.data.members, selectedParticipants, this.data.selectedBeneficiaries)
    });
  },

  onBeneficiariesChange(event) {
    const selectedBeneficiaries = event.detail.value;
    this.setData({
      selectedBeneficiaries,
      members: markSelections(this.data.members, this.data.selectedParticipants, selectedBeneficiaries)
    });
  },

  async loadTrip() {
    this.setData({ loading: true });
    try {
      const trip = await tripRepository.getTrip(this.tripId);
      const members = getActiveMembers(trip.members || []);
      const memberIds = members.map((member) => member.id);
      this.setData({
        trip,
        members: markSelections(members, memberIds, memberIds),
        memberNames: members.map((member) => member.name),
        selectedParticipants: memberIds,
        selectedBeneficiaries: memberIds,
        toIndex: members.length > 1 ? 1 : 0,
        loading: false
      });
    } catch (error) {
      this.setData({ loading: false });
      wx.showToast({ title: error.message || '加载失败', icon: 'none' });
    }
  },

  async submitRecord() {
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    try {
      const amountFen = parseYuanToFen(this.data.amount);
      if (this.data.kind === RECORD_KIND.TRANSFER && this.data.members.length < 2) throw new Error('转账至少需要两名成员');
      if (!this.data.members.length) throw new Error('请先添加成员');
      const category = this.data.categories[this.data.categoryIndex];
      if (!category) throw new Error('请选择类型');
      const currency = CURRENCIES[this.data.currencyIndex];
      const openid = await app.loadOpenId();
      const creator = this.data.members.find((member) => member.openid === openid);
      const allIds = this.data.members.map((member) => member.id);
      const input = {
        kind: this.data.kind,
        currency: currency.code,
        amountFen,
        createdByOpenid: openid,
        createdByMemberId: creator ? creator.id : '',
        meta: {
          note: this.data.note,
          category: category.id
        }
      };

      if (this.data.kind === RECORD_KIND.EXPENSE) {
        input.payer = this.data.members[this.data.payerIndex].id;
        input.participants = this.data.participantsMode === 'all' ? allIds : this.data.selectedParticipants;
        if (!input.participants.length) throw new Error('请选择参与成员');
      } else if (this.data.kind === RECORD_KIND.INCOME) {
        input.receiver = this.data.members[this.data.receiverIndex].id;
        input.beneficiaries = this.data.beneficiariesMode === 'all' ? allIds : this.data.selectedBeneficiaries;
        if (!input.beneficiaries.length) throw new Error('请选择收益归属成员');
      } else {
        input.from = this.data.members[this.data.fromIndex].id;
        input.to = this.data.members[this.data.toIndex].id;
      }

      // 记录生成与校验已移到服务端 addRecord 云函数，客户端只提交原始输入。
      const result = await tripRepository.addRecord(this.data.trip._id, this.data.trip.version, input);
      if (!result.ok) {
        if (result.code === 'VERSION_CONFLICT') {
          const latest = await tripRepository.getTrip(this.tripId);
          this.setData({ trip: latest });
        }
        throw new Error(result.message || '保存失败');
      }

      wx.navigateBack();
    } catch (error) {
      this.setData({ submitting: false });
      wx.showToast({ title: error.message || '保存失败', icon: 'none' });
    }
  }
});

function markSelections(members, participants, beneficiaries) {
  return members.map((member) => {
    return {
      ...member,
      participantChecked: participants.includes(member.id),
      beneficiaryChecked: beneficiaries.includes(member.id)
    };
  });
}
