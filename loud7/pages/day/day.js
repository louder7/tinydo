const life = require('../../utils/life');
const feed = require('../../utils/activity_feed');

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function weekdayOf(dateText) {
  const parts = dateText.split('-').map(Number);
  return WEEKDAYS[new Date(parts[0], parts[1] - 1, parts[2], 12).getDay()];
}

Page({
  data: {
    loading: true,
    date: '',
    weekday: '',
    isToday: false,
    entries: [],
    warning: '',
    notice: ''
  },

  onLoad(options) {
    const raw = options && options.date;
    const today = life.dateKey(new Date());
    // 分享卡片或手输可能带进非法日期：明确告知并回退到今天，不静默显示空白
    const invalid = !!raw && !life.validDate(raw);
    const date = life.validDate(raw) ? raw : today;
    this.setData({ date: date, weekday: weekdayOf(date), isToday: date === today, notice: invalid ? '链接里的日期不对，已回到今天' : '' });
    return this.load();
  },

  onShow() {
    // 从某个工具里改了数据再返回，这里重新拉一次，保证当天列表不是旧的
    if (this.loaded) return this.load();
    this.loaded = true;
    return Promise.resolve();
  },

  async load() {
    const request = this.request = (this.request || 0) + 1;
    this.setData({ loading: true });
    try {
      const result = await feed.loadActivities();
      if (request !== this.request) return;
      life.setActivities(result.entries);
      this.setData({
        loading: false,
        entries: life.activitiesOn(result.entries, this.data.date),
        warning: (result.warnings || []).join('；')
      });
    } catch (error) {
      if (request !== this.request) return;
      this.setData({ loading: false, warning: '这一天暂时没同步到，下拉或点重试再看' });
    }
  },

  retry() {
    return this.load();
  }
});
