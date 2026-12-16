// 火烧云（夜光云，noctilucent clouds）可见性判断。纯本地，零联网。
//
// 夜光云在日落后 1~3 小时、太阳高度角落到 **-6° ~ -13°** 这一段最容易看见：
// 再早天空太亮（云本身是被阳光照亮的），再晚暮光退尽它也散掉了。
// 这个窗口叫「暮光拱」（twilight arch），是纯天文量，用 searchSun 直接解出来。
//
// 还要满足的条件：
//   · 纬度 —— 夜光云基本只在中高纬出现（核心 50°~72°N），低纬极少
//   · 季节 —— 主要 5~8 月，峰值在 6~7 月
//   · 月光 —— 亮月会把极淡的夜光云冲掉
//
// 云量（v3 补充）：已经接了 `sky-weather` 云函数转发 Open-Meteo，
// 坐标四舍五入到 0.1° 再发出去，云函数不建表不存储。
// **但评分逻辑留在本模块**，因为这里是纯函数——离线可测、端上与云端共用一份，
// 不会出现「云端算一套、端上算另一套」。断网时云量拿不到，
// 卡片就退回到纯天文条件，并明说「云量未获取」，**不用假数据糊过去**。
const astro = require('./astro.js');

// 暮光拱：太阳高度角的下限与上限
const ARCH_LOW = -6;    // 民用暮光始，天还亮着
const ARCH_HIGH = -13;  // 再暗就散掉了

// 纬度带
const LAT_CORE = 50;    // 核心区，常见
const LAT_EDGE = 45;    // 边缘，偶尔见到

// 季节：月序号
const SEASON_CORE = [6, 7];       // 6~7 月
const SEASON_OK = [5, 8];         // 5 月与 8 月边缘

function judge(lat) {
  if (!astro.isValidCoord(lat, 0) || lat < 0) return { ok: false, key: 'lat', text: '低纬少见' };
  if (lat >= LAT_CORE) return { ok: true, key: 'core', text: '中高纬' };
  if (lat >= LAT_EDGE) return { ok: true, key: 'edge', text: '偏高纬' };
  return { ok: false, key: 'lat', text: '低纬少见' };
}

function seasonOf(month) {
  if (SEASON_CORE.indexOf(month) >= 0) return { ok: true, key: 'core', text: '当季' };
  if (SEASON_OK.indexOf(month) >= 0) return { ok: true, key: 'edge', text: '边缘季节' };
  return { ok: false, key: 'season', text: '非当季' };
}

// 月光干扰分档。亮度 = 照亮率 × 高度角权重，同 meteors.js 的算法。
function glareOf(lat, lon, at) {
  const m = astro.moonNow(lat, lon, at);
  if (!m) return { label: '未知', bad: false };
  const ph = astro.moonPhase(at);
  const alt = m.altitude === null ? -20 : m.altitude;
  const heightW = Math.max(0, Math.min(1, (alt + 6) / 36));
  const f = (ph.percent / 100) * heightW;
  if (f < 0.1) return { label: '几乎无影响', bad: false, illum: ph.percent };
  if (f < 0.35) return { label: '有点影响', bad: false, illum: ph.percent };
  if (f < 0.7) return { label: '影响较大', bad: true, illum: ph.percent };
  return { label: '基本看不了', bad: true, illum: ph.percent };
}

// 云量分档。cover 是 0~100 的总云量百分比。
// 阈值按「肉眼能不能看见夜光云」定的：20% 以下天空基本干净，
// 50% 以下还能透出高处，80% 以上基本没戏。
function gradeCloud(cover) {
  if (typeof cover !== 'number' || !isFinite(cover)) {
    return { key: 'unknown', text: '云量未获取' };
  }
  if (cover <= 20) return { key: 'clear', text: '晴' };
  if (cover <= 50) return { key: 'fair', text: '少云' };
  if (cover <= 80) return { key: 'cloudy', text: '多云' };
  return { key: 'overcast', text: '阴' };
}

// 取窗口时段内的平均云量。
// Open-Meteo 给的是逐小时值（当地时间字符串），窗口是若干个整点/半点，
// 落在窗口内的样本取平均。窗口跨午夜时把「次日 00:00 之后」的样本也算进来。
function coverInWindow(hourly, startText, endText) {
  if (!hourly || !Array.isArray(hourly.time) || !Array.isArray(hourly.cover)) return null;
  if (!startText || !endText || startText === '—') return null;
  const toHM = function (t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); };
  const s0 = toHM(startText), e0 = toHM(endText);
  const span = (e0 - s0 + 1440) % 1440 || 1440;
  let sum = 0, n = 0;
  for (let i = 0; i < hourly.time.length; i++) {
    const t = hourly.time[i];
    if (typeof t !== 'string' || t.length < 16) continue;
    const hm = Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16));
    // 相对窗口起点的分钟数，跨午夜会落到负数，加一天对齐
    let rel = hm - s0;
    if (rel < 0) rel += 1440;
    if (rel <= span) { sum += hourly.cover[i]; n++; }
  }
  return n ? Math.round(sum / n) : null;
}

// 把云量并进天文结论。三道关：天文条件 → 月光 → 云量。
// 云量只能**降级**不能升级：亮月 + 晴朗也只是「时机合适，需运气」，
// 不该被升成「今晚有窗口」——那会让用户白跑一趟。
function withCloud(base, hourly) {
  if (!base || !base.on) return base;
  const cover = coverInWindow(hourly, base.windowStart, base.windowEnd);
  const cloud = gradeCloud(cover);
  const out = Object.assign({}, base, {
    cloudCover: cover,
    cloudKey: cloud.key,
    cloudText: cover === null ? '云量未获取' : cloud.text + '（云量 ' + cover + '%）'
  });

  if (cloud.key === 'unknown' || base.tone === 'no') {
    out.cloudText = cover === null ? '云量未获取（离线或未联网）' : out.cloudText;
    return out;
  }
  if (cloud.key === 'clear' || cloud.key === 'fair') return out;   // 不升级也不降级

  // 云多：从 good 降到 weak，从 weak 降到 no
  if (base.tone === 'good') {
    out.tone = 'weak';
    out.title = '天文条件合适，但云太多';
  } else if (base.tone === 'weak') {
    out.tone = 'no';
    out.title = '天文条件勉强，云也不配合';
  }
  return out;
}

// ---- 晚霞/朝霞质量指数（sunsetbot.top）----
//
// 注意它和夜光云**是两种不同的东西**：
//   · 火烧云（晚霞/朝霞）：日落那一刻、云被斜射阳光染色，**全国都能看**
//   · 夜光云：日落后 1~3 小时、极高层的冰晶被照亮，**只在中高纬**
// 所以卡上两者分行、各标各的名，不混为一谈。
//
// 指数是「数字+中文」拼在一个字段里（"0.4（中等烧）"），这里拆开。
// 分级用他们自己 /map 页上公开的那套刻度，不自创。
function parseGlow(text) {
  if (typeof text !== 'string' || !text) return null;
  const m = text.match(/\s*(-?[\d.]+)/);
  if (!m) return null;
  const value = Number(m[1]);
  if (!isFinite(value)) return null;
  const label = (text.match(/[（(]([^）)]+)[）)]/) || [])[1] || '';
  return { value: value, label: label, raw: text };
}

// 晚霞指数分档。断点取自 sunsetbot.top/map 上公开的说明。
const GLOW_BANDS = [
  { max: 0.05, key: 'none', text: '不烧' },
  { max: 0.2, key: 'faint', text: '微微烧' },
  { max: 0.4, key: 'small', text: '小烧' },
  { max: 0.6, key: 'mid', text: '中等烧，值得看' },
  { max: 1.0, key: 'big', text: '大烧' },
  { max: 2.0, key: 'great', text: '优质大烧' },
  { max: Infinity, key: 'peak', text: '世纪大烧' }
];

function gradeGlow(g) {
  if (!g) return { key: 'unknown', text: '晚霞指数未获取' };
  for (let i = 0; i < GLOW_BANDS.length; i++) {
    if (g.value < GLOW_BANDS[i].max) return GLOW_BANDS[i];
  }
  return GLOW_BANDS[GLOW_BANDS.length - 1];
}

// 大气通透度同理："0.07（高级水晶）" → { value: 0.07, label: '高级水晶' }
function parseAod(text) { return parseGlow(text); }

// 把晚霞指数并进结论。
//
// 优先级：晚霞指数 > 云量。理由是这个指数**本来就是为火烧云做的**——
// 它的说明里写明综合了云量、云底高度、层次遮挡、气溶胶光学厚度，
// 比「云量百分比」这个代理指标准得多。云量退居为补充信息。
//
// 仍然**只能降级不能升级**：天文条件（低纬/非当季/极昼/极夜）说不行就不行。
function withGlow(base, glowText, aodText) {
  if (!base || !base.on) return base;
  const g = parseGlow(glowText);
  const aod = parseAod(aodText);
  const grade = gradeGlow(g);
  const out = Object.assign({}, base, {
    glowValue: g ? g.value : null,
    glowKey: grade.key,
    glowText: g ? (grade.text + '（' + g.value.toFixed(2) + '）') : '晚霞指数未获取',
    aodText: aod ? (aod.label || aod.value.toFixed(2)) : ''
  });

  if (grade.key === 'unknown' || base.tone === 'no') return out;
  // 晚霞指数与夜光云是两回事，**不改夜光云的结论**，只加一行信息。
  // 唯一会改的是「云太多」这类措辞——指数权威时优先用它。
  if (grade.key === 'none') {
    out.tone = base.tone === 'good' ? 'weak' : out.tone;
    out.title = out.tone === 'weak' ? '天文条件合适，但预报无火烧云' : out.title;
  }
  return out;
}

// 界面会无条件渲染所有字段，所以**每个返回分支都必须给全**。
// 少给一个，WXML 上就是空白或字面量 undefined。
// 这里先打好一份空底，各分支只覆盖自己那几个字段——
// 早退分支曾经只返回 {on,title}，结果界面直接空掉。
function blank(over) {
  return Object.assign({
    on: false, key: '', tone: 'no', title: '', sub: '',
    archStart: null, archEnd: null,
    windowText: '—', dir: '', dirText: '—',
    latText: '', seasonText: '', moonText: '—', cloudText: '—',
    // 云量（Open-Meteo，联网才填，见 withCloud）
    cloudCover: null, cloudKey: 'unknown', cloudText: '—',
    // 晚霞指数（sunsetbot.top，见 withGlow）——与夜光云是两种现象，分开显示
    glowValue: null, glowKey: 'unknown', glowText: '晚霞指数未获取', aodText: '',
    // 窗口起止的原始时刻，withCloud 取样时要按小时对齐
    windowStart: '', windowEnd: ''
  }, over || {});
}

// 今晚的完整判断
function tonight(lat, lon, now) {
  const d = now instanceof Date ? now : new Date();
  if (!astro.isValidCoord(lat, lon)) {
    return blank({ key: 'invalid', title: '无有效位置' });
  }
  const noon = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
  const latJ = judge(Math.abs(lat));
  const season = seasonOf(d.getMonth() + 1);

  // 暮光拱的**充分条件是太阳能降到 -13°**。两种情况会缺：
  //   · 极昼：太阳整晚都在地平线以上，一个高度角都到不了
  //   ·  shoulder season（高纬春秋）：太阳最低只到 -6°~-13° 之间，
  //     过了 -6° 就开始回升，-13° 永远够不着
  // 极夜**不算**：太阳整天在地平线下，照样会经过 -6°→-13°，暮光拱是存在的。
  //
  // 原来用「日落时间为 null 就算极昼」判断，结果把六月报成极夜——
  // 极昼极夜都是日出日落都为空，靠日落区分不了。
  const ext = astro.sunExtents(lat, lon, noon);
  const maxAlt = ext ? ext.maxAltitude : null;
  const archEnd = astro.searchSun(lat, lon, noon, -1, ARCH_HIGH);
  if (archEnd === null) {
    const polarDay = maxAlt !== null && maxAlt > 0;
    return blank({
      key: 'polar',
      title: polarDay ? '极昼，无暮光拱' : '今夜晚光拱不完整',
      latText: latJ.text,
      seasonText: season.text,
      sub: polarDay
        ? '极昼太阳整晚不落，没有暮光余晖，夜光云无从显现'
        : '太阳最低只降到 ' + (maxAlt === null ? '—' : Math.round(maxAlt) + '°') +
          '，暮光没走到 -13°，这一段看不出来'
    });
  }
  // 起点：太阳降到 -6° 的时刻。
  // 找不到（深极夜一带，太阳整天都在 -6° 以下，从不回升到 -6° 以上再下降）
  // 就不是「某个时刻开始」，而是**整段暗夜都算**——这时给一个人造的时间点
  // （早前用 12:00 兜底）是在骗人，界面上会显示成「12:00 – 20:49」。
  const archStart = astro.searchSun(lat, lon, noon, -1, ARCH_LOW);
  const allDay = archStart === null;

  // 观赏方向：夜光云出现在太阳方位的那一侧，日落后在西北
  const mid = allDay ? archEnd : new Date((archStart.getTime() + archEnd.getTime()) / 2);
  const sun = astro.sunNow(lat, lon, mid);
  const dir = sun ? astro.compassText(sun.azimuth) : '';
  const glare = glareOf(lat, lon, mid);

  // 综合结论。三个条件里缺一个就降级，但都要说清缺哪个——
  // 含糊的「概率中等」没有信息量。
  let key, title, tone;
  if (!latJ.ok) { key = 'lat'; title = '纬度偏低'; tone = 'no'; }
  else if (!season.ok) { key = 'season'; title = '不在当季'; tone = 'no'; }
  else if (glare.bad) { key = 'moon'; title = '今晚有亮月'; tone = 'weak'; }
  else if (latJ.key === 'edge' || season.key === 'edge') { key = 'edge'; title = '时机合适，需运气'; tone = 'ok'; }
  else { key = 'best'; title = '今晚有窗口'; tone = 'good'; }

  return blank({
    on: true,
    key: key,
    tone: tone,
    title: title,
    // 窗口时段
    windowText: allDay ? '整段暗夜' : astro.fmt(archStart) + ' – ' + astro.fmt(archEnd),
    windowStart: allDay ? '' : (astro.fmt(archStart) || ''),
    windowEnd: astro.fmt(archEnd) || '',
    archStart: archStart,
    archEnd: archEnd,
    // 观赏方向：太阳方位 + 文字
    dir: dir,
    dirText: sun ? '朝' + dir + '方向找' : '朝太阳落下的方向找',
    latText: latJ.text,
    seasonText: season.text,
    moonText: glare.label + (glare.illum !== undefined ? '（照亮 ' + glare.illum + '%）' : ''),
    // 云量的实话：默认就是没联网。与 withCloud 降级后的说法保持一致，
    // 免得「刚打开时」和「联网失败后」两张脸。
    cloudText: '云量未获取（离线或未联网）'
  });
}

module.exports = {
  ARCH_LOW: ARCH_LOW,
  ARCH_HIGH: ARCH_HIGH,
  judge: judge,
  seasonOf: seasonOf,
  glareOf: glareOf,
  tonight: tonight,
  gradeCloud: gradeCloud,
  coverInWindow: coverInWindow,
  withCloud: withCloud,
  parseGlow: parseGlow,
  parseAod: parseAod,
  gradeGlow: gradeGlow,
  withGlow: withGlow,
  GLOW_BANDS: GLOW_BANDS
};
