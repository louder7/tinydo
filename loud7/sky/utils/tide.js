// 潮汐计算核心：调和常数本地重构，无网络请求，断网可用。
//
// 分潮常数：sky/data/tide_stations.js（由 tests/sky/build_tide_stations.js 生成，
// 来源 TICON-4，CC BY 4.0）。计算引擎：sky/vendor/tide-engine.min.js
// （@slackwater/engine，MIT）。两者都不得手改，见 sky/vendor/TIDE_VERSION。
//
// 口径约定（不可随意更改）：
// - 常数以平均海面（MSL）为零，潮高显示为「约 X 米（相对平均海面）」。
// - 引擎全部按 UTC 求值，本模块统一传入设备本地时区的日历日。
// - 全日潮站（北部湾）一天可只有一次高潮，半日潮站一天两次或四次，
//   都不是错误；相邻同向极值间隔 >3 小时即真实极值。
const ENGINE = require('../vendor/tide-engine.min.js');
const { STATIONS, SOURCE_NOTE } = require('../data/tide_stations.js');
const isValidCoord = require('./astro.js').isValidCoord;

// 距最近站点超过该距离（公里）时不再展示潮汐内容。
const MATCH_RADIUS_KM = 200;
const DATUM_NOTE = '潮高为约值，相对平均海面';

// 预报器按站点缓存：分潮求天文角的开销集中在首次构建。
const predictors = {};

function predictor(station) {
  if (!predictors[station.id]) {
    const cons = station.cons.map(function (c) {
      return { name: c[0], amplitude: c[1], phase: c[2] };
    });
    predictors[station.id] = ENGINE.createTidePredictor(cons);
  }
  return predictors[station.id];
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// 最近站点匹配。超距时返回 matched:false，由界面提示手动考量，
// 不得静默展示一个很远的站的潮汐。
function nearest(lat, lon) {
  if (!isValidCoord(lat, lon)) {
    return { matched: false, reason: 'invalid', distanceKm: null, station: null };
  }
  let best = null, bestD = Infinity;
  for (let i = 0; i < STATIONS.length; i++) {
    const s = STATIONS[i];
    const d = distanceKm(lat, lon, s.lat, s.lon);
    if (d < bestD) { bestD = d; best = s; }
  }
  const matched = bestD <= MATCH_RADIUS_KM;
  return {
    matched: matched,
    reason: matched ? 'ok' : 'tooFar',
    distanceKm: Math.round(bestD),
    station: matched ? best : null
  };
}

// 把极值序列按本地日历日分组（引擎按 UTC 求值，本地日界由设备时区决定）。
function groupByLocalDay(extremes, origin) {
  const days = {};
  for (const e of extremes) {
    const key = Math.floor((e.time.getTime() - origin) / 86400000);
    (days[key] = days[key] || []).push(e);
  }
  return days;
}

// 一天的潮汐概况：高低潮、潮差、大潮/小潮/平潮、逐半小时曲线。
// 任何异常（找不到极值等）返回 null，由界面降级，不显示 Invalid。
function day(station, date) {
  if (!station || !isValidCoord(station.lat, station.lon)) return null;
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(start.getTime() + 86400000);
  try {
    const p = predictor(station);
    // 前后各 7 天用于判定大潮/小潮（月相周期约 14.77 天）。
    const winExt = p.getExtremesPrediction({
      start: new Date(start.getTime() - 7 * 86400000),
      end: new Date(end.getTime() + 7 * 86400000)
    });
    const dayExt = p.getExtremesPrediction({ start: start, end: end });
    const extremes = dayExt.map(function (e) {
      return { t: e.time, h: Math.round(e.level * 100) / 100, high: !!e.high };
    });
    if (!extremes.length) return { extremes: [], range: null, cls: '平潮', series: [] };

    const highs = extremes.filter(function (e) { return e.high; }).map(function (e) { return e.h; });
    const lows = extremes.filter(function (e) { return !e.high; }).map(function (e) { return e.h; });
    const range = highs.length && lows.length
      ? Math.round((Math.max.apply(null, highs) - Math.min.apply(null, lows)) * 100) / 100
      : null;

    // 大潮/小潮：当日潮差在 ±7 天窗口内的分位。窗口同潮差视为平潮。
    let cls = '平潮';
    if (range !== null) {
      const days = groupByLocalDay(winExt, start.getTime() - 7 * 86400000);
      const ranges = Object.keys(days).map(function (k) {
        const hs = days[k].filter(function (e) { return e.high; }).map(function (e) { return e.level; });
        const ls = days[k].filter(function (e) { return !e.high; }).map(function (e) { return e.level; });
        if (!hs.length || !ls.length) return null;
        return Math.max.apply(null, hs) - Math.min.apply(null, ls);
      }).filter(function (r) { return r !== null; });
      if (ranges.length > 1) {
        const mn = Math.min.apply(null, ranges), mx = Math.max.apply(null, ranges);
        if (mx - mn > 0.01) {
          const pct = (range - mn) / (mx - mn);
          cls = pct >= 0.66 ? '大潮' : (pct <= 0.33 ? '小潮' : '平潮');
        }
      }
    }

    const series = p.getTimelinePrediction({ start: start, end: end, timeFidelity: 1800 })
      .map(function (pt) {
        return { t: pt.time, h: Math.round(pt.level * 100) / 100 };
      });
    return { extremes: extremes, range: range, cls: cls, series: series };
  } catch (e) {
    return null;
  }
}

module.exports = {
  MATCH_RADIUS_KM: MATCH_RADIUS_KM,
  DATUM_NOTE: DATUM_NOTE,
  SOURCE_NOTE: SOURCE_NOTE,
  stationCount: STATIONS.length,
  stations: STATIONS,
  nearest: nearest,
  day: day,
  distanceKm: distanceKm
};
