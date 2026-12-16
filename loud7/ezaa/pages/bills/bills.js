const tripRepository = require('../../data/trip_repository');
const { recordView } = require('../../utils/record_view');
const { confirmRevoke } = require('../../utils/revoke_record');

Page({
  data: { loading: true, trip: null, records: [], revokedRecords: [], swipedId: '', revoking: false },

  onLoad(options) { this.tripId = options.tripId; },

  async onShow() { await this.loadRecords(); },

  async loadRecords() {
    this.setData({ loading: true });
    try {
      const trip = await tripRepository.getTrip(this.tripId);
      const openid = await getApp().loadOpenId();
      this.trip = trip;
      const views = (trip.expenses || []).map((record) => recordView(record, trip, openid));
      this.setData({
        trip,
        records: views.filter((item) => !item.revoked).slice().reverse(),
        revokedRecords: views.filter((item) => item.revoked).slice().reverse(),
        loading: false
      });
    } catch (error) {
      this.setData({ loading: false });
      if (error.code === 'NO_PERMISSION' || error.code === 'NOT_FOUND') {
        wx.redirectTo({ url: '/ezaa/pages/trips/trips' });
        return;
      }
      wx.showToast({ title: error.message || '加载失败', icon: 'none' });
    }
  },

  goAddExpense() {
    wx.navigateTo({ url: `/ezaa/pages/expense_form/expense_form?tripId=${this.tripId}` });
  },

  openRecord(event) {
    if (this.suppressTap) { this.suppressTap = false; return; }
    wx.navigateTo({ url: `/ezaa/pages/record_detail/record_detail?tripId=${encodeURIComponent(this.tripId)}&recordId=${encodeURIComponent(event.currentTarget.dataset.recordId)}` });
  },

  onRecordTouchStart(event) {
    this.suppressTap = false;
    this.touchStart = event.touches[0];
  },

  onRecordTouchEnd(event) {
    const start = this.touchStart;
    const end = event.changedTouches[0];
    this.touchStart = null;
    if (!start || !end) return;
    const dx = end.clientX - start.clientX;
    const dy = end.clientY - start.clientY;
    if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
    this.suppressTap = true;
    const id = event.currentTarget.dataset.recordId;
    const record = this.data.records.find((item) => item.id === id);
    this.setData({ swipedId: dx < 0 && record && record.canRevoke ? id : '' });
  },

  async revokeExpense(event) {
    if (this.data.revoking) return;
    const id = event.currentTarget.dataset.recordId;
    const record = this.data.records.find((item) => item.id === id);
    if (!record || !record.canRevoke) return;
    this.setData({ revoking: true });
    try {
      if (await confirmRevoke(this.data.trip, id)) {
        await this.loadRecords();
        wx.showToast({ title: '已撤销', icon: 'success' });
      }
    } catch (error) {
      await this.loadRecords();
      wx.showToast({ title: error.message || '撤销失败', icon: 'none' });
    } finally {
      this.setData({ revoking: false, swipedId: '' });
    }
  }
});
