// 天象计算核心：日出日落、暮光分段、月相月行。
// 全部为本地天文计算，不发起任何网络请求，断网可用。
//
// 依赖 sky/vendor/astronomy.min.js（astronomy-engine 2.1.19, MIT, Don Cross）。
// 该库基于 VSOP87 与 NOVAS C 3.1，精度 ±1 角分。不得改写或替换其算法。
const Astronomy = require('../vendor/astronomy.min.js');

// PRD D3 固定的分段定义，改动即为破坏性变更。
const SUN_LIMB = -0.833;   // 日出日落：太阳上边缘与地平线相交
const GOLDEN = 6;          // 黄金时刻：+6°
const BLUE_LOWER = -4;     // 蓝调区间的浅端：-4°
const CIVIL = -6;          // 民用暮光：-6°
const NAUTICAL = -12;      // 航海暮光：-12°
const ASTRONOMICAL = -18;  // 天文暮光：-18°

// 月亮可见判定所用的地平高度角。
// astronomy-engine 的 SearchRiseSet 用「蒙气差 + 月球半径」折算到月心，
// 等效阈值约 -0.225°（全球取样实测 -0.2254~-0.2248，离海平面与纬度无关）。
// 可见时长必须用同一阈值，否则与页面显示的月出月落对不上。
// 注意它与 moonNow().aboveHorizon 用的 0° 不同：后者是纯几何地平，
// 只回答「此刻月亮在不在视野里」，不参与时长统计。
const MOON_HORIZON = -0.225;

// 月相名称。索引对应月相黄经度数区间，为便于理解的八分法。
// 八分法是科普近似：正统历法（如《中国天文年历》）只发布朔、上弦、望、下弦
// 四个精确时刻，其余六档没有官方的精确定义，因此这里不宣称精确、只作日常参考。
// 盈亏以新月→满月为「盈」，满月→新月为「亏」。
const PHASE_NAMES = [
  { min: 0, max: 22.5, name: '新月', note: '朔' },
  { min: 22.5, max: 67.5, name: '蛾眉月', note: '' },
  { min: 67.5, max: 112.5, name: '上弦月', note: '上弦' },
  { min: 112.5, max: 157.5, name: '盈凸月', note: '' },
  { min: 157.5, max: 202.5, name: '满月', note: '望' },
  { min: 202.5, max: 247.5, name: '亏凸月', note: '' },
  { min: 247.5, max: 292.5, name: '下弦月', note: '下弦' },
  { min: 292.5, max: 337.5, name: '残月', note: '' },
  { min: 337.5, max: 360.1, name: '新月', note: '朔' }
];

const COMPASS = ['正北', '东北偏北', '东北', '东北偏东', '正东', '东南偏东', '东南', '东南偏南',
  '正南', '西南偏南', '西南', '西南偏西', '正西', '西北偏西', '西北', '西北偏北'];

function isValidCoord(lat, lon) {
  return typeof lat === 'number' && typeof lon === 'number' &&
    Number.isFinite(lat) && Number.isFinite(lon) &&
    lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

// astronomy-engine 返回 AstroTime 包装对象（{date, ut, tt}），
// 统一在此转成原生 Date，调用方不必感知包装层。
function toDate(t) {
  if (!t) return null;
  if (t instanceof Date) return t;
  if (t.date instanceof Date) return t.date;
  return null;
}

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

// 统一格式化为 HH:mm。极昼极夜时返回 null，由调用方输出文字说明。
function fmt(t) {
  const date = toDate(t);
  if (!date) return null;
  return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
}

// 相对「今天」的格式化为 HH:mm，跨日时加「次日」前缀。
// 月出月落用 SearchRiseSet 从当天 00:00 起搜 2 天，事件完全可能落到次日
// （实测 357 个收录城市全年各有约 8465 次），而 HH:mm 会把「次日 00:19」
// 显示成「00:19」，用户会以为已经过去。太阳各时段不跨日，故仍用 fmt。
function fmtDay(t, refDate) {
  const date = toDate(t);
  if (!date) return null;
  const ref = toDate(refDate) || new Date();
  const day0 = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const day1 = new Date(day0.getTime() + 86400000);
  // 用「是否早于次日零点」判断，而不是除以 86400000：
  // 夏令时切换时一天不等于 24 小时，除法会算出 0.958 天这类荒值。
  const hhmm = fmt(date);
  if (date >= day0 && date < day1) return hhmm;
  return '次日 ' + hhmm;
}

// 搜索太阳到达指定高度角的时刻。direction=+1 上升，-1 下降。
// 从当天 00:00 起搜，跨到次日；limitDays 控制搜索天数以覆盖极昼极夜。
function searchSun(lat, lon, date, direction, altitude) {
  if (!isValidCoord(lat, lon)) return null;
  let start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  if (direction < 0) start = new Date(start.getTime() + 12 * 3600 * 1000);
  const obs = new Astronomy.Observer(lat, lon, 0);
  try {
    return toDate(Astronomy.SearchAltitude(
      Astronomy.Body.Sun, obs, direction, Astronomy.MakeTime(start), 2, altitude));
  } catch (e) {
    return null;
  }
}

function sunAltitude(lat, lon, date) {
  const obs = new Astronomy.Observer(lat, lon, 0);
  const eq = Astronomy.Equator(Astronomy.Body.Sun, Astronomy.MakeTime(date), obs, true, true);
  return Astronomy.Horizon(Astronomy.MakeTime(date), obs, eq.ra, eq.dec, 'normal').altitude;
}

// 今日全部太阳时段。缺失项为 null（极昼/极夜的真实结果，不是错误）。
// 命名约定：*Dawn 为太阳上升方向（天亮），*Dusk 为太阳下降方向（天黑）。
function dayPeriods(lat, lon, date) {
  if (!isValidCoord(lat, lon)) return null;
  const sunrise = searchSun(lat, lon, date, +1, SUN_LIMB);
  const sunset = searchSun(lat, lon, date, -1, SUN_LIMB);
  const civilDawn = searchSun(lat, lon, date, +1, CIVIL);
  const civilDusk = searchSun(lat, lon, date, -1, CIVIL);
  return {
    sunrise: sunrise,
    sunset: sunset,
    goldenDawn: searchSun(lat, lon, date, +1, GOLDEN),
    goldenDusk: searchSun(lat, lon, date, -1, GOLDEN),
    // 蓝调：太阳 -6° 到 -4° 之间的那一段，天空呈深蓝，是拍蓝调的时刻。
    // 晨侧：太阳自 -6° 升到 -4°，即「民用破晓 → -4° crossing」。
    // 昏侧：太阳自 -4° 降到 -6°，即「-4° crossing → 民用昏影」。
    // 四个字段一律 Start 在前、End 在后，可直接拼成区间文案。
    blueDawnStart: civilDawn,
    blueDawnEnd: searchSun(lat, lon, date, +1, BLUE_LOWER),
    blueDuskStart: searchSun(lat, lon, date, -1, BLUE_LOWER),
    blueDuskEnd: civilDusk,
    civilDawn: civilDawn,
    civilDusk: civilDusk,
    nauticalDawn: searchSun(lat, lon, date, +1, NAUTICAL),
    nauticalDusk: searchSun(lat, lon, date, -1, NAUTICAL),
    astroDawn: searchSun(lat, lon, date, +1, ASTRONOMICAL),
    astroDusk: searchSun(lat, lon, date, -1, ASTRONOMICAL),
    dayLength: (sunrise && sunset) ? Math.round((sunset - sunrise) / 60000) : null
  };
}

// 当前太阳高度角，供实时显示。
function nowAltitude(lat, lon) {
  if (!isValidCoord(lat, lon)) return null;
  return sunAltitude(lat, lon, new Date());
}

function moonPhase(date) {
  const ang = Astronomy.MoonPhase(Astronomy.MakeTime(date)); // 月相黄经，0=新月
  const deg = ((ang % 360) + 360) % 360;
  let name = '新月';
  let note = '朔';
  for (let i = 0; i < PHASE_NAMES.length; i++) {
    if (deg >= PHASE_NAMES[i].min && deg < PHASE_NAMES[i].max) {
      name = PHASE_NAMES[i].name;
      note = PHASE_NAMES[i].note;
      break;
    }
  }
  const illum = Astronomy.Illumination(Astronomy.Body.Moon, Astronomy.MakeTime(date)).phase_fraction;
  // note 是历法里的正式称呼（朔/望/上弦/下弦），只在这四个相位出现。
  return { angle: deg, name: name, note: note, illum: illum, percent: Math.round(illum * 100) };
}

// 搜索月球升起/落下时刻。
function moonRiseSet(lat, lon, date) {
  if (!isValidCoord(lat, lon)) return { rise: null, set: null };
  let start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  const obs = new Astronomy.Observer(lat, lon, 0);
  const rise = safeRiseSet(Astronomy.Body.Moon, obs, +1, start);
  const set = safeRiseSet(Astronomy.Body.Moon, obs, -1, start);
  return { rise: rise, set: set };
}

function safeRiseSet(body, obs, direction, start) {
  try {
    return toDate(Astronomy.SearchRiseSet(body, obs, direction, Astronomy.MakeTime(start), 2));
  } catch (e) {
    return null;
  }
}

// 月亮当前地平坐标与可见状态。
function moonNow(lat, lon, at) {
  if (!isValidCoord(lat, lon)) return null;
  // at 可传入指定时刻（测试与预览需要复现某个固定时刻）。
  // 不传时用当前时间：这是页面「此刻月亮在哪」的唯一用途。
  const now = at ? toDate(at) : new Date();
  if (!now) return null;
  const obs = new Astronomy.Observer(lat, lon, 0);
  const t = Astronomy.MakeTime(now);
  const eq = Astronomy.Equator(Astronomy.Body.Moon, t, obs, true, true);
  const hor = Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal');
  return {
    altitude: hor.altitude,
    azimuth: hor.azimuth,
    compass: COMPASS[Math.round(hor.azimuth / 22.5) % 16],
    aboveHorizon: hor.altitude > 0
  };
}

// 当天（本地日历日 00:00-24:00）月亮在地平线以上的累计分钟数。
// PRD D5 要求月亮卡片显示「可见时长」。
//
// 不能用「月落 - 月出」：月落月落可能分属不同日期，跨日时该算法会
// 把负值加 24 小时当成真实时长。实测 3024 个样本中 393 个偏差超过
// 10 分钟、308 个超过 30 分钟，极地甚至返回 0 而真值是 1440（整天可见）。
//
// 改为对当天逐分钟采样月心高度角，超过阈值即计入，用线性插值定位
// 穿越点补偿步长误差。步长 1 分钟时相对 6 秒采样的最大误差约 2 分钟，
// 单次耗时约 7ms，对刷新体验无影响。
// 整晚可见返回 1440，整晚不可见返回 0。
function moonUpMinutes(lat, lon, date) {
  if (!isValidCoord(lat, lon)) return 0;
  const obs = new Astronomy.Observer(lat, lon, 0);
  const y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
  const dayStart = new Date(y, m, d, 0, 0, 0, 0).getTime();
  const alt = function (ms) {
    const t = Astronomy.MakeTime(new Date(dayStart + ms));
    const eq = Astronomy.Equator(Astronomy.Body.Moon, t, obs, true, true);
    return Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal').altitude;
  };
  const stepMs = 60000;
  const steps = Math.ceil(86400000 / stepMs);
  let minutes = 0;
  let prevAlt = alt(0);
  let prevUp = prevAlt > MOON_HORIZON;
  if (prevUp) minutes += 1;
  for (let i = 1; i < steps; i++) {
    const a = alt(i * stepMs);
    const up = a > MOON_HORIZON;
    if (up !== prevUp) {
      // 这一分钟内穿越了阈值，按线性插值只计入阈值以上的那一段
      minutes += ((MOON_HORIZON - prevAlt) / (a - prevAlt));
    } else if (up) {
      minutes += 1;
    }
    prevAlt = a;
    prevUp = up;
  }
  // 采样点覆盖 [0:00, 23:59]，每分钟权重 1，结果天然落在 [0, 1440]。
  return Math.max(0, Math.min(1440, Math.round(minutes)));
}

// 方位角转中文描述，用于界面文字而非数字。
function compassText(azimuth) {
  if (typeof azimuth !== 'number') return '';
  return COMPASS[Math.round(azimuth / 22.5) % 16];
}

// 扫描一天内太阳的地平轨迹，供界面画弧线。
// 返回等间隔采样的高度角与方位角，采样点缺失时为 null。
function sunTrack(lat, lon, date, samples) {
  if (!isValidCoord(lat, lon)) return null;
  const n = samples || 24;
  const obs = new Astronomy.Observer(lat, lon, 0);
  const y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
  const out = [];
  for (let i = 0; i < n; i++) {
    const hh = i * 24 / n;
    const t = Astronomy.MakeTime(new Date(y, m, d, Math.floor(hh), Math.round((hh % 1) * 60), 0, 0));
    const eq = Astronomy.Equator(Astronomy.Body.Sun, t, obs, true, true);
    const hor = Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal');
    out.push({
      hour: hh,
      altitude: hor.altitude,
      azimuth: hor.azimuth
    });
  }
  return out;
}

// 扫描一天内月亮的地平轨迹。与 sunTrack 同构，只是天体换成 Moon。
// 月球运行比太阳快得多（每天约晚 50 分钟），低采样会把月出月落抹平，
// 所以默认采样点比太阳更多。
function moonTrack(lat, lon, date, samples) {
  if (!isValidCoord(lat, lon)) return null;
  const n = samples || 96;
  const obs = new Astronomy.Observer(lat, lon, 0);
  const y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
  const out = [];
  for (let i = 0; i < n; i++) {
    const hh = i * 24 / n;
    const t = Astronomy.MakeTime(new Date(y, m, d, Math.floor(hh), Math.round((hh % 1) * 60), 0, 0));
    const eq = Astronomy.Equator(Astronomy.Body.Moon, t, obs, true, true);
    const hor = Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal');
    out.push({
      hour: hh,
      altitude: hor.altitude,
      azimuth: hor.azimuth
    });
  }
  return out;
}

// 月亮当前位置，供月相模块的曲线标记点使用。
function moonNowTrack(lat, lon) {
  if (!isValidCoord(lat, lon)) return null;
  const now = new Date();
  const obs = new Astronomy.Observer(lat, lon, 0);
  const t = Astronomy.MakeTime(now);
  const eq = Astronomy.Equator(Astronomy.Body.Moon, t, obs, true, true);
  const hor = Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal');
  return { altitude: hor.altitude, azimuth: hor.azimuth, date: now };
}

// 太阳当前位置，供弧线上的标记点使用。
function sunNow(lat, lon, at) {
  if (!isValidCoord(lat, lon)) return null;
  // at 可传入指定时刻（夜光云要算日落后 1~3 小时太阳的方位，不能用「现在」）。
  // 不传时用当前时间：页面「此刻太阳在哪」走这条。
  const now = at ? toDate(at) : new Date();
  if (!now) return null;
  const obs = new Astronomy.Observer(lat, lon, 0);
  const t = Astronomy.MakeTime(now);
  const eq = Astronomy.Equator(Astronomy.Body.Sun, t, obs, true, true);
  const hor = Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal');
  return { altitude: hor.altitude, azimuth: hor.azimuth, date: now };
}

// 月亮一天中最高时的高度角。整日不可见时是负值，不是 0——
// 调用方要判断「有没有冒出地平线」，得看这个值是正是负。
function moonPeak(lat, lon, date) {
  const track = moonTrack(lat, lon, date, 144);
  if (!track) return null;
  let max = -Infinity;
  for (let i = 0; i < track.length; i++) if (track[i].altitude > max) max = track[i].altitude;
  return max === -Infinity ? null : max;
}

// 太阳一天中最高时的高度角，用于弧线的纵向刻度。
function sunPeak(lat, lon, date) {
  const track = sunTrack(lat, lon, date, 96);
  if (!track) return null;
  let max = -Infinity;
  for (const p of track) if (p.altitude > max) max = p.altitude;
  return max;
}

// 今晚天文暗夜时长：从今天天文暮光结束，到明天天文破晓（太阳回到 -18°）。
// 极昼时 astroDusk 为 null，返回 null 而不是 24 小时。
// periods 可传入已算好的 dayPeriods 结果，调用方通常刚算过，不必重算。
function astroDarkMinutes(lat, lon, date, periods) {
  const p = periods || dayPeriods(lat, lon, date);
  if (!p || !p.astroDusk) return null;
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  const nextDawn = searchSun(lat, lon, next, +1, ASTRONOMICAL);
  if (!nextDawn) return null;
  let ms = nextDawn - p.astroDusk;
  if (ms <= 0) return null;
  return Math.round(ms / 60000);
}

// 扫描全天太阳高度角极值，用于识别极昼/极夜。
// 极昼：最低高度角仍高于地平线；极夜：最高高度角仍在地下。
// 搜索算法在这两种情况下返回 null，但界面需要区分「今天极昼」与「今天极夜」。
function sunExtents(lat, lon, date) {
  if (!isValidCoord(lat, lon)) return null;
  const obs = new Astronomy.Observer(lat, lon, 0);
  const y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
  let max = -Infinity, min = Infinity;
  for (let h = 0; h < 24; h++) {
    const t = Astronomy.MakeTime(new Date(y, m, d, h, 30, 0, 0));
    const eq = Astronomy.Equator(Astronomy.Body.Sun, t, obs, true, true);
    const alt = Astronomy.Horizon(t, obs, eq.ra, eq.dec, 'normal').altitude;
    if (alt > max) max = alt;
    if (alt < min) min = alt;
  }
  let condition = 'normal';
  if (min > 0) condition = 'polarDay';        // 太阳全天不落
  else if (max < 0) condition = 'polarNight'; // 太阳全天不升
  return { maxAltitude: max, minAltitude: min, condition: condition };
}

// 下一次指定月相的准确时刻。targetDeg 取 0 = 新月、180 = 满月。
//
// 库里有 SearchMoonPhase，但它的参数顺序与本版本不符、limitDays 的步长
// 也会把「只在几十秒内成立」的新月抹平，所以这里自己扫。
//
// 关键：**相位角每天涨约 12.2°，到 360° 会绕回 0。**
// 直接判断「是否穿越目标值」在绕回点是失效的（符号没变），
// 所以先把相位角展开成单调递增的实数轴（把每个值平移到离上一个最近的分支），
// 再在轴上找 target + 360k 的第一个超越点，最后二分到分钟。
function nextMoonPhase(targetDeg, from, maxDays) {
  const limit = maxDays || 40;
  const start = from instanceof Date ? from : new Date();
  const angAt = function (d) { return Astronomy.MoonPhase(Astronomy.MakeTime(d)); };
  // 平移到离 ref 最近的同一分支
  const near = function (a, ref) { return a + 360 * Math.round((ref - a) / 360); };

  const startAng = angAt(start);
  // 严格大于当前值的那一个目标刻度
  const target = targetDeg + 360 * (Math.floor((startAng - targetDeg) / 360) + 1);

  let lo = start, loU = startAng;
  for (let d = 1; d <= limit; d++) {
    const hi = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d, 12, 0, 0);
    const hiU = near(angAt(hi), loU);
    if (hiU >= target) {
      let a = lo, b = hi;
      for (let i = 0; i < 20; i++) {
        const mid = new Date((a.getTime() + b.getTime()) / 2);
        if (near(angAt(mid), loU) < target) a = mid; else b = mid;
      }
      return new Date(Math.round(b.getTime() / 60000) * 60000);
    }
    lo = hi; loU = hiU;
  }
  return null;
}

module.exports = {
  // 常量
  SUN_LIMB: SUN_LIMB, GOLDEN: GOLDEN, BLUE_LOWER: BLUE_LOWER,
  CIVIL: CIVIL, NAUTICAL: NAUTICAL, ASTRONOMICAL: ASTRONOMICAL,
  MOON_HORIZON: MOON_HORIZON,
  // 核心
  isValidCoord: isValidCoord,
  dayPeriods: dayPeriods,
  sunExtents: sunExtents,
  nowAltitude: nowAltitude,
  moonPhase: moonPhase,
  moonRiseSet: moonRiseSet,
  moonNow: moonNow,
  moonUpMinutes: moonUpMinutes,
  astroDarkMinutes: astroDarkMinutes,
  compassText: compassText,
  searchSun: searchSun,
  sunTrack: sunTrack,
  sunNow: sunNow,
  sunPeak: sunPeak,
  moonTrack: moonTrack,
  moonNowTrack: moonNowTrack,
  moonPeak: moonPeak,
  nextMoonPhase: nextMoonPhase,
  // 格式化
  fmt: fmt,
  fmtDay: fmtDay,
  pad2: pad2
};