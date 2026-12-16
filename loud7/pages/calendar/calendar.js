const life = require('../../utils/life');
const feed = require('../../utils/activity_feed');

// 气泡宽度估算用（rpx），随后会按真实渲染尺寸校正
const BUBBLE_WIDTH_RPX = 420;

function windowWidth() {
  try {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    return info.windowWidth || 375;
  } catch (error) { return 375; }
}

// 气泡里一类活动一行：同一天同一类的多条记录合并，备注列两条后折叠成「还有 N 条」
function bubbleItems(entries) {
  const byType = {};
  const order = [];
  entries.forEach(entry => {
    const type = life.TYPES.find(item => item.id === entry.type);
    if (!type) return;
    if (!byType[type.id]) {
      byType[type.id] = { id: type.id, icon: type.icon, name: type.name, notes: [], extra: 0 };
      order.push(type.id);
    }
    const bucket = byType[type.id];
    if (entry.note && bucket.notes.length < 2) bucket.notes.push(entry.note);
    else if (entry.note) bucket.extra += 1;
  });
  return order.map(id => {
    const bucket = byType[id];
    let note = bucket.notes.join('；');
    if (bucket.extra) note += (note ? '；' : '') + '还有 ' + bucket.extra + ' 条';
    return { id: bucket.id, icon: bucket.icon, name: bucket.name, note: note.slice(0, 42) };
  });
}

function bubbleLabel(date) {
  const parts = date.split('-').map(Number);
  const day = new Date(parts[0], parts[1] - 1, parts[2], 12);
  return (day.getMonth() + 1) + '月' + day.getDate() + '日' + (date === life.dateKey(new Date()) ? ' · 今天' : '');
}

Page({
  data: {
    view: 'calendar',
    days: [],
    monthTitle: '',
    weekdays: ['一', '二', '三', '四', '五', '六', '日'],
    loading: false,
    warning: '',
    // 热力图：周 / 月 / 年三种尺度，anchor 是区间内的锚点日期；每类活动一个板块
    scale: 'month',
    heatAnchor: '',
    heat: { label: '', sections: [], summary: { activeDays: 0, events: 0 }, nextDisabled: false, prevDisabled: false },
    bubble: { show: false, seq: 0, anim: 'a', date: '', label: '', items: [], left: 0, top: 0, below: false, arrowLeft: 0 }
  },

  onLoad() {
    const today = new Date();
    this.year = today.getFullYear();
    this.month = today.getMonth();
    this.setData({ selected: life.dateKey(today), heatAnchor: life.dateKey(today) });
  },

  onShow() {
    return this.reload();
  },

  async reload() {
    const request = this.request = (this.request || 0) + 1;
    this.activities = [];
    this.setData({ loading: true, warning: '' });
    this.refresh();
    try {
      const result = await feed.loadActivities();
      if (request !== this.request) return;
      this.activities = result.entries;
      this.range = result.range;
      life.setActivities(result.entries);
      this.setData({ loading: false, warning: (result.warnings || []).join('；') });
    } catch (error) {
      if (request !== this.request) return;
      this.setData({ loading: false, warning: '活动暂未同步，请重试' });
    }
    this.refresh();
  },

  refresh() {
    this.refreshDays();
    this.refreshHeat();
  },

  refreshDays() {
    this.setData({
      monthTitle: this.year + '年 ' + (this.month + 1) + '月',
      days: life.monthDays(this.year, this.month, this.data.selected, this.activities || [])
    });
  },

  refreshHeat() {
    const today = life.dateKey(new Date());
    const heat = life.heatGrid(this.activities || [], this.data.scale, this.data.heatAnchor, today);
    this.setData({ heat: heat });
  },

  switchView(event) {
    const view = event.currentTarget.dataset.view === 'heat' ? 'heat' : 'calendar';
    if (view === this.data.view) return;
    this.closeBubble();
    this.setData({ view: view });
    this.refresh();
  },

  switchScale(event) {
    const scale = event.currentTarget.dataset.scale;
    if (!['week', 'month', 'year'].includes(scale) || scale === this.data.scale) return;
    // 换尺度回到当前周期，锚点归位今天
    this.setData({ scale: scale, heatAnchor: life.dateKey(new Date()) });
    this.refreshHeat();
  },

  shiftAnchor(delta) {
    const parts = this.data.heatAnchor.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2], 12);
    if (this.data.scale === 'week') return life.dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta * 7, 12));
    if (this.data.scale === 'year') return life.dateKey(new Date(d.getFullYear() + delta, d.getMonth(), 1, 12));
    return life.dateKey(new Date(d.getFullYear(), d.getMonth() + delta, 1, 12));
  },

  heatPrev() {
    if (this.data.heat.prevDisabled) return;
    this.setData({ heatAnchor: this.shiftAnchor(-1) });
    this.refreshHeat();
  },

  heatNext() {
    if (this.data.heat.nextDisabled) return;
    this.setData({ heatAnchor: this.shiftAnchor(1) });
    this.refreshHeat();
  },

  changeMonth(event) {
    const step = Number(event.currentTarget.dataset.step);
    const next = new Date(this.year, this.month + step, 1);
    const now = new Date();
    // 不让人翻到还没有记录的未来月份
    if (next.getFullYear() > now.getFullYear() || (next.getFullYear() === now.getFullYear() && next.getMonth() > now.getMonth())) return;
    this.year = next.getFullYear();
    this.month = next.getMonth();
    this.closeBubble();
    this.refreshDays();
  },

  // 日历图：点日子先弹气泡（不再直接跳页）
  onDayTap(event) {
    const date = event.currentTarget.dataset.date;
    if (!date || !life.validDate(date)) return;
    if (this.data.bubble.show && this.data.bubble.date === date) { this.closeBubble(); return; }
    const entries = life.activitiesOn(this.activities || [], date);
    this.setData({ selected: date });
    this.refreshDays();
    if (!entries.length) { this.closeBubble(); return; }
    this.openBubble(date, entries);
    this.placeBubble(event.currentTarget.dataset.index);
  },

  // 热力图周视图：点某天的格子同样弹气泡，点气泡里的活动进二级页
  onHeatCellTap(event) {
    if (this.data.scale !== 'week') return;   // 月/年刻度格子不可点（绑定是固定的，是否响应在这里判断）
    const date = event.currentTarget.dataset.date;
    if (!date || !life.validDate(date)) return;
    if (this.data.bubble.show && this.data.bubble.date === date) { this.closeBubble(); return; }
    const entries = life.activitiesOn(this.activities || [], date);
    if (!entries.length) { this.closeBubble(); return; }
    this.openBubble(date, entries);
    const touch = event.detail || {};
    const x = Number(touch.x) || 0;
    const y = Number(touch.y) || 0;
    this.setBubbleAt({ left: x, right: x, top: y, bottom: y });
  },

  openBubble(date, entries) {
    const seq = (this.data.bubble.seq || 0) + 1;
    this.setData({
      bubble: {
        show: true, seq: seq, anim: seq % 2 ? 'a' : 'b',
        date: date, label: bubbleLabel(date), items: bubbleItems(entries),
        left: 0, top: 0, below: false, arrowLeft: 24
      }
    });
  },

  // 气泡是页面级浮层：先按锚点估一个落点，渲染出来后再按实际尺寸校正一次
  placeBubble(cellIndex) {
    const query = wx.createSelectorQuery();
    query.select('#cell-' + cellIndex).boundingClientRect();
    query.exec(rects => {
      const cell = rects && rects[0];
      if (!cell || !this.data.bubble.show) return;
      this.setBubbleAt(cell);
    });
  },

  setBubbleAt(anchor) {
    this.anchor = anchor;
    const ww = windowWidth();
    const gap = 12;
    const centerX = (anchor.left + anchor.right) / 2;
    const bubbleWidth = Math.min(BUBBLE_WIDTH_RPX * ww / 750, ww - 16);
    const estimatedHeight = 96 + this.data.bubble.items.length * 84;
    const left = Math.max(8, Math.min(centerX - bubbleWidth / 2, ww - bubbleWidth - 8));
    // 上方空间放不下就弹到锚点下方，其余都往上弹
    const below = anchor.top < estimatedHeight + gap + 60;
    const top = below ? anchor.bottom + gap : Math.max(6, anchor.top - estimatedHeight - gap);
    const arrowLeft = Math.max(14, Math.min(centerX - left - 9, bubbleWidth - 32));
    this.setData({ 'bubble.left': left, 'bubble.top': top, 'bubble.below': below, 'bubble.arrowLeft': arrowLeft });
    // 真实尺寸出来后把上下位置修准
    wx.nextTick(() => {
      const exact = wx.createSelectorQuery();
      exact.select('.bubble').boundingClientRect();
      exact.exec(nodes => {
        const shown = nodes && nodes[0];
        const fixed = this.anchor;
        if (!shown || !fixed || !this.data.bubble.show) return;
        const finalTop = this.data.bubble.below
          ? fixed.bottom + gap
          : Math.max(6, fixed.top - shown.height - gap);
        if (Math.abs(finalTop - this.data.bubble.top) > 2) this.setData({ 'bubble.top': finalTop });
      });
    });
  },

  closeBubble() {
    if (this.data.bubble.show) this.setData({ 'bubble.show': false });
  },

  // 点气泡里的活动 → 当日二级页
  openBubbleDay() {
    const date = this.data.bubble.date;
    this.closeBubble();
    if (life.validDate(date)) wx.navigateTo({ url: '/pages/day/day?date=' + date });
  },

  goToday() {
    this.onLoad();
    this.closeBubble();
    this.refresh();
  },

  onPullDownRefresh() {
    const that = this;
    this.reload().then(function () { wx.stopPullDownRefresh(); }).catch(function () { wx.stopPullDownRefresh(); });
  }
});
