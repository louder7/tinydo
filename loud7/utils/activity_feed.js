const life = require('./life');
const { callFunction } = require('./cloud_db');

// 日历/热力图只读查询：直接走云函数，不引用 mahjong/、food/ 分包。
// 共享层引用分包代码在分包后会运行时失败，所以这些薄封装留在主包。
function getMahjongGame(gameId) {
  return callFunction('mahjong-join-table', { action: 'get', gameId: gameId }).then(function (res) {
    var r = res && res.result;
    if (!r || !r.ok) throw new Error((r && r.error) || '加载牌桌失败');
    return r.game;
  });
}

function listMealDays(from, to) {
  var tzOffset;
  try { tzOffset = -new Date().getTimezoneOffset(); } catch (e) { tzOffset = 480; }
  return callFunction('food-list', { mode: 'days', from: from, to: to, tzOffset: tzOffset }).then(function (res) {
    var r = res && res.result;
    if (!r || !r.ok) throw new Error((r && r.message) || '读取失败');
    return r.days || [];
  }).catch(function (err) {
    // 集合尚未创建（一条都没记过）= 空列表，不是加载失败
    if (err && (err.errCode === -502005 || /not exist/i.test(String(err.errMsg || err.message || '')))) return [];
    throw err;
  });
}

// 热力图/日历一次回看的数据窗口：53 周 = 371 天
const HEATMAP_DAYS = 371;

function timestampDay(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : life.dateKey(date);
}

function countByDay(records) {
  const counts = {};
  records.forEach(record => {
    const day = timestampDay(record.createdAt);
    if (day) counts[day] = (counts[day] || 0) + 1;
  });
  return counts;
}

function buildActivities(trips, games, meals) {
  const entries = [];
  trips.forEach(trip => {
    const id = trip._id;
    if (!id) return;
    const name = trip.name || '旅行';
    const url = '/ezaa/pages/trip_detail/trip_detail?tripId=' + encodeURIComponent(id);
    const itinerary = trip.itinerary || {};
    const start = String(itinerary.startLocal || '').slice(0, 10);
    const end = String(itinerary.endLocal || '').slice(0, 10);
    if (life.validDate(start)) {
      entries.push({ id: 'travel:' + id + ':itinerary', type: 'travel', name, start, end: life.validDate(end) && end >= start ? end : start, note: '旅行行程' + (itinerary.destination ? ' · ' + itinerary.destination : ''), url });
    } else {
      const dates = [...new Set((itinerary.days || []).map(day => day.date).filter(life.validDate))];
      dates.forEach(day => entries.push({ id: 'travel:' + id + ':itinerary:' + day, type: 'travel', name, start: day, end: day, note: '旅行行程', url }));
    }
    const counts = countByDay((trip.expenses || []).filter(record => (record.status || 'active') === 'active'));
    Object.keys(counts).forEach(day => entries.push({ id: 'travel:' + id + ':ledger:' + day, type: 'travel', kind: 'ledger', count: counts[day], name, start: day, end: day, note: '记录了 ' + counts[day] + ' 笔账务', url }));
    const created = timestampDay(trip.createdAt);
    if (created) entries.push({ id: 'travel:' + id + ':created', type: 'travel', name, start: created, end: created, note: '创建旅行', url });
  });
  games.forEach(game => {
    if (!game.canEdit && !game.isMember) return; // Spectating is not playing.
    const id = game._id;
    if (!id) return;
    const name = game.name || '捉鸡计分';
    const url = '/mahjong/pages/table/table?gameId=' + encodeURIComponent(id);
    const counts = countByDay((game.rounds || []).filter(round => !round.revoked && !round.system));
    Object.keys(counts).forEach(day => entries.push({ id: 'mahjong:' + id + ':' + day, type: 'mahjong', kind: 'rounds', count: counts[day], name, start: day, end: day, note: '打了 ' + counts[day] + ' 局麻将', url }));
    const created = timestampDay(game.createdAt);
    if (game.canEdit && created && !counts[created]) entries.push({ id: 'mahjong:' + id + ':created', type: 'mahjong', name, start: created, end: created, note: '开了一桌，尚无有效记局', url });
  });
  // 卡路里记录：服务端已按天聚合成一条只读活动（软删记录由 food-list 排除）。
  (meals || []).forEach(day => {
    if (!day || !day.date) return;
    entries.push({
      id: 'food:meals:' + day.date,
      type: 'food',
      kind: 'meals',
      count: day.count,
      kcal: day.kcal,
      name: '卡路里记录',
      start: day.date,
      end: day.date,
      note: '记录了 ' + day.count + ' 餐 · ' + day.kcal + ' kcal',
      url: '/food/pages/history/history?date=' + day.date
    });
  });
  return entries.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

async function loadActivities() {
  const travelPromise = callFunction('ezaa-trip-service', { action: 'list' }).then(response => {
    const result = response && response.result;
    if (!result || !result.ok || !Array.isArray(result.data)) throw new Error('旅行暂未同步');
    return result.data;
  });
  const gamesPromise = Promise.resolve().then(async () => {
    // The existing tool retains up to ten table IDs. Read those IDs only;
    // authoritative dates/rounds and membership still come from the server.
    const saved = wx.getStorageSync('mj_my_games') || [];
    if (!Array.isArray(saved)) throw new Error('牌桌列表读取失败');
    const ids = [...new Set(saved.filter(game => game && game.gameId).map(game => game.gameId))];
    const results = await Promise.allSettled(ids.map(id => getMahjongGame(id).then(game => Object.assign({}, game, { _id: id }))));
    return { games: results.filter(result => result.status === 'fulfilled').map(result => result.value), failed: results.filter(result => result.status === 'rejected').length };
  });
  // 一次取回 53 周（一年）的饮食按天聚合：客户端直读受小程序端 limit 20 限制，只能走云函数。
  const today = life.dateKey(new Date());
  const windowFrom = life.dateKey(new Date(Date.now() - (HEATMAP_DAYS - 1) * 86400000));
  const mealsPromise = listMealDays(windowFrom, today);
  const results = await Promise.allSettled([travelPromise, gamesPromise, mealsPromise]);
  const warnings = [];
  const trips = results[0].status === 'fulfilled' ? results[0].value : [];
  const games = results[1].status === 'fulfilled' ? results[1].value.games : [];
  const meals = results[2].status === 'fulfilled' ? results[2].value : [];
  if (results[0].status === 'rejected') warnings.push('旅行暂未同步');
  if (results[1].status === 'rejected' || results[1].value.failed) warnings.push('部分牌桌暂未同步');
  if (results[2].status === 'rejected') warnings.push('饮食记录暂未同步');
  return {
    entries: buildActivities(trips, games, meals),
    warnings,
    range: { from: windowFrom, to: today, weeks: HEATMAP_DAYS / 7 }
  };
}

module.exports = { buildActivities, loadActivities };
