const life = require('../../utils/life');
const feed = require('../../utils/activity_feed');

const ICONS = { travel: '🧳', mahjong: '🀄', food: '🍚' };

Page({
  data: { nickname: '', bio: '', avatar: '', history: [], activeDays: '—', roundCount: '—', ledgerCount: '—', mealCount: '—', loading: false, activityWarning: '', editing: false, saving: false },
  async onShow() {
    const request = this.request = (this.request || 0) + 1;
    this.setData(Object.assign({}, this.data.editing ? {} : life.getProfile(), { history: [], activeDays: '—', roundCount: '—', ledgerCount: '—', mealCount: '—', loading: true, activityWarning: '' }));
    try {
      const result = await feed.loadActivities();
      if (request !== this.request) return;
      const today = life.dateKey(new Date());
      const history = result.entries.filter(entry => ['ledger', 'rounds', 'meals'].includes(entry.kind) && entry.start <= today)
        .sort((a, b) => b.start.localeCompare(a.start) || a.id.localeCompare(b.id))
        .map(entry => Object.assign({}, entry, { icon: ICONS[entry.type] || '🀄' }));
      this.setData({ history, activeDays: new Set(history.map(entry => entry.start)).size,
        roundCount: history.filter(entry => entry.kind === 'rounds').reduce((sum, entry) => sum + entry.count, 0),
        ledgerCount: history.filter(entry => entry.kind === 'ledger').reduce((sum, entry) => sum + entry.count, 0),
        mealCount: history.filter(entry => entry.kind === 'meals').reduce((sum, entry) => sum + entry.count, 0),
        loading: false, activityWarning: result.warnings.join('；') });
    } catch (error) {
      if (request === this.request) this.setData({ loading: false, activityWarning: '活动暂未同步，请稍后重试' });
    }
  },
  edit() { this.setData({ editing: true }); },
  changeNickname(event) { this.setData({ nickname: event.detail.value }); },
  changeBio(event) { this.setData({ bio: event.detail.value }); },
  chooseAvatar(event) {
    const path = event.detail.avatarUrl;
    if (!path) return;
    this.pendingAvatar = path;
    this.setData({ avatar: path });
  },
  cancel() {
    this.pendingAvatar = '';
    this.setData(Object.assign({}, life.getProfile(), { editing: false }));
  },
  save() {
    if (this.data.saving) return;
    if (!this.data.nickname.trim()) { wx.showToast({ title: '先填一个称呼吧', icon: 'none' }); return; }
    this.setData({ saving: true });
    const finish = avatar => {
      try {
        life.saveProfile(Object.assign({}, this.data, { avatar }));
        this.pendingAvatar = '';
        this.setData(Object.assign({}, life.getProfile(), { editing: false }));
        wx.showToast({ title: '保存好了', icon: 'success' });
      } catch (error) { wx.showToast({ title: '保存失败，请重试', icon: 'none' }); }
      this.setData({ saving: false });
    };
    if (!this.pendingAvatar) { finish(this.data.avatar); return; }
    wx.getFileSystemManager().saveFile({
      tempFilePath: this.pendingAvatar,
      success: result => finish(result.savedFilePath),
      fail: () => { this.setData({ saving: false }); wx.showToast({ title: '头像保存失败，请重试', icon: 'none' }); }
    });
  }
});
