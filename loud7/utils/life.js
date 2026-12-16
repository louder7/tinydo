const KEYS = { profile: 'tinydo_profile' };
let activities = [];
const TYPES = [
  { id: 'travel', name: '旅行', icon: '🧳' },
  { id: 'mahjong', name: '麻将', icon: '🀄' },
  { id: 'food', name: '饮食', icon: '🍚' }
];

function read(key, fallback) {
  try { return wx.getStorageSync(key) || fallback; } catch (error) { return fallback; }
}

function dateKey(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  return dateKey(new Date(parts[0], parts[1] - 1, parts[2], 12)) === value;
}

function getActivities() {
  return activities;
}

function setActivities(entries) {
  activities = entries;
}

function activitiesOn(entries, date) {
  return entries.filter(item => item.start <= date && item.end >= date).map(item => Object.assign({}, TYPES.find(type => type.id === item.type), item));
}

// 日历一格一天，首尾补齐相邻月份的日期（淡灰色），这样整周是满的、
// 荧光笔高亮也能从一个月顺滑地连到下一个月。outside 表示不在当前月。
// 每天有几件什么事：{ 'YYYY-MM-DD': { total, types: { travel: n, ... } } }
// 件数取活动自带的 count（几笔账务 / 几局牌 / 几餐），没有 count 的按一件算；
// 区间型事件（旅行跨天）在覆盖的每一天各算一件。深浅因此表示"那天记了多少"，不是"有几类"。
function dayStats(entries) {
  const stats = {};
  (entries || []).forEach(entry => {
    if (!entry || !isFinite(Date.parse(entry.start)) || !isFinite(Date.parse(entry.end))) return;
    const quantity = Number(entry.count) > 0 ? Number(entry.count) : 1;
    let cursor = entry.start;
    let guard = 0;
    while (cursor <= entry.end && guard < 400) {
      const bucket = stats[cursor] || { total: 0, types: {} };
      bucket.total += quantity;
      bucket.types[entry.type] = (bucket.types[entry.type] || 0) + quantity;
      stats[cursor] = bucket;
      const parts = cursor.split('-').map(Number);
      const next = new Date(parts[0], parts[1] - 1, parts[2] + 1, 12);
      cursor = dateKey(next);
      guard += 1;
    }
  });
  return stats;
}

// 深浅分档：0 件 = 空格；1 件 = 1 档；2–3 件 = 2 档；4 件以上 = 3 档
function levelOf(count) {
  if (!count) return 0;
  if (count < 2) return 1;
  if (count < 4) return 2;
  return 3;
}

// 当天件数最多的类型；并列时按 TYPES 声明顺序取先出现的
function dominantType(types) {
  let best = '';
  let bestCount = 0;
  TYPES.forEach(type => {
    const count = (types || {})[type.id] || 0;
    if (count > bestCount) { best = type.id; bestCount = count; }
  });
  return best;
}

// 热力图格子：以周一为每列第一行，weeks 列 × 7 行，最后一列包含 endDate 那一周。
// typeFilter 为空 = 全部（按当天总件数着色）；给了类型 = 只数该类型的事件。
// 返回按列（周）分组，便于横向滚动的布局。
function heatCells(entries, endDate, weeks, typeFilter) {
  const total = Math.max(1, weeks || 1) * 7;
  if (!isFinite(Date.parse(endDate))) return { columns: [], from: '', to: '' };
  const endParts = endDate.split('-').map(Number);
  const end = new Date(endParts[0], endParts[1] - 1, endParts[2], 12);
  const endWeekday = (end.getDay() + 6) % 7;             // 周一=0
  const lastSunday = new Date(end.getFullYear(), end.getMonth(), end.getDate() + (6 - endWeekday), 12);
  const firstMonday = new Date(lastSunday.getFullYear(), lastSunday.getMonth(), lastSunday.getDate() - (total - 1), 12);
  const stats = dayStats(entries);
  const columns = [];
  for (let week = 0; week < (weeks || 1); week += 1) {
    const cells = [];
    for (let day = 0; day < 7; day += 1) {
      const date = new Date(firstMonday.getFullYear(), firstMonday.getMonth(), firstMonday.getDate() + week * 7 + day, 12);
      const key = dateKey(date);
      const future = key > endDate;
      const bucket = future ? null : stats[key];
      const count = bucket ? (typeFilter ? (bucket.types[typeFilter] || 0) : bucket.total) : 0;
      cells.push({
        key: key,
        future: future,
        count: count,
        level: levelOf(count),
        types: bucket ? Object.keys(bucket.types) : [],
        dominant: typeFilter || (bucket ? dominantType(bucket.types) : ''),
        today: key === dateKey(new Date())
      });
    }
    columns.push({ id: week, cells: cells });
  }
  return { columns: columns, from: dateKey(firstMonday), to: dateKey(lastSunday), monthLabels: monthLabelsOf(columns) };
}

// 每列首格所在月份变化时标一次月份名（跨月才出现，避免重复）
function monthLabelsOf(columns) {
  const labels = [];
  let last = '';
  columns.forEach((column, index) => {
    const month = column.cells[0].key.slice(0, 7);
    if (month !== last) { labels.push({ index: index, text: Number(month.slice(5, 7)) + '月' }); last = month; }
  });
  return labels;
}

function monthDays(year, month, selected, entries) {
  const stats = dayStats(entries);
  const days = [];
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  const today = dateKey(new Date());
  for (let index = 0; index < Math.ceil((offset + count) / 7) * 7; index++) {
    const dayOfMonth = index - offset + 1; // <=0 上月尾巴，1..count 本月，>count 次月前几天
    const date = new Date(year, month, dayOfMonth, 12);
    const key = dateKey(date);
    const outside = dayOfMonth < 1 || dayOfMonth > count;
    const bucket = stats[key];
    const marks = TYPES.filter(type => bucket && bucket.types[type.id]).map(type => ({
      id: type.id, icon: type.icon, name: type.name, count: bucket.types[type.id]
    }));
    // 荧光笔式高亮：前后连续的日子把圆角收掉，视觉上连成一条（跨月也连，因为补齐的是真实日期）
    const prevHas = !!(stats[dateKey(new Date(year, month, dayOfMonth - 1, 12))] || {}).total;
    const nextHas = !!(stats[dateKey(new Date(year, month, dayOfMonth + 1, 12))] || {}).total;
    const hl = prevHas && nextHas ? 'both' : prevHas ? 'left' : nextHas ? 'right' : 'none';
    days.push({
      key, number: date.getDate(), outside,
      today: key === today, selected: !outside && key === selected,
      types: marks.map(m => m.id), marks, hl, total: bucket ? bucket.total : 0
    });
  }
  return days;
}

// 区间内的热力图汇总：有记录的天数与事件总数（tab 选中某类型时只数该类型）
function heatSummary(entries, typeFilter, from, to) {
  const stats = dayStats(entries);
  let activeDays = 0;
  let events = 0;
  Object.keys(stats).forEach(key => {
    if (from && key < from) return;
    if (to && key > to) return;
    const count = typeFilter ? (stats[key].types[typeFilter] || 0) : stats[key].total;
    if (count > 0) { activeDays += 1; events += count; }
  });
  return { activeDays: activeDays, events: events };
}

function keyToDate(key) {
  const parts = key.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2], 12);
}

function shortLabel(date) {
  return (date.getMonth() + 1) + '月' + date.getDate() + '日';
}

// 周/月/年三种尺度的热力网格：每类活动一个独立板块（参考打卡趋势的样式）。
// 三种尺度都按天一格：周 7 格（带件数）、月 ~30 格（每 7 个换行）、年整年 ~365 格（密排小格）。
// 顶部日期控制对所有板块同时生效；纯展示，不含点击跳转。
// 翻页边界：不能翻到未来，最早回看到 400 天前。
function heatGrid(entries, scale, anchorKey, todayKey) {
  const stats = dayStats(entries);
  const today = keyToDate(validDate(todayKey) ? todayKey : dateKey(new Date()));
  let anchor = validDate(anchorKey) ? keyToDate(anchorKey) : today;
  if (anchor > today) anchor = today;
  const minDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 400, 12);
  let start = null;
  let end = null;
  let label = '';
  let nextDisabled = false;
  let prevDisabled = false;

  if (scale === 'week') {
    start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - (anchor.getDay() + 6) % 7, 12);
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 12);
    label = shortLabel(start) + ' – ' + shortLabel(end);
    nextDisabled = dateKey(end) >= dateKey(today);
    prevDisabled = dateKey(start) <= dateKey(minDate);
  } else if (scale === 'year') {
    start = new Date(anchor.getFullYear(), 0, 1, 12);
    end = new Date(anchor.getFullYear(), 11, 31, 12);
    label = anchor.getFullYear() + '年';
    nextDisabled = anchor.getFullYear() >= today.getFullYear();
    prevDisabled = dateKey(start) <= dateKey(minDate);
  } else {
    scale = 'month';
    start = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12);
    end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 12);
    label = anchor.getFullYear() + '年' + (anchor.getMonth() + 1) + '月';
    nextDisabled = dateKey(end) >= dateKey(today);
    prevDisabled = dateKey(start) <= dateKey(minDate);
  }

  // 每类一个板块：自己的统计（几天 · 几次）+ 按天一格的热力格
  const sections = TYPES.map(type => {
    let days = 0;
    let times = 0;
    const cells = [];
    for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
      const bucket = stats[dateKey(d)];
      const count = bucket ? (bucket.types[type.id] || 0) : 0;
      if (count > 0) days += 1;
      times += count;
      cells.push({ key: dateKey(d), count: count, level: levelOf(count) });
    }
    return { id: type.id, icon: type.icon, name: type.name, days: days, times: times, cells: cells };
  });

  // 顶部汇总按天算
  let activeDays = 0;
  let events = 0;
  for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
    const bucket = stats[dateKey(d)];
    if (bucket && bucket.total > 0) { activeDays += 1; events += bucket.total; }
  }

  return { label: label, sections: sections, summary: { activeDays: activeDays, events: events }, nextDisabled: nextDisabled, prevDisabled: prevDisabled, scale: scale };
}

function getProfile() {
  const profile = read(KEYS.profile, {});
  return { nickname: String(profile.nickname || '').slice(0, 20), bio: String(profile.bio || '').slice(0, 60), avatar: typeof profile.avatar === 'string' ? profile.avatar : '' };
}

function saveProfile(profile) {
  wx.setStorageSync(KEYS.profile, { nickname: String(profile.nickname || '').trim().slice(0, 20), bio: String(profile.bio || '').trim().slice(0, 60), avatar: profile.avatar || '' });
}

module.exports = {
  TYPES, dateKey, validDate, getActivities, setActivities, activitiesOn,
  dayStats, levelOf, dominantType, heatCells, heatSummary, heatGrid, monthDays, getProfile, saveProfile
};
