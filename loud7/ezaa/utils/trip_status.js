// 由行程的出发/结束日期推导旅行状态，供行程首页与旅行列表共用。
// 返回 null 表示还没设置出发日期，不显示状态。
const DAY_MS = 24 * 60 * 60 * 1000;
const STATUS_EMOJI = { upcoming: '⏳', active: '🎒', ended: '🏁' };

function toDate(dateText) {
  return new Date(`${dateText}T00:00:00`);
}

function tripStatus(itinerary, todayText) {
  const start = String((itinerary && itinerary.startLocal) || '').slice(0, 10);
  const end = String((itinerary && itinerary.endLocal) || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  const startDate = toDate(start);
  const endDate = toDate(/^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start ? end : start);
  const today = toDate(todayText);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || Number.isNaN(today.getTime())) return null;
  if (today < startDate) {
    const days = Math.round((startDate - today) / DAY_MS);
    return { key: 'upcoming', emoji: STATUS_EMOJI.upcoming, text: days === 1 ? '明天出发' : `还有 ${days} 天出发` };
  }
  if (today <= endDate) {
    const dayNo = Math.round((today - startDate) / DAY_MS) + 1;
    return { key: 'active', emoji: STATUS_EMOJI.active, text: `进行中 · 第 ${dayNo} 天` };
  }
  return { key: 'ended', emoji: STATUS_EMOJI.ended, text: '已结束' };
}

module.exports = { tripStatus };
