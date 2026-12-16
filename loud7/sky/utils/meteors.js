// 流星雨可见性计算。纯本地，零联网。
//
// 界面只回答一件事：**接下来哪一场值得在哪个晚上出门看。**
// 所以只做三件事：
//   1. 找下一次极大（按本地日期，含跨年滚动）
//   2. 那一夜辐射点最高时在本地天空的高度角——决定「看不看得到」
//   3. 用 高度角 × ZHR × 月光 估一个「大概能看到几颗」，并明确标成估算
//
// 不做的事：不画辐射点星图、不算流量曲线、不做逐时预报。
// 那些需要密集采样，收益远低于成本。
const Astronomy = require('../vendor/astronomy.min.js');
const data = require('../data/meteors.js');
const astro = require('./astro.js');

const rad = Math.PI / 180;

// 天文暮光之后（太阳 < -12°）流星才看得见
const DARK_SUN = -12;
// 扫一整夜，步长 30 分钟。扫满 24 小时而不是「傍晚到清晨」——
// 有的场辐射点在中天之后才升到最高，卡在 06:00 会把最佳时刻切掉。
const SCAN_STEP_H = 0.5;
const SCAN_FROM = 6;      // 当日 06:00
const SCAN_TO = 30;       // 次日 06:00（相对当日 00:00 的小时数）
// 辐射点擦着地平线时，它上方那几度正是暮光余晖，流星再亮也看不出来
const VISIBLE_MIN_ALT = 5;

// 某地某时，J2000 赤道坐标（度）转地平高度角。
// ra 传度、内部换算成小时——astronomy-engine 的 Horizon 要的是小时。
// 不做岁差修正：一年 0.36°，对「辐射点有没有在地平线上」这个判断没有影响。
function altitudeOf(raDeg, decDeg, lat, lon, at) {
  if (!astro.isValidCoord(lat, lon) || !at) return null;
  const obs = new Astronomy.Observer(lat, lon, 0);
  const t = Astronomy.MakeTime(at);
  return Astronomy.Horizon(t, obs, raDeg / 15, decDeg, 'normal').altitude;
}

// 某一天的暗夜采样点。**与流星无关，所以只算一次**给所有场复用。
function darkSamples(lat, lon, date) {
  const y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
  const out = [];
  for (let h = SCAN_FROM; h <= SCAN_TO; h += SCAN_STEP_H) {
    const t = new Date(y, m, d + Math.floor(h / 24), h % 24, 0, 0);
    const sun = astro.sunNow(lat, lon, t);
    if (sun && sun.altitude > DARK_SUN) continue;   // 暮光里看不到流星
    out.push(t);
  }
  return out;
}

// 月光干扰系数 0~1。两个因素相乘：月相越圆越亮，月亮越高越亮。
// 新月且月亮在地平线下 → 0，不打折扣。
function moonGlare(lat, lon, at) {
  const m = astro.moonNow(lat, lon, at);
  if (!m) return { factor: 0.35, illum: 0, label: '' };
  const ph = astro.moonPhase(at);
  const illum = ph.percent / 100;
  const alt = m.altitude === null ? -20 : m.altitude;
  const heightW = Math.max(0, Math.min(1, (alt + 6) / 36));
  return { factor: illum * heightW, illum: Math.round(ph.percent), label: ph.name };
}

// 极大夜里辐射点最高的那个暗夜时刻。
//
// **不要固定取某个钟点。** 辐射点高度不只由赤纬决定，时角同样关键：
// 天琴座赤纬 +34°，在赤纬 34° 的地方上中天时能到 90°，
// 但 4 月 22 点它已偏东 6 小时时角，实际只有 4°——
// 固定取 22:00 会把「本场最值得看的时刻」错判成「看不到」。
//
// 界面上显示的每个数字都来自这同一个时刻：时刻、高度角、月光、流量互相不打架。
function bestMoment(shower, lat, lon, samples) {
  let best = null;
  for (let i = 0; i < samples.length; i++) {
    const alt = altitudeOf(shower.ra, shower.dec, lat, lon, samples[i]);
    if (alt === null) continue;
    if (!best || alt > best.alt) best = { at: samples[i], alt: alt };
  }
  return best;
}

// 一次极大（含跨年滚动）对应的界面字段。samples 由调用方算好并传入。
function buildShower(shower, lat, lon, now, samples) {
  // 从今天起找该 shower 的下一次极大，最多往后看两个自然年，
  // 覆盖「今年那次已过、等明年」的情况。
  const y0 = now.getFullYear();
  let best = null;
  for (let y = y0; y <= y0 + 1; y++) {
    const peak = new Date(y, shower.m - 1, shower.d, 12, 0, 0);
    const days = Math.round((peak - now) / 86400000);
    if (days >= -1 && (!best || days < best.days)) best = { peak: peak, days: days, year: y };
  }
  if (!best) return null;

  const night = bestMoment(shower, lat, lon, samples);
  if (!night) return null;
  const alt = night.alt;
  const glare = moonGlare(lat, lon, night.at);

  // 可见流量估算（IMO 口径的简化版）：
  //   实际 ≈ ZHR × sin(辐射点高度角) × (1 − 0.75 × 月光系数)
  // 这只是**量级估算**，不是预报——真值受云、光污染、观测者经验影响很大。
  let rate = null;
  if (alt >= VISIBLE_MIN_ALT) {
    rate = shower.zhr * Math.sin(alt * rad) * (1 - 0.75 * glare.factor);
  }

  return {
    name: shower.n,
    code: shower.c,
    parent: shower.parent,
    note: shower.note,
    speed: shower.v,
    zhr: shower.zhr,
    peakDate: best.peak,
    peakText: (best.peak.getMonth() + 1) + '月' + best.peak.getDate() + '日',
    // 负数表示极大已过（还在活动期尾巴上）
    inDays: best.days,
    inDaysText: best.days < 0 ? '极大已过'
      : (best.days === 0 ? '就是今天' : best.days + ' 天后'),
    bestTimeText: astro.fmt(night.at) || '—',
    alt: alt,
    altText: alt >= VISIBLE_MIN_ALT ? '地平上 ' + Math.round(alt) + '°' : '贴地平线',
    visible: alt >= VISIBLE_MIN_ALT,
    rate: rate,
    rateText: rate === null ? '看不到'
      : '约 ' + (rate < 1 ? Math.round(rate * 10) / 10 : Math.round(rate)) + ' 颗/时',
    moon: glare.label + (glare.illum ? ' ' + glare.illum + '%' : ''),
    glare: glare.factor
  };
}

// 只算「极大日最靠近的 count 场」。第一步只按日期排序（纯算术，不碰天文库），
// 第二步才对选中的场跑暗夜采样与高度角——10 场全算一遍是白花时间。
function upcoming(lat, lon, now, count) {
  if (!astro.isValidCoord(lat, lon) || !now) return [];
  const d = now instanceof Date ? now : new Date();

  const picked = [];
  for (let i = 0; i < data.SHOWERS.length; i++) {
    const s = data.SHOWERS[i];
    const y0 = d.getFullYear();
    let soonest = null;
    for (let y = y0; y <= y0 + 1; y++) {
      const peak = new Date(y, s.m - 1, s.d, 12, 0, 0);
      const days = Math.round((peak - d) / 86400000);
      if (days >= -1 && (soonest === null || days < soonest.days)) {
        soonest = { days: days, peak: peak };
      }
    }
    if (soonest) picked.push({ shower: s, days: soonest.days, peak: soonest.peak });
  }
  picked.sort(function (a, b) { return a.days - b.days; });
  const top = count ? picked.slice(0, count) : picked;

  const out = [];
  let cache = null, cacheKey = null;
  top.forEach(function (p) {
    const key = p.peak.getFullYear() + '-' + p.peak.getMonth() + '-' + p.peak.getDate();
    if (key !== cacheKey) {
      cache = darkSamples(lat, lon, p.peak);
      cacheKey = key;
    }
    const s = buildShower(p.shower, lat, lon, d, cache);
    if (s) out.push(s);
  });
  return out;
}

// 页面用的整块数据
function view(lat, lon, now) {
  return {
    list: upcoming(lat, lon, now, 3),
    source: data.SOURCE
  };
}

module.exports = {
  SHOWERS: data.SHOWERS,
  SOURCE: data.SOURCE,
  DARK_SUN: DARK_SUN,
  VISIBLE_MIN_ALT: VISIBLE_MIN_ALT,
  altitudeOf: altitudeOf,
  darkSamples: darkSamples,
  moonGlare: moonGlare,
  bestMoment: bestMoment,
  upcoming: upcoming,
  view: view
};
