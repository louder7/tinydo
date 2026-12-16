const repository = require('../../data/trip_repository');
const { placeName, placeHasLocation, tripWindow } = require('../../utils/itinerary_view');

function toEditablePlace(place) {
  if (typeof place === 'string') return { name: place };
  if (!place) return null;
  const editable = { name: String(place.name || '') };
  if (place.address) editable.address = place.address;
  if (Number.isFinite(place.latitude) && Number.isFinite(place.longitude)) {
    editable.latitude = place.latitude;
    editable.longitude = place.longitude;
  }
  return editable.name ? editable : null;
}

function toEditableDays(itinerary) {
  const days = Array.isArray(itinerary.days)
    ? itinerary.days.map((day) => ({
      date: day.date || '',
      places: (day.places || []).map(toEditablePlace).filter(Boolean)
    })).filter((day) => day.places.length)
    : [];
  if (!days.length && (itinerary.stops || []).length) {
    // 旧版“站点”自动并入一个未定日期的天，方便接着按天整理。
    days.push({ date: '', places: itinerary.stops.map(toEditablePlace).filter(Boolean) });
  }
  return days;
}

Page({
  data: {
    loading: true, saving: false, canEdit: false, coverFileId: '',
    destination: '', startLocal: '', endLocal: '', startDate: '', endDate: '',
    dayStart: '', dayEnd: '', windowSet: false, days: [], newPlaces: []
  },
  onLoad(options) {
    this.tripId = options.tripId;
    // 编辑器只在进入时加载一次；地图选点等原生面板关闭会再次触发 onShow，
    // 若在此重刷会把未保存的增删全部回退，故不重复加载。
    this._ready = this.loadTrip();
  },
  async onShow() {
    if (this._ready) await this._ready;
  },
  async loadTrip() {
    this.setData({ loading: true });
    try {
      const trip = await repository.getTrip(this.tripId);
      const openid = await getApp().loadOpenId();
      const itinerary = trip.itinerary || {};
      this.trip = trip;
      this.setData({
        canEdit: trip.organizerOpenid ? trip.organizerOpenid === openid : (trip.members || [])[0] && trip.members[0].openid === openid,
        destination: itinerary.destination || '', startLocal: itinerary.startLocal || '', endLocal: itinerary.endLocal || '',
        startDate: (itinerary.startLocal || '').slice(0, 10),
        endDate: (itinerary.endLocal || '').slice(0, 10),
        days: toEditableDays(itinerary), newPlaces: {}, coverFileId: itinerary.coverFileId || '', loading: false
      });
      this.refreshWindow();
    } catch (error) {
      this.setData({ loading: false });
      wx.showToast({ title: error.message || '加载失败', icon: 'none' });
    }
  },
  // 每日安排的可选范围就是旅行出发~结束窗口；窗口未定时不设限。
  refreshWindow() {
    const window = tripWindow({ startLocal: this.data.startLocal, endLocal: this.data.endLocal });
    this.setData({
      dayStart: window.start,
      dayEnd: window.end,
      windowSet: !!(window.start && window.end),
      days: this.data.days.map((day) => ({
        ...day,
        outOfRange: !!day.date && ((window.start && day.date < window.start) || (window.end && day.date > window.end))
      }))
    });
  },
  onDestinationInput(event) { this.setData({ destination: event.detail.value }); },
  onStartDateChange(event) {
    const startLocal = `${event.detail.value}T${(this.data.startLocal || '').slice(11) || '00:00'}`;
    if (this.data.endLocal && startLocal > this.data.endLocal) {
      return wx.showToast({ title: '出发时间不能晚于结束时间', icon: 'none' });
    }
    this.setData({ startLocal, startDate: event.detail.value });
    this.refreshWindow();
  },
  onEndDateChange(event) {
    const endLocal = `${event.detail.value}T${(this.data.endLocal || '').slice(11) || '00:00'}`;
    if (this.data.startLocal && endLocal < this.data.startLocal) {
      return wx.showToast({ title: '结束时间不能早于出发时间', icon: 'none' });
    }
    this.setData({ endLocal, endDate: event.detail.value });
    this.refreshWindow();
  },
  addDay() {
    const days = this.data.days.concat([{ date: this.data.dayStart || '', places: [] }]);
    this.setData({ days });
    this.refreshWindow();
  },
  onDayDateChange(event) {
    const index = Number(event.currentTarget.dataset.index);
    const date = event.detail.value;
    const window = { start: this.data.dayStart, end: this.data.dayEnd };
    if (date && window.start && date < window.start) {
      return wx.showToast({ title: `行程不能早于出发日期 ${window.start}`, icon: 'none' });
    }
    if (date && window.end && date > window.end) {
      return wx.showToast({ title: `行程不能晚于结束日期 ${window.end}`, icon: 'none' });
    }
    this.setData({ [`days[${index}].date`]: date, [`days[${index}].outOfRange`]: false });
  },
  removeDay(event) {
    const index = Number(event.currentTarget.dataset.index);
    const days = this.data.days.filter((_, dayIndex) => dayIndex !== index);
    const newPlaces = this.data.days.map((_, dayIndex) => this.data.newPlaces[dayIndex] || '')
      .filter((_, dayIndex) => dayIndex !== index);
    this.setData({ days, newPlaces });
    this.refreshWindow();
  },
  onNewPlaceInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    this.setData({ [`newPlaces.${index}`]: event.detail.value });
  },
  appendPlace(dayIndex, place) {
    const days = this.data.days.slice();
    const day = days[dayIndex];
    if (!day || !place) return;
    const duplicated = day.places.some((item) => placeName(item) === place.name);
    if (duplicated) {
      return wx.showToast({ title: '这一天已经有这个目的地', icon: 'none' });
    }
    days[dayIndex] = { ...day, places: day.places.concat([place]) };
    this.setData({ [`days[${dayIndex}].places`]: days[dayIndex].places, [`newPlaces.${dayIndex}`]: '' });
  },
  addPlace(event) {
    const index = Number(event.currentTarget.dataset.index);
    const name = String(this.data.newPlaces[index] || '').trim();
    if (!name) return wx.showToast({ title: '请先填写目的地名称', icon: 'none' });
    this.appendPlace(index, { name });
  },
  // 地图选点：拿到微信位置面板里的地点名称、地址和坐标，方便后续导航。
  choosePlace(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!wx.chooseLocation) {
      return wx.showToast({ title: '当前微信版本不支持地图选点', icon: 'none' });
    }
    wx.chooseLocation({
      success: (result) => {
        const name = String(result.name || result.address || '').trim();
        if (!name) return wx.showToast({ title: '没有获取到地点名称', icon: 'none' });
        this.appendPlace(index, {
          name,
          address: String(result.address || '').trim(),
          latitude: result.latitude,
          longitude: result.longitude
        });
      },
      fail: (error) => {
        const message = String((error && error.errMsg) || '');
        if (message.indexOf('cancel') >= 0 || message.indexOf('auth deny') >= 0) {
          return wx.showToast({ title: message.indexOf('auth deny') >= 0 ? '需要位置权限才能地图选点' : '已取消选点', icon: 'none' });
        }
        wx.showToast({ title: '地图选点暂不可用，可先手动填写', icon: 'none' });
      }
    });
  },
  openPlace(event) {
    const dayIndex = Number(event.currentTarget.dataset.day);
    const index = Number(event.currentTarget.dataset.index);
    const place = ((this.data.days[dayIndex] || {}).places || [])[index];
    if (!placeHasLocation(place)) return;
    wx.openLocation({
      latitude: place.latitude,
      longitude: place.longitude,
      name: place.name,
      address: place.address || place.name
    });
  },
  movePlace(event) {
    const dayIndex = Number(event.currentTarget.dataset.day);
    const index = Number(event.currentTarget.dataset.index);
    const offset = Number(event.currentTarget.dataset.offset);
    const next = index + offset;
    const places = this.data.days[dayIndex].places.slice();
    if (next < 0 || next >= places.length) return;
    [places[index], places[next]] = [places[next], places[index]];
    this.setData({ [`days[${dayIndex}].places`]: places });
  },
  removePlace(event) {
    const dayIndex = Number(event.currentTarget.dataset.day);
    const index = Number(event.currentTarget.dataset.index);
    const places = this.data.days[dayIndex].places.filter((_, placeIndex) => placeIndex !== index);
    this.setData({ [`days[${dayIndex}].places`]: places });
  },
  invalidDays() {
    if (!this.data.dayStart && !this.data.dayEnd) return [];
    return this.data.days.filter((day) => day.outOfRange);
  },
  // 超范围多为历史遗留数据；给出明确选择，而不是静默卡住保存。
  confirmDropOutOfRange(days) {
    const dates = days.map((day) => day.date).join('、');
    return new Promise((resolve) => {
      wx.showModal({
        title: '有安排超出出行时间',
        content: `${dates} 不在出发~结束范围内。可直接移除这些天并保存其余安排，或返回手动调整日期。`,
        confirmText: '移除并保存',
        cancelText: '返回修改',
        success: (response) => resolve(!!response.confirm),
        fail: () => resolve(false)
      });
    });
  },
  async save() {
    if (!this.data.canEdit || this.data.saving) return;
    if (this.data.startLocal && this.data.endLocal && this.data.startLocal > this.data.endLocal) {
      return wx.showToast({ title: '结束时间不能早于出发时间', icon: 'none' });
    }
    let days = this.data.days;
    const invalid = this.invalidDays();
    if (invalid.length) {
      const drop = await this.confirmDropOutOfRange(invalid);
      if (!drop) {
        const dates = invalid.map((day) => day.date).join('、');
        return wx.showToast({ title: `${dates} 超出出行时间，请调整后再保存`, icon: 'none' });
      }
      days = days.filter((day) => !day.outOfRange);
      this.setData({ days });
    }
    this.setData({ saving: true });
    try {
      const coverFileId = this.data.coverFileId;
      this.setData({ coverFileId });
      const result = await repository.updateItinerary(this.trip._id, this.trip.version, {
        destination: this.data.destination, startLocal: this.data.startLocal, endLocal: this.data.endLocal,
        stops: [], coverFileId,
        days: days
          .filter((day) => day.places.length)
          .map((day) => ({ date: day.date || '', places: day.places }))
      });
      if (!result.ok) throw new Error(result.message || '保存失败');
      wx.navigateBack();
    } catch (error) {
      wx.showToast({ title: error.message || '保存失败', icon: 'none' });
    } finally { this.setData({ saving: false }); }
  }
});
