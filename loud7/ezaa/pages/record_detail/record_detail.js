const repository = require('../../data/trip_repository');
const { recordView } = require('../../utils/record_view');
const { confirmRevoke } = require('../../utils/revoke_record');

Page({
  data: { loading: true, error: '', record: null, records: [], archive: false, revoking: false },
  onLoad(options) {
    this.tripId = options.tripId;
    this.recordId = options.recordId;
    this.setData({ archive: !this.recordId });
    wx.setNavigationBarTitle({ title: this.recordId ? '账务详情' : '已撤销' });
  },
  async onShow() { await this.loadRecords(); },
  async loadRecords() {
    this.setData({ loading: true, error: '' });
    try {
      const trip = await repository.getTrip(this.tripId);
      const openid = await getApp().loadOpenId();
      this.trip = trip;
      const records = (trip.expenses || []).map((record) => recordView(record, trip, openid));
      const record = records.find((item) => item.id === this.recordId) || null;
      if (this.recordId && !record) throw new Error('记录不存在');
      this.setData({ record, records: records.filter((item) => item.revoked).reverse() });
    } catch (error) {
      this.setData({ error: error.message || '加载失败，请重试' });
    } finally {
      this.setData({ loading: false });
    }
  },
  openRecord(event) {
    wx.navigateTo({ url: `/ezaa/pages/record_detail/record_detail?tripId=${encodeURIComponent(this.tripId)}&recordId=${encodeURIComponent(event.currentTarget.dataset.recordId)}` });
  },
  async revoke() {
    if (this.data.revoking || !this.data.record || !this.data.record.canRevoke) return;
    this.setData({ revoking: true });
    try {
      if (await confirmRevoke(this.trip, this.recordId)) {
        await this.loadRecords();
        wx.showToast({ title: '已撤销', icon: 'success' });
      }
    } catch (error) {
      await this.loadRecords();
      wx.showToast({ title: error.message || '撤销失败', icon: 'none' });
    } finally {
      this.setData({ revoking: false });
    }
  }
});
