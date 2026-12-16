// 潮汐页。全部数据本地计算，无网络请求。
//
// 与天象页（sky/pages/index）是两个平级页面，靠顶部切换栏互跳：
// 那边管日出日落和月亮，这边只管潮汐。两页不共享任何字段。
//
// 城市选择与定位：行为在 utils/citypicker.js，与天象页共用同一份。
// 本页只负责 applyCity / refresh 两个钩子——选中城市后要刷什么，只有本页知道。
const astro = require('../../utils/astro.js');
const tide = require('../../utils/tide.js');
const skytabs = require('../../utils/skytabs.js');
const citypicker = require('../../utils/citypicker.js');
// 潮位曲线的绘制。与 chart.js 同一约定：只吃 ctx，不依赖 Page / wx。
const tidechart = require('../../utils/tidechart.js');
const skydark = require('../../utils/theme.js');

// 潮汐站只覆盖沿海 15 城，默认给厦门：命中站点，一进来就有内容可看。
const DEFAULT_CITY = { name: '厦门', province: '福建', lat: 24.4798, lon: 118.0894 };

// 极值时间轴标签的横宽（tide.wxss 的 .tide-track-lab 写死的值，改那边必须同改这里）。
// 一夜两涨两落，实际相邻极值最近能到三四个小时，那个间距就比这 150rpx 窄了。
const LAB_RPX = 150;
// 时间轴轨道宽度（rpx）：page 左右各 24rpx、card 左右各 28rpx、card 边框各 1rpx。
// 全是 rpx，所以这个宽度与机型无关，可以在建视图那一步直接算，不用等渲染完再量。
// 改 tide.wxss 里 .page / .card 的内边距，这里要跟着改（tide.test.js 有断言盯着）。
const TRACK_RPX = 750 - 24 * 2 - 28 * 2 - 1 * 2;

// 空状态插画。素材由产品主提供，未就位时走 CSS 占位（见 tide.wxss 的 .tide-art-ph），
// 不留一块空白——空白看着像加载失败。
// 路径必须放 sky/images/：sky/assets/ 在 project.config.json 的 packOptions.ignore 里，
// 放进那里的文件不会被打包。
const EMPTY_ART = '/sky/images/tide-empty.png';

Page(Object.assign({}, citypicker.behavior, {
  data: Object.assign({}, citypicker.state, {
    skytabs: skytabs.TABS,
    tab: 'tide',

    cityName: '',
    cityProvince: '',
    loaded: false,

    tideOn: false,
    tideStationName: '',
    tideDistance: null,
    tideNote: '',
    tideSource: tide.SOURCE_NOTE,

    // 下一个高潮英雄卡
    nextHighTime: '',
    nextHighHeight: '',
    nextHighCountdown: '',
    nextHighDay: '',          // 今天已无高潮、取到次日时显示「明日」

    // 潮位曲线（送进 canvas 的纯数字规格，见 buildTideView 末尾的说明）
    tideChart: null,

    // 极值时间轴
    tideTrack: [],

    // 今日潮汐
    todayRows: [],
    todayRange: '',
    todayCls: '',

    // 明日（次要区）
    tomorrowRows: [],
    tomorrowRange: '',
    tomorrowCls: '',

    // 适合看海时间
    seaAdvice: '',

    // 空状态
    emptyTitle: '',
    emptyText: '',
    emptyArt: EMPTY_ART,
    artFailed: false
  }),

  // 有缓存直接用；没有就先摆默认城市再静默定位（见 citypicker.bootCity）
  onLoad: function () {
    this.bootCity(DEFAULT_CITY);
    // 系统主题在页面开着时被切：wxss 会跟着翻，潮位图是 canvas 不吃 CSS，
    // 不重画就是页面暗了图还是浅色那套网格和刻度。
    const self = this;
    this._offTheme = skydark.onThemeChange(function () { self.paintChart(0); });
  },

  onUnload: function () {
    if (this._offTheme) this._offTheme();
  },

  onReady: function () {
    // 首屏可能已经画过；这一次是兜底——排版慢的时候第一次会拿到空节点。
    this.paintChart();
  },

  onPullDownRefresh: function () {
    this.refresh();
    const self = this;
    setTimeout(function () {
      wx.stopPullDownRefresh();
      if (self.data.loaded) wx.showToast({ title: '已更新', icon: 'none' });
    }, 300);
  },

  // 顶部切换栏。两页互斥，用 redirectTo 不在栈里堆页面。
  onSkyTab: function (e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.tab) return;
    const tab = skytabs.current(key);
    if (tab.key === 'tide') return; // 已经在潮汐页
    wx.redirectTo({ url: tab.url });
  },

  // 插画加载失败（素材还没就位）时不报错、不留白，退回 CSS 占位那套。
  onArtError: function () {
    if (!this.data.artFailed) this.setData({ artFailed: true });
  },

  // citypicker 选中城市后会调它；两页的差别只在这个函数里
  applyCity: function (city, isDefault) {
    this.currentCity = {
      name: city.name, province: city.province,
      lat: city.lat, lon: city.lon
    };
    this.setData({
      cityName: city.name,
      cityProvince: city.province,
      usingDefault: !!isDefault
    }, () => this.refresh());
  },

  refresh: function () {
    const now = new Date();
    this.setData(Object.assign(
      { loaded: true },
      buildTideView(this.currentCity, now)), () => {
      // 视图更新完再画 canvas：节点这时才存在，SelectorQuery 才查得到
      this.paintChart();
    });
  },

  // 画潮位曲线。跟天象页同一套节奏与重试策略：
  // setData 回调画一次、onReady 兜一次，拿不到节点/尺寸最多重试 3 次——
  // 不重试的话，首次排版慢会留下一个永久空白的画布。
  paintChart: function (attempt) {
    const spec = this.data.tideChart;
    if (!spec || !spec.points || spec.points.length < 2) return;
    const n = attempt || 0;
    const dpr = (function () {
      if (typeof wx.getWindowInfo === 'function') {
        const info = wx.getWindowInfo();
        if (info && info.pixelRatio) return info.pixelRatio;
      }
      if (typeof wx.getSystemInfoSync === 'function') {
        const info = wx.getSystemInfoSync();
        if (info && info.pixelRatio) return info.pixelRatio;
      }
      return 2;
    })();
    const self = this;
    const retry = function () {
      if (n < 2) setTimeout(function () { self.paintChart(n + 1); }, 120);
    };
    wx.createSelectorQuery().in(this).select('#tideChart')
      .fields({ node: true, size: true }).exec(function (res) {
        const item = res && res[0];
        // 节点还不存在（视图还没排版完）就重试。
        // 不重试的话会留下一个永久空白的画布——那正是天象页踩过的坑。
        if (!item || !item.node || !item.width || !item.height) { retry(); return; }
        const cv = item.node;
        const ctx = cv.getContext('2d');
        if (!ctx) { retry(); return; }
        // 按设备像素比放大画布，再把 ctx 缩回 CSS 像素。**顺序不能反**。
        cv.width = Math.round(item.width * dpr);
        cv.height = Math.round(item.height * dpr);
        ctx.scale(dpr, dpr);
        const ok = tidechart.drawTideChart(ctx, {
          points: spec.points,
          extremes: spec.extremes,
          nowHour: spec.nowHour,
          nowLevel: spec.nowLevel,
          peak: spec.peak,
          // 潮位图是 canvas，不吃 wxss 的 @media；深色由这里问一句传进去。
          // 现问不缓存：主题可能在页面开着的时候被切走。
          dark: skydark.isDark(),
          width: item.width,
          height: item.height
        });
        // 画不出来就撤掉这张卡，不留一张空白画布在那儿。
        if (!ok) self.setData({ tideChart: null });
      });
  }
}));

// 潮高：绝对值保留一位小数，负数带减号。单位写在界面里，数据不带单位。
function fmtH(h) {
  return (h < 0 ? '-' : '') + Math.abs(h).toFixed(1);
}

// 负零归零。潮位引擎偶尔算出一个 -0（潮位正好落在零点上下时会这样），
// 而 setData 的数据要过一层 JSON：JSON.stringify(-0) 是 "0"，回到端上就变成 +0 ——
// 同一份数据跑一趟就与源头不相等了（tide.test 的「JSON 往返」断言正是为此存在的）。
// 界面侧也一样：fmtH(-0) 的 `h < 0` 判不出负号，画出来的潮位是 0 却带着负号语义。
// 所以凡是进 data 的 hour / level，一律先过这里。
function norm0(x) {
  return x === 0 ? 0 : x;
}

// 倒计时文案：「距离 2 小时 16 分」/「距离 16 分」。
function countdownText(min) {
  if (min < 1) return '即将到来';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  if (!h) return '距离 ' + m + ' 分';
  if (!m) return '距离 ' + h + ' 小时';
  return '距离 ' + h + ' 小时 ' + m + ' 分';
}

// 把 engine 给的时刻换算成「当日 0~24 小时」。
// 引擎按 UTC 求值，序列最后那个点正好是次日 00:00 —— 用时间戳减去当日零点最稳，
// 不要用 getHours()：它会把次日 00:00 折回 0，曲线末尾会拉出一条横线。
function hourOfDay(t, dayStart) {
  if (!t || typeof t.getTime !== 'function') return null;
  const h = (t.getTime() - dayStart.getTime()) / 3600000;
  if (!isFinite(h) || h < -0.02 || h > 24.02) return null;
  return Math.round(h * 1000) / 1000;
}

// 给时间轴上每个极值的标签定「第几行」：横向撞上了就下移一行。
//
// 标签是 absolute + left:% 的，盒子宽度固定 LAB_RPX，所以两个标签横着撞不撞，
// 只取决于它们在这条轨道上离得多近——而轨道宽度是我们自己定的常量（TRACK_RPX）。
//
// 注意各 align 的盒子不在中心对称：贴边的两个标签往里收过（左端补齐、右端补齐），
// 直接用中心框算会把「凌晨那个左对齐的标签」算窄，漏判它撞上第二个。
function layoutTrackLabels(track) {
  const per = TRACK_RPX / 100;      // 1% 相当于多少 rpx
  const boxOf = {
    l: function (c) { return [c, c + LAB_RPX]; },         // 往右伸
    r: function (c) { return [c - LAB_RPX, c]; },         // 往左伸
    c: function (c) { return [c - LAB_RPX / 2, c + LAB_RPX / 2]; }
  };
  const rowEnd = [];                // 每一行上一个标签的右边界（rpx，相对轨道左端）
  let twoRow = false;
  for (let i = 0; i < track.length; i++) {
    const it = track[i];
    const box = (boxOf[it.align] || boxOf.c)(it.pct * per);
    let row = -1;
    // 先挤第一行，第一行没位置了才下移——错行是补救，不是默认排布。
    for (var r = 0; r < 2; r++) {
      if (rowEnd[r] === undefined || rowEnd[r] <= box[0]) { row = r; break; }
    }
    // 四个极值全挤在两行里还撞（日夜极不等距的少数情况）：不再开第三行，
    // 第三行会把整条轨道撑得很高。留在第一行，至少前三个是错的。
    if (row < 0) row = 0;
    rowEnd[row] = box[1];
    it.row = row;
    if (row === 1) twoRow = true;
  }
  return twoRow;
}

// 把 tide.js 的领域结果转成界面字段。
// 只产字符串/数组/数字的纯数据（可 JSON 序列化，预览页直接复用，无需还原 Date），
// 不碰 canvas，也不与天象页共享任何字段。
function buildTideView(city, now) {
  const out = {
    tideOn: false,
    tideStationName: '',
    tideDistance: null,
    tideNote: '',
    tideSource: tide.SOURCE_NOTE,
    nextHighTime: '',
    nextHighHeight: '',
    nextHighCountdown: '',
    nextHighDay: '',
    tideChart: null,
    tideTrack: [],
    todayRows: [],
    todayRange: '',
    todayCls: '',
    tomorrowRows: [],
    tomorrowRange: '',
    tomorrowCls: '',
    seaAdvice: '',
    emptyTitle: '',
    emptyText: ''
  };
  if (!city) return out;

  const hit = tide.nearest(city.lat, city.lon);
  if (!hit.matched || !hit.station) {
    // 超过 200km：走空状态。文案里必须说清「为什么没有」，
    // 否则用户会以为是自己网络坏了或者小程序出错了。
    out.emptyTitle = '附近没有潮汐站';
    out.emptyText = '调和常数只覆盖沿海 15 个站点，当前城市 200 km 内没有。换个沿海城市看看吧。';
    return out;
  }

  out.tideOn = true;
  out.tideStationName = hit.station.n;
  out.tideDistance = hit.distanceKm;
  out.seaAdvice = '建议在高潮前后 1~2 小时前往海边，此时海面景观更为开阔，浪潮也更有观赏性。';
  // 口径与免责常驻（PRD D8.1）：涨落是算出来的约值，且不可用于航行决策。
  out.tideNote = tide.DATUM_NOTE + ' · 仅供生活参考，不可用于航行';

  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const today = tide.day(hit.station, dayStart);
  const tomorrow = tide.day(hit.station,
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));

  const rowsOf = function (day) {
    if (!day) return [];
    return day.extremes.map(function (e, idx) {
      return {
        id: (e.high ? 'H' : 'L') + idx,
        time: astro.fmt(e.t) || '—',
        k: e.high ? '高潮' : '低潮',
        hi: !!e.high,
        h: fmtH(e.h)
      };
    });
  };
  const rangeOf = function (day) {
    return (day && day.range !== null) ? day.range.toFixed(1) + ' 米' : '—';
  };

  // ---- 今日潮汐 / 明日潮汐 ----
  // 明天是次要区：只给一行汇总 + 几个小胶囊，不再和今天并列成两栏。
  out.todayRows = rowsOf(today);
  out.todayRange = rangeOf(today);
  out.todayCls = today ? today.cls : '';
  out.tomorrowRows = rowsOf(tomorrow);
  out.tomorrowRange = rangeOf(tomorrow);
  out.tomorrowCls = tomorrow ? tomorrow.cls : '';

  // ---- 下一个高潮 ----
  // 严格取晚于此刻的第一个高潮；今天没有了就取次日第一个，并标「明日」。
  const nowMs = now.getTime();
  let next = null, nextDay = '';
  if (today) {
    for (let i = 0; i < today.extremes.length; i++) {
      const e = today.extremes[i];
      if (e.high && e.t.getTime() > nowMs) { next = e; break; }
    }
  }
  if (!next && tomorrow) {
    for (let i = 0; i < tomorrow.extremes.length; i++) {
      if (tomorrow.extremes[i].high) { next = tomorrow.extremes[i]; nextDay = '明日'; break; }
    }
  }
  if (next) {
    out.nextHighTime = astro.fmt(next.t) || '—';
    out.nextHighHeight = fmtH(next.h);
    out.nextHighDay = nextDay;
    out.nextHighCountdown = nextDay
      ? '明日的高潮'
      : countdownText(Math.round((next.t.getTime() - nowMs) / 60000));
  }

  // ---- 极值时间轴 ----
  // 位置按 0~24 时等比铺开；贴边的两个把标签向内收，否则会被卡片裁掉半截。
  if (today) {
    out.tideTrack = today.extremes.map(function (e, idx) {
      const hour = hourOfDay(e.t, dayStart);
      const pct = hour === null ? 0 : Math.round(hour / 24 * 1000) / 10;
      const p = Math.max(0, Math.min(100, pct));
      return {
        id: (e.high ? 'H' : 'L') + idx,
        time: astro.fmt(e.t) || '—',
        k: e.high ? '高潮' : '低潮',
        hi: !!e.high,
        pct: p,
        align: p < 12 ? 'l' : (p > 88 ? 'r' : 'c')
      };
    });
    // 标签要不要错到上下两行：横着撞上了就后一个往下挪一行。
    // 一天就四个极值，宁可错行也不要时刻和「高潮/低潮」叠在一起。
    out.trackTwoRow = layoutTrackLabels(out.tideTrack);
  }

  // ---- 曲线规格 ----
  // 这一份是**纯数字**（没有 Date），所以可以直接进 data、预览页也直接复用，
  // 不需要像天象页那样打 __d 标记再在浏览器里还原。
  if (today && today.series && today.series.length >= 2) {
    const points = [];
    for (let i = 0; i < today.series.length; i++) {
      const hour = hourOfDay(today.series[i].t, dayStart);
      if (hour === null) continue;
      points.push({ hour: norm0(hour), level: norm0(today.series[i].h) });
    }
    const extremes = [];
    let peak = null;
    for (let i = 0; i < today.extremes.length; i++) {
      const e = today.extremes[i];
      const hour = hourOfDay(e.t, dayStart);
      if (hour === null) continue;
      const lv = norm0(e.h);
      extremes.push({ hour: norm0(hour), level: lv, high: !!e.high });
      // 峰值胶囊只标当天最高的那一个高潮，不是每个高潮都标。
      if (e.high && (!peak || e.h > peak.level)) {
        peak = { hour: norm0(hour), level: lv, label: fmtH(e.h) + ' m' };
      }
    }
    const rawNow = (nowMs - dayStart.getTime()) / 3600000;
    const nowIn = rawNow >= 0 && rawNow <= 24;
    // 此刻的潮位在 series 上线性插值——直接取最近点会在图上跳一格。
    let nowLevel = null;
    if (nowIn && points.length >= 2) {
      for (let i = 1; i < points.length; i++) {
        if (points[i].hour >= rawNow) {
          const a = points[i - 1], b = points[i];
          const span = b.hour - a.hour;
          const r = span > 1e-6 ? (rawNow - a.hour) / span : 0;
          nowLevel = a.level + (b.level - a.level) * r;
          break;
        }
      }
    }
    out.tideChart = {
      points: points,
      extremes: extremes,
      peak: peak,
      nowHour: nowIn ? Math.round(rawNow * 1000) / 1000 : null,
      nowLevel: nowLevel === null ? null : Math.round(nowLevel * 100) / 100
    };
  }

  return out;
}

// 供 tests/sky/ 与预览页复用，保证预览与真机渲染不会漂移。
// 小程序运行时不会走到这里。
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildTideView: buildTideView,
    countdownText: countdownText
  };
}
