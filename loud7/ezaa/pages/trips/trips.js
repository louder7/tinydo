const { createWechatMember } = require('../../domain/member_domain');
const tripRepository = require('../../data/trip_repository');
const { tripStatus } = require('../../utils/trip_status');

const app = getApp();

function todayText() {
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
}

Page({
  data: {
    loading: true,
    creating: false,
    tripName: '',
    trips: [],
    helpSteps: [
      { no: '1', name: '建旅行', desc: '填个名字，点「＋ 创建旅行」' },
      { no: '2', name: '邀同行', desc: '「成员」页把邀请卡片发到群里，对方点开即加入' },
      { no: '3', name: '记一笔', desc: '「账单」→「记一笔」，选支出 / 收入 / 转账，填金额与参与人' },
      { no: '4', name: '结算', desc: '「结算」算出谁该给谁多少，笔数多时可选最少转账或队长代收' },
      { no: '5', name: '行程', desc: '「行程」填目的地和日期，自动显示进行中 / 已结束' }
    ],
    helpOpen: false
  },

  async onLoad(options) {
    if (options && options.tripId) {
      await this.joinSharedTrip(options.tripId);
      return;
    }

    await this.loadTrips();
  },

  async onShow() {
    if (!this.data.loading) {
      await this.loadTrips();
    }
  },

  onTripNameInput(event) {
    this.setData({
      tripName: event.detail.value
    });
  },

  async loadTrips() {
    this.setData({ loading: true });

    try {
      const openid = await app.loadOpenId();
      const today = todayText();
      const trips = (await tripRepository.listTrips(openid)).map((trip) => ({
        ...trip,
        memberCount: (trip.members || []).filter((member) => member && member.status !== 'exited').length,
        recordCount: (trip.expenses || []).filter((record) => (record.status || 'active') === 'active').length,
        status: tripStatus(trip.itinerary, today)
      }));
      this.setData({
        trips,
        loading: false
      });
    } catch (error) {
      this.setData({ loading: false });
      wx.showToast({
        title: error.message || '加载失败',
        icon: 'none'
      });
    }
  },

  async createTrip() {
    const name = this.data.tripName.trim();
    if (!name) {
      wx.showToast({
        title: '请输入旅行名称',
        icon: 'none'
      });
      return;
    }

    this.setData({ creating: true });

    try {
      const openid = await app.loadOpenId();
      const creator = createWechatMember(openid, '我');
      const tripId = await tripRepository.createTrip({
        name,
        members: [creator],
        expenses: [],
        memberOpenids: [openid],
        meta: {}
      });

      this.setData({
        tripName: '',
        creating: false
      });

      wx.navigateTo({
        url: `/ezaa/pages/trip_detail/trip_detail?tripId=${tripId}`
      });
    } catch (error) {
      this.setData({ creating: false });
      wx.showModal({ title: '旅行创建失败', content: error.message || '请稍后重试', showCancel: false });
    }
  },

  async joinSharedTrip(tripId) {
    this.setData({ loading: true });

    // 加入前自愿填一个称呼；跳过或关闭弹窗都会照常加入（默认显示“微信成员”）。
    let nickname = '';
    try {
      nickname = await new Promise((resolve) => {
        wx.showModal({
          title: '加入旅行',
          content: '填一个大家认识的名字',
          editable: true,
          placeholderText: '例如：老王（可跳过）',
          confirmText: '就这样',
          cancelText: '跳过',
          success: (response) => resolve(response.confirm ? String(response.content || '') : ''),
          fail: () => resolve('')
        });
      });
    } catch (error) { nickname = ''; }

    try {
      const result = await tripRepository.joinTrip(tripId, nickname.trim().slice(0, 30) || '微信成员');
      if (!result.ok) {
        throw new Error(result.message || '加入失败');
      }

      wx.redirectTo({
        url: `/ezaa/pages/trip_detail/trip_detail?tripId=${tripId}`
      });
    } catch (error) {
      this.setData({ loading: false });
      wx.showToast({
        title: error.message || '加入失败',
        icon: 'none'
      });
      await this.loadTrips();
    }
  },

  openTrip(event) {
    const { tripId } = event.currentTarget.dataset;
    wx.navigateTo({
      url: `/ezaa/pages/trip_detail/trip_detail?tripId=${tripId}`
    });
  },
  showHelp() {
    // 五条步骤远超 wx.showModal 的 content 上限（超出会被截断），收进底部抽屉
    this.setData({ helpOpen: true });
  },

  closeHelp() {
    this.setData({ helpOpen: false });
  },

  noop() {}
});
