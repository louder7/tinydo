const tripRepository = require('../../data/trip_repository');
const { recordView } = require('../../utils/record_view');
const { placeName } = require('../../utils/itinerary_view');
const { tripStatus } = require('../../utils/trip_status');
const { formatFen } = require('../../utils/money');
const { getCurrencyByCode } = require('../../config/currencies');
const { MEDIA_ENABLED } = require('../../config/media');
const { choosePhoto, preparePhoto, uploadPhoto, readPhoto } = require('../../utils/private_media');

// 只有一种币种的支出才汇总成一个大数字；多币种时不显示，避免误导。
function summarizeSpend(activeRecords) {
  const totals = {};
  activeRecords.forEach((record) => {
    if ((record.kind || 'expense') !== 'expense') return;
    const code = record.currency || 'CNY';
    totals[code] = (totals[code] || 0) + record.amountFen;
  });
  const codes = Object.keys(totals);
  if (codes.length !== 1) return null;
  const meta = getCurrencyByCode(codes[0]);
  const symbol = meta ? meta.symbol : `${codes[0]} `;
  return { targetFen: totals[codes[0]], format: (fen) => `${symbol}${formatFen(fen)}` };
}

Page({
  data: { loading: true, trip: null, canEdit: false, mediaEnabled: MEDIA_ENABLED, savingCover: false, coverPath: '', coverFileId: '', metaLine: '', avatars: [], memberCount: 0, billCount: 0, latestBill: null, nextStop: null, status: null, memberCountText: '0', billCountText: '0', spendText: '' },

  onLoad(options) { this.tripId = options.tripId; },

  async onShow() {
    if (!this.tripId) return;
    this.setData({ loading: true });
    try {
      const trip = await tripRepository.getTrip(this.tripId);
      this.trip = trip;
      const openid = await getApp().loadOpenId();
      const canEdit = (trip.organizerOpenid || '') === openid;
      const activeMembers = (trip.members || []).filter((member) => member && member.status !== 'exited');
      const avatars = activeMembers.map((member) => ({ id: member.id, text: String(member.name || '?').charAt(0) }));
      const activeRecords = (trip.expenses || []).filter((record) => (record.status || 'active') === 'active');
      const lastRecord = activeRecords[activeRecords.length - 1];
      const lastView = lastRecord ? recordView(lastRecord, trip, openid) : null;
      const latestBill = lastView ? { text: `${lastView.categoryEmoji} ${lastView.categoryName}`, amount: lastView.amountText } : null;
      const itinerary = trip.itinerary || {};
      const days = itinerary.days || [];
      const today = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const todayText = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
      const datedDays = days.filter((day) => day.date && day.places && day.places.length);
      const nextDay = datedDays.find((day) => day.date >= todayText) || datedDays[0];
      let nextStop = null;
      if (nextDay) {
        nextStop = {
          text: `${nextDay.date.slice(5).replace('-', '.')} ${placeName(nextDay.places[0])}${nextDay.places.length > 1 ? ` 等${nextDay.places.length}地` : ''}`
        };
      } else if (days[0] && days[0].places && days[0].places.length) {
        nextStop = { text: placeName(days[0].places[0]) };
      } else if ((itinerary.stops || []).length) {
        nextStop = { text: placeName(itinerary.stops[0]) };
      }
      const parts = [];
      if (itinerary.destination) parts.push(itinerary.destination);
      if (itinerary.startLocal) parts.push(itinerary.startLocal.slice(0, 10).replace(/-/g, '.'));
      const status = tripStatus(itinerary, todayText);
      const spend = summarizeSpend(activeRecords);
      this.setData({
        trip, canEdit, avatars, memberCount: activeMembers.length, billCount: activeRecords.length,
        latestBill, nextStop, metaLine: parts.join(' · '), coverFileId: itinerary.coverFileId || '', loading: false,
        status, memberCountText: String(activeMembers.length), billCountText: String(activeRecords.length),
        spendText: spend ? spend.format(spend.targetFen) : ''
      });
      if (!this._shownOnce) {
        this._shownOnce = true;
        this.animateCount('memberCountText', activeMembers.length, (value) => String(value));
        this.animateCount('billCountText', activeRecords.length, (value) => String(value));
        if (spend) this.animateCount('spendText', spend.targetFen, spend.format);
      }
      if (MEDIA_ENABLED && itinerary.coverFileId) {
        try { this.setData({ coverPath: await readPhoto(this.tripId, 'cover', '', itinerary.coverFileId) }); }
        catch (error) { /* 封面缺图时显示纯色底。 */ }
      }
    } catch (error) {
      this.setData({ loading: false, trip: null });
      if (error.code === 'NO_PERMISSION' || error.code === 'NOT_FOUND') {
        wx.redirectTo({ url: '/ezaa/pages/trips/trips' });
        return;
      }
      wx.showToast({ title: error.message || '加载失败', icon: 'none' });
    }
  },

  async chooseCover() {
    if (!this.data.canEdit || !MEDIA_ENABLED || this.data.savingCover) return;
    this.setData({ savingCover: true });
    try {
      const path = await choosePhoto();
      const fileId = await uploadPhoto(this.tripId, 'cover', path);
      const itinerary = this.trip.itinerary || {};
      const result = await tripRepository.updateItinerary(this.trip._id, this.trip.version, {
        destination: itinerary.destination || '', startLocal: itinerary.startLocal || '', endLocal: itinerary.endLocal || '',
        stops: itinerary.stops || [], days: itinerary.days || [], coverFileId: fileId
      });
      if (!result.ok) throw new Error(result.message || '封面保存失败');
      await this.onShow();
    } catch (error) {
      wx.showToast({ title: error.message || '封面保存失败', icon: 'none' });
    } finally {
      this.setData({ savingCover: false });
    }
  },

  // 首屏数字从 0 滚动到目标值（约半秒），只做一次；后续刷新直接显示最新值。
  animateCount(dataKey, target, format) {
    if (!target || target <= 0) {
      this.setData({ [dataKey]: format(0) });
      return;
    }
    this._countTimers = this._countTimers || {};
    if (this._countTimers[dataKey]) clearInterval(this._countTimers[dataKey]);
    const steps = 12;
    let step = 0;
    this._countTimers[dataKey] = setInterval(() => {
      step += 1;
      const eased = 1 - Math.pow(1 - step / steps, 3);
      this.setData({ [dataKey]: format(Math.round(target * eased)) });
      if (step >= steps) {
        clearInterval(this._countTimers[dataKey]);
        delete this._countTimers[dataKey];
      }
    }, 40);
  },

  onUnload() {
    Object.values(this._countTimers || {}).forEach((timer) => clearInterval(timer));
  },

  openMembers() { wx.navigateTo({ url: `/ezaa/pages/members/members?tripId=${encodeURIComponent(this.tripId)}` }); },
  openBills() { wx.navigateTo({ url: `/ezaa/pages/bills/bills?tripId=${encodeURIComponent(this.tripId)}` }); },
  openItinerary() { wx.navigateTo({ url: `/ezaa/pages/trip_itinerary/trip_itinerary?tripId=${encodeURIComponent(this.tripId)}` }); },
  goSettlement() { wx.navigateTo({ url: `/ezaa/pages/settlement_result/settlement_result?tripId=${encodeURIComponent(this.tripId)}` }); },

  onShareAppMessage() {
    const trip = this.data.trip;
    return {
      title: trip ? `加入${trip.name}的旅行AA` : '加入旅行AA',
      path: `/ezaa/pages/trips/trips?tripId=${this.tripId}`
    };
  }
});
