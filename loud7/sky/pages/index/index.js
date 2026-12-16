// 天象 · 海况 页面逻辑。
// 全部数据本地计算，无网络请求。定位坐标只存本地，不上传。
const astro = require('../../utils/astro.js');
const location = require('../../utils/location.js');
const icons = require('../../utils/icons.js');
const skytabs = require('../../utils/skytabs.js');
const citypicker = require('../../utils/citypicker.js');
// 流星雨与火烧云（夜光云）。两块都是纯本地计算，零联网。
const meteors = require('../../utils/meteors.js');
const nightglow = require('../../utils/nightglow.js');
const chart = require('../../utils/chart.js');
const skydark = require('../../utils/theme.js');

// 本地时区的 IANA 名（Open-Meteo 按它返回「当地几点」的逐小时数据）。
// 取不到就算了——云函数会退回按 UTC 解析，云量仍能拿到，只是时段对齐要差几分钟。
function tzLabel(date) {
  try {
    const zh = new Intl.DateTimeFormat('en-US', { timeZoneName: 'long' });
    const parts = zh.formatToParts(date || new Date());
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].type === 'timeZoneName') return parts[i].value;
    }
  } catch (e) { /* 运行环境不支持 Intl 时忽略 */ }
  return 'auto';
}

const DEFAULT_CITY = { name: '北京', province: '北京', lat: 39.9042, lon: 116.4074 };

// 太阳状态卡的插画位。素材由产品主提供，未就位时走 CSS 兜底（见 index.wxss 的 .sun-art-ph），
// 不留一块空白。路径必须放 sky/images/：sky/assets/ 在 packOptions.ignore 里，不会被打包。
const SUN_ART = '/sky/images/sun-state.png';

// 曲线图天空里的积云。同样是产品主给的原图，抠掉了白底。
// canvas 不吃 <image src>，得自己 createImage 再 drawImage，
// 所以这个不写在 wxml 里，挂在 Page 实例上（不进 data：它是个对象，进 data 会被序列化）。
const CLOUD_ART = '/sky/images/day-clouds.png';

// 关键时刻的圆点颜色：与曲线图底色、五档图例同一套（chart.BAND_COLOR），
// 只有日出/日落用页面暖色强调——列表里不另起配色。
const MOMENT_DOT = {
  glow: chart.BAND_COLOR.glow,      // 天微亮 / 天全黑：微光
  blue: chart.BAND_COLOR.blue,      // 天泛白 / 蓝调：蓝调
  golden: chart.BAND_COLOR.golden,  // 黄金时刻
  accent: '#df582e'                 // 日出 / 日落
};

Page(Object.assign({}, citypicker.behavior, {
  data: Object.assign({}, citypicker.state, {
    skytabs: skytabs.TABS,
    tab: 'sky',

    cityName: '',
    cityProvince: '',
          loaded: false,

    polar: 'normal',         // normal | polarDay | polarNight
    sunrise: '',
    sunset: '',
    dayLength: '',
    goldenDawn: '',
    goldenDusk: '',
    goldenDawnText: '',
    goldenDuskText: '',
    blueDawnRange: '',
    blueDuskRange: '',
    astroDawn: '',
    civilDawn: '',
    civilDusk: '',
    nauticalDusk: '',
    astroDusk: '',
    darkHours: '',
    sunAltitude: '',
    sunState: '',

    moonPhaseName: '',
    // 朔/望/上弦/下弦，只在这四个相位有值，其余为空串
    moonPhaseNote: '',
    moonPercent: 0,
    // 月面明暗几何：真实照亮率驱动的晨昏线
    moonLitHalf: 'r',       // 受亮的那半边：r=右 l=左
    moonEllHalf: 'r',       // 晨昏线椭圆的裁剪半边
    moonEllTone: 'dark',    // dark=亏（暗面扩张） light=凸（亮面扩张）
    moonTermScale: 0,       // 晨昏线椭圆的横向压缩比 0~1
    moonTermInv: 1,         // 椭圆内纹理的反向缩放比
    moonRise: '',
    moonSet: '',
    // PRD D5：今晚月亮可见时长，如「8 小时 12 分」
    moonUpMinutes: '',
    moonAge: '',
    twilightLegend: chart.BAND_LEGEND,
    moonAltitude: '',
    moonCompass: '',
    moonVisible: '',
    moonVisibleOk: false,


    // 时间轴节点，供 wxml 渲染昼夜分界
    timeline: [],
    currentIndex: -1,
    // 横轴色带：横轴只表达「一天的光线怎么变」，不承担全部文字标签。
    // 精确时刻一律由下方列表承载，避免窄屏下标签互相重叠。
    dayRamp: '',
    dayMarks: [],
    nowPct: -1,

    // 今日关键时刻：单列，从破晓一路读到天全黑
    keyMoments: [],
    // 今日与昨日对比。缺昨日数据（极端纬度、跨极昼日界）时为 null，整卡隐藏。
    compare: null,

    // 太阳状态卡的插画位
    sunArt: SUN_ART,
    sunArtFailed: false,

    // 流星雨：接下来三场
    meteorList: [],
    meteorSource: meteors.SOURCE,
    // 火烧云（夜光云）：今晚的天文条件
    nlc: {
      on: false, tone: 'no', title: '', sub: '',
      windowText: '—', dir: '', dirText: '—',
      latText: '', seasonText: '', moonText: '—', cloudText: '—'
    },

    // 图标（Tabler Icons，MIT），由 tests/sky/build_icons.js 生成
    icMoonStars: icons['moon-stars']
  }),

  // 顶部切换栏。两页互斥，用 redirectTo 不在栈里堆页面。
  onSkyTab: function (e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.tab) return;
    const tab = skytabs.current(key);
    if (tab.key === 'sky') return; // 已经在天象页
    wx.redirectTo({ url: tab.url });
  },

  onLoad: function () {
    // 有缓存直接用；没有就先摆默认城市再静默定位（见 citypicker.bootCity）
    this.bootCity(DEFAULT_CITY);
    // 系统主题在页面开着时被切：wxss 会跟着翻，两张曲线图是 canvas 不吃 CSS，
    // 不自己重画就是「页面已经暗了、图上还停在上一次的中性灰文字」。
    const self = this;
    this._offTheme = skydark.onThemeChange(function () { self.paintChartsNow(0); });
  },

  onUnload: function () {
    if (this._offTheme) this._offTheme();
  },

  onPullDownRefresh: function () {
    this.refresh();
    const self = this;
    setTimeout(function () {
      wx.stopPullDownRefresh();
      if (self.data.loaded) wx.showToast({ title: '已更新', icon: 'none' });
    }, 300);
  },

  // 定位当前城市。失败时降级为手动选择，不弹系统提示。

  applyCity: function (city, isDefault) {
    this.currentCity = {
      name: city.name, province: city.province,
      lat: city.lat, lon: city.lon
    };
    this.setData({
      cityName: city.name,
      cityProvince: city.province,
      usingDefault: !!isDefault
    });
    this.refresh();
  },





  // 插画加载失败（素材还没就位）时不报错、不留白，退回 CSS 兜底那套。
  onSunArtError: function () {
    if (!this.data.sunArtFailed) this.setData({ sunArtFailed: true });
  },

  onClearCache: function () {
    location.clear(wx);
    this.setData({ usingDefault: true, locateHint: '已清除位置，下次进入将重新定位' });
    this.applyCity(DEFAULT_CITY, true);
  },

  // 取云量。成功就把天文结论升级/降级，失败就保持原样（卡上会显示「云量未获取」）。
  //
  // 隐私：这里发出去的是**四舍五入到 0.1° 的**经纬度（约 11 km 精度），
  // 云函数不建表不存储，只转发给 Open-Meteo 换成逐小时云量。
  // 天文条件本身不满足（低纬 / 非当季 / 极昼）时**根本不发这次请求**——
  // 结论已经是否定的，云量改变不了，省掉这一次网络往返。
  fetchCloudCover: function (city, now) {
    const base = this.data.nlc;
    if (!base || !base.on || base.tone === 'no') return;
    const self = this;
    const lat = Math.round(city.lat * 10) / 10;
    const lon = Math.round(city.lon * 10) / 10;
    if (typeof wx.cloud === 'undefined' || !wx.cloud.callFunction) return;
    wx.cloud.callFunction({
      name: 'sky-weather',
      data: { lat: lat, lon: lon, tz: tzLabel(now), city: city.name }
    }).then(function (res) {
      const r = (res && res.result) || {};
      // 云量与晚霞指数是两路独立数据源，各自 ok 标志。
      // 谁成功用谁，都失败就什么都不改（保持「未获取」）。
      let nlc = self.data.nlc;
      const cloud = r.cloud;
      if (cloud && cloud.ok) {
        nlc = nightglow.withCloud(nlc, { time: cloud.time, cover: cloud.cover });
      }
      const glow = r.glow;
      if (glow && glow.ok) {
        nlc = nightglow.withGlow(nlc, glow.quality, glow.aod);
      }
      if (nlc !== self.data.nlc) self.setData({ nlc: nlc });
    }).catch(function () { /* 断网/超时：静默降级 */ });
  },

  refresh: function () {
    const city = this.currentCity;
    if (!city) return;
    const now = new Date();
    const p = astro.dayPeriods(city.lat, city.lon, now);
    if (!p) {
      // 坐标非法：等同定位失败处理
      this.setData({ loaded: false, locateHint: '位置数据异常，可手动选择城市' });
      return;
    }
    const ext = astro.sunExtents(city.lat, city.lon, now);
    const m = astro.moonPhase(now);
    const rs = astro.moonRiseSet(city.lat, city.lon, now);
    const mn = astro.moonNow(city.lat, city.lon);
    const alt = astro.nowAltitude(city.lat, city.lon);
    // 传入已算好的 p，避免 astroDarkMinutes 内部再跑一次 dayPeriods
    const dark = astro.astroDarkMinutes(city.lat, city.lon, now, p);
    const track = astro.sunTrack(city.lat, city.lon, now, 96);
    const sunNowPos = astro.sunNow(city.lat, city.lon);
    const peak = astro.sunPeak(city.lat, city.lon, now);
    const moonUp = astro.moonUpMinutes(city.lat, city.lon, now);
    const moonUpText = moonUp <= 0 ? '今晚月亮不升起'
      : moonUp >= 1440 ? '整晚可见'
        : Math.floor(moonUp / 60) + ' 小时 ' + (moonUp % 60) + ' 分';
    // 下一次新月 / 满月（公历）。月相是算出来的，不查表。
    const newMoon = astro.nextMoonPhase(0, now, 40);
    const fullMoon = astro.nextMoonPhase(180, now, 40);

    const cond = ext.condition;
    let sunState = '';
    if (cond === 'polarDay') sunState = '极昼，太阳今天不落';
    else if (cond === 'polarNight') sunState = '极夜，太阳今天不升';
    else if (alt > 0) sunState = '白天';
    else sunState = '夜晚';

    const tl = this.buildTimeline(p, now);

    // 横轴：取「天微亮 → 天全黑」并**分段**——白天只占 50%，晨昏各占 25%。
    // 24 小时等比轴上蓝调只有 2px，五档全挤成细线；把 11 小时的白昼压到一半，
    // 两段 1.5 小时的晨昏就宽了三四倍，每一档都看得清。
    // 刻度标的是真实小时，所以哪里被拉开了、拉开多少，看刻度间距就知道。
    // 极昼极夜没有天文破晓/暮光，此时退回等比的 24 小时，图仍然是完整的一条。
    const hourOf = function (d) {
      return d ? d.getHours() + d.getMinutes() / 60 : null;
    };
    const oneMark = function (d, name) {
      const h = hourOf(d);
      return (h === null || !isFinite(h)) ? [] : [{ hour: h, label: name }];
    };
    const firstLight = hourOf(p.astroDawn);
    const lastLight = hourOf(p.astroDusk);
    const trimNight = firstLight !== null && lastLight !== null &&
      lastLight - firstLight >= 1;
    const xFrom = trimNight ? firstLight : 0;
    const xTo = trimNight ? lastLight : 24;
    const dayMarks = oneMark(p.sunrise, '日出').concat(oneMark(p.sunset, '日落'));
    // 权重 1 : 2 : 1 → 白天正好占 50%，晨昏各 25%
    const riseH = hourOf(p.sunrise);
    const setH = hourOf(p.sunset);
    const spans = (trimNight && riseH !== null && setH !== null && setH - riseH >= 0.5)
      ? [
        { from: firstLight, to: riseH, weight: 1 },
        { from: riseH, to: setH, weight: 2 },
        { from: setH, to: lastLight, weight: 1 }
      ]
      : null;

    // 今日关键时刻与昨日对比：数据形状在模块底部那两个纯函数里，
    // 预览页（tests/sky/preview.js）复用同一份，不另写一遍逻辑。
    const keyMoments = buildKeyMoments(p);
    const compare = buildCompare(city, p, now);

    // 流星雨与火烧云：不依赖本页其它字段，算不出来也不该让整页崩
    try {
      this.setData({
        meteorList: meteors.view(city.lat, city.lon, now).list,
        nlc: nightglow.tonight(city.lat, city.lon, now)
      });
    } catch (e) { /* 留默认值 */ }
    // 云量要联网，异步拿。**先渲染天文条件，再拿云量回来改**——
    // 让用户先看到「今晚有没有窗口」，而不是盯着转圈等网络。
    this.fetchCloudCover(city, now);

    this.setData({
      loaded: true,
      polar: cond,
      sunrise: astro.fmt(p.sunrise) || (cond === 'polarNight' ? '今日无日出' : '—'),
      sunset: astro.fmt(p.sunset) || (cond === 'polarDay' ? '今日无日落' : '—'),
      dayLength: p.dayLength === null
        ? (cond === 'polarDay' ? '全天' : '全天')
        : Math.floor(p.dayLength / 60) + ' 小时 ' + (p.dayLength % 60) + ' 分',
      goldenDawn: astro.fmt(p.goldenDawn) || '—',
      goldenDusk: astro.fmt(p.goldenDusk) || '—',
      blueDawnRange: rangeText(p.blueDawnStart, p.blueDawnEnd),
      blueDuskRange: rangeText(p.blueDuskStart, p.blueDuskEnd),
      goldenDawnText: pointText(p.goldenDawn),
      goldenDuskText: pointText(p.goldenDusk),
      astroDawn: astro.fmt(p.astroDawn) || '—',
      civilDawn: astro.fmt(p.civilDawn) || '—',
      civilDusk: astro.fmt(p.civilDusk) || '—',
      nauticalDusk: astro.fmt(p.nauticalDusk) || '—',
      astroDusk: astro.fmt(p.astroDusk) || '—',
      darkHours: dark === null ? '—' : (Math.floor(dark / 60) + ' 小时 ' + (dark % 60) + ' 分'),
      sunAltitude: alt === null ? '' : alt.toFixed(1),
      sunState: sunState,
      moonPhaseName: m.name,
      // 朔/望/上弦/下弦是历法里的正式称呼，只在这四个相位出现
      moonPhaseNote: m.note || '',
      moonPercent: m.percent,
      moonLitHalf: moonShape(m).litHalf,
      moonEllHalf: moonShape(m).ellHalf,
      moonEllTone: moonShape(m).ellTone,
      moonTermScale: moonShape(m).termScale,
      moonTermInv: moonShape(m).termInv,
      // 月出月落可能落在次日，用 fmtDay 加「次日」前缀，否则用户会以为已过
      moonRise: astro.fmtDay(rs.rise, now) || '今日无月出',
      moonSet: astro.fmtDay(rs.set, now) || '今日无月落',
      // PRD D5：月亮卡片显示当晚可见时长
      moonUpMinutes: moonUpText,
      moonAltitude: mn ? mn.altitude.toFixed(1) : '—',
      moonCompass: mn ? mn.compass : '',
      moonVisible: mn ? (mn.aboveHorizon ? '此刻在地平线上' : '此刻在地平线下') : '',
      moonVisibleOk: mn ? mn.aboveHorizon : false,
      moonAge: moonAgeText(m.angle),
      timeline: tl,
      dayRamp: buildDayRamp(tl),
      dayMarks: buildDayMarks(p, now),
      nowPct: Math.round((now.getHours() * 60 + now.getMinutes()) / 1440 * 1000) / 10,
      sunPeakText: peak === null ? '' : Math.round(peak) + '',
      sunAzimuthText: sunNowPos ? astro.compassText(sunNowPos.azimuth) : '',
      nextNewDate: fmtCnDate(newMoon), nextNewTime: astro.fmt(newMoon),
      nextFullDate: fmtCnDate(fullMoon), nextFullTime: astro.fmt(fullMoon),
      keyMoments: keyMoments,
      compare: compare
    }, () => {      // 视图更新完再画 canvas：节点这时才存在，SelectorQuery 才查得到
      this.paintCharts();
    });

    // 曲线的绘制参数挂在实例上，不进 data。
    // track 有上百个点，进 data 既臃肿又没必要——canvas 直接读这份。
    this.chartSpecs = [{
      id: 'skyDayChart', track: track, nowPos: sunNowPos, periods: p,
      condition: cond, theme: chart.THEME_SUN,
      xFrom: xFrom, xTo: xTo, spans: spans, marks: dayMarks
    }];

    // ===== 潮汐（v2）===== 独立 setData，不掺进上面的日月数据；
  },

  // 画曲线图。canvas 是小程序原生控件，不经过任何解析器，
  // 之前用 SVG data URI 塞 <image> 在真机上整张空白，试过体积/编码/图元四轮都没解决。
  onReady: function () {
    this.paintCharts();
  },

  // 加载云图。canvas 的贴图只能走 createImage + drawImage，没有 src 属性可用。
  //
  // 两个必须处理的点：
  // 1. 加载是异步的。onload 之后要**重画一遍**整张图——云是画在色带之上、
  //    曲线之下的，后画会盖掉前面已经画好的曲线。
  // 2. 失败不能抛错。云图是装饰，缺了只是天空少一层云，曲线和时刻表照读。
  //    所以 onerror 只记一个标记就往下走，绝不阻断 paintCharts。
  loadClouds: function (done) {
    const self = this;
    if (this.cloudImage) { done(); return; }
    if (this.cloudTried) { done(); return; }
    this.cloudTried = true;
    // createImage 必须挂在 canvas 节点上，所以先要把节点查出来。
    wx.createSelectorQuery().in(this)
      .select('#skyDayChart').fields({ node: true })
      .exec(function (res) {
        const node = res && res[0] && res[0].node;
        if (!node || typeof node.createImage !== 'function') { done(); return; }
        const img = node.createImage();
        img.onload = function () {
          self.cloudImage = img;
          done();
        };
        img.onerror = function () { done(); };
        img.src = CLOUD_ART;
      });
  },

  paintCharts: function (attempt) {
    const self0 = this;
    // 云图画在色带之上，等它 load 完再画整张图；已经 load 过或加载失败就直接画。
    this.loadClouds(function () { self0.paintChartsNow(attempt); });
  },

  // 曲线图是 canvas，不吃 wxss 的 @media，深色得自己问一句（见 utils/theme.js）。
  // 每次画之前现问、不缓存：主题可能在页面开着的时候被切走。
  isDarkNow: function () {
    return skydark.isDark();
  },

  paintChartsNow: function (attempt) {
    const specs = this.chartSpecs;
    if (!specs || !specs.length) return;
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

    // 有几张画几张，节点不存在时那句 select 只会返回 null，不会报错
    const query = wx.createSelectorQuery().in(this);
    for (let i = 0; i < specs.length; i++) {
      query.select('#' + specs[i].id).fields({ node: true, size: true });
    }
    query.exec(function (res) {
      let missed = 0;
      for (let i = 0; i < specs.length; i++) {
        const item = res && res[i];
        // 节点还不存在（视图还没排版完）就跳过并重试。
        // 不重试的话会留下一个永久空白的画布——那正是这次踩的坑的教训。
        if (!item || !item.node || !item.width || !item.height) { missed++; continue; }
        const cv = item.node;
        const ctx = cv.getContext('2d');
        if (!ctx) { missed++; continue; }
        // 按设备像素比放大画布，再把 ctx 缩回 CSS 像素，线条才不会被拉毛
        cv.width = Math.round(item.width * dpr);
        cv.height = Math.round(item.height * dpr);
        ctx.scale(dpr, dpr);
        chart.drawChart(ctx, {
          track: specs[i].track,
          nowPos: specs[i].nowPos,
          periods: specs[i].periods,
          condition: specs[i].condition,
          theme: specs[i].theme,
          dark: self.isDarkNow(),
          marks: specs[i].marks,
          xFrom: specs[i].xFrom,
          xTo: specs[i].xTo,
          // 天空里的积云是产品主给的原图（sky/images/day-clouds.png）。
          // 贴图得自己 load：canvas 不吃 src，得 createImage + 等 onload。
          // 开关显式传，不在 drawChart 里默认开——那张图也被月相复用，
          // 默认打开等于替所有调用方做了个没人要求的决定。
          cloudImage: self.cloudImage,
          width: item.width,
          height: item.height
        });
      }
      self.chartPainted = true;
      // 拿不到节点/尺寸就再试一次，最多 3 次。
      // 视图排版比 setData 回调慢的话，第一次会拿到 width=0。
      if (missed && n < 2) {
        setTimeout(function () { self.paintCharts(n + 1); }, 120);
      }
    });
  },

  // 构建昼夜分界时间轴，供界面横向展示。
  // 顺序即太阳高度角自 -18° 升到 +6° 再降回 -18° 的过程：
  // 天文破晓 → 航海破晓 → 民用破晓 → 蓝调 → 日出 → 黄金时刻（晨）
  // → 黄金时刻（昏）→ 日落 → 蓝调 → 民用昏影 → 航海昏影 → 天文暮光
  // 蓝调是一段区间（-6°↔-4°），轴上取它的浅端 -4° crossing 作为代表点，
  // 晨侧用 blueDawnEnd、昏侧用 blueDuskStart，两侧都落在「区间靠近日出的那一端」。
  buildTimeline: function (p, now) {
    const items = [
      { key: 'astroDawn', label: '天文破晓', date: p.astroDawn },
      { key: 'nauticalDawn', label: '航海破晓', date: p.nauticalDawn },
      { key: 'civilDawn', label: '民用破晓', date: p.civilDawn },
      { key: 'blueDawnStart', label: '蓝调', date: p.blueDawnEnd, soft: true },
      { key: 'sunrise', label: '日出', date: p.sunrise, major: true },
      { key: 'goldenDawn', label: '黄金时刻', date: p.goldenDawn, warm: true },
      { key: 'goldenDusk', label: '黄金时刻', date: p.goldenDusk, warm: true },
      { key: 'sunset', label: '日落', date: p.sunset, major: true },
      { key: 'blueDuskStart', label: '蓝调', date: p.blueDuskStart, soft: true },
      { key: 'civilDusk', label: '民用昏影', date: p.civilDusk },
      { key: 'nauticalDusk', label: '航海昏影', date: p.nauticalDusk },
      { key: 'astroDusk', label: '天文暮光', date: p.astroDusk }
    ];
    const out = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.date) continue;
      out.push({
        key: it.key,
        label: it.label,
        time: astro.fmt(it.date),
        minutes: it.date.getHours() * 60 + it.date.getMinutes(),
        soft: !!it.soft,
        warm: !!it.warm,
        major: !!it.major
      });
    }
    return out;
  }
}));

function rangeText(a, b) {
  const x = astro.fmt(a), y = astro.fmt(b);
  if (!x || !y) return '—';
  return x + ' – ' + y;
}

// 极昼极夜时该时刻不存在，用文案说明而不是显示破折号。
function pointText(d) {
  if (!d) return '今日无';
  return astro.fmt(d) || '今日无';
}

// 月龄：距新月的天数。一个朔望月 29.53 天，相位角 0° 是新月。
// 日历软件都带这个数，比「照亮率 63%」直观得多。
function moonAgeText(angle) {  if (typeof angle !== 'number' || !isFinite(angle)) return '';
  const days = (angle % 360) / 360 * 29.530588;
  return days.toFixed(1) + ' 天';
}

// 公历日期，中文写法：10月11日。跨月跨年都能用。
function fmtCnDate(d) {
  if (!d) return '—';
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

// ===== 今日关键时刻 =====
// **单列**，按时间先后从破晓读到天全黑。
// 名字一律用人话（天微亮/天泛白/蓝调时刻/黄金时刻/日出/日落/天暗下/天全黑），
// 太阳高度角下沉到灰色次要行——上一版把术语与解释整段摆开，用户批过太劝退。
// 日出、日落这一轮开始进列表：单列时间线上缺了这两个锚点，破晓段与黄昏段接不上。
// 区间的两端必须按时间先后填：
//   黄金时刻晨 = 日出 → 太阳升到 +6°（goldenDawn）
//   黄金时刻昏 = 太阳降到 +6°（goldenDusk）→ 日落
//     ⚠️ goldenDusk 是黄昏黄金时刻的**开始**，不是结束。
//     之前误当成结束，写出过「17:51—17:21」这种结束早于开始的区间。
//   蓝调时刻 = 民用昏影 + 蓝调那整段（晨侧 天泛白 → 日出），
//     和图上的蓝色带一致（BAND_VIEW 把 civil 折进了 blue），否则表和图对不上。
// 区间写成「05:37–05:46」不带空格：带空格在窄屏上会折行，把一行的节奏打乱。
function rangeCompact(a, b) {
  const x = astro.fmt(a), y = astro.fmt(b);
  return (x && y) ? x + '\u2013' + y : '\u2014';
}
function buildKeyMoments(p) {
  const mkM = function (key, name, time, plain, tone, isRange) {
    return {
      id: key, name: name, time: time || '\u2014', plain: plain,
      range: !!isRange, dot: MOMENT_DOT[tone] || MOMENT_DOT.accent
    };
  };
  return splitByNoon([
    mkM('astroDawn', '天微亮', astro.fmt(p.astroDawn), '太阳高度角 \u221218\u00b0', 'glow'),
    mkM('civilDawn', '天泛白', astro.fmt(p.civilDawn), '太阳高度角 \u22126\u00b0', 'blue'),
    mkM('blueDawn', '蓝调时刻', rangeCompact(p.civilDawn, p.sunrise), '太阳高度角 \u22126\u00b0 ~ 0\u00b0', 'blue', true),
    mkM('sunrise', '日出', astro.fmt(p.sunrise), '太阳从地平线升起', 'accent'),
    mkM('goldenDawn', '黄金时刻', rangeCompact(p.sunrise, p.goldenDawn), '太阳高度角 0\u00b0 ~ +6\u00b0', 'golden', true),
    mkM('goldenDusk', '黄金时刻', rangeCompact(p.goldenDusk, p.sunset), '太阳高度角 +6\u00b0 ~ 0\u00b0', 'golden', true),
    mkM('sunset', '日落', astro.fmt(p.sunset), '太阳落到地平线下', 'accent'),
    mkM('blueDusk', '蓝调时刻', rangeCompact(p.sunset, p.blueDuskEnd), '太阳高度角 0\u00b0 ~ \u22126\u00b0', 'blue', true),
    mkM('civilDusk', '天暗下', astro.fmt(p.civilDusk), '太阳高度角 \u22126\u00b0', 'blue'),
    mkM('astroDusk', '天全黑', astro.fmt(p.astroDusk), '太阳高度角 \u221218\u00b0', 'glow')
  ]);
}

// 今日关键时刻按早/晚分两列（原型是十行单列，一屏读不完，用户明确要求压掉这个冗长）。
// 分界取「傍晚黄金时刻」这条：它和「早晨黄金时刻」之间正好是正午，
// 是这十条里唯一的空档（太阳最高的那一段什么也不发生），分在这儿两列各五行、最均衡。
// 不去算太阳正午：dayPeriods 里没有这个字段，为切一个数组新增一个天文量不值得。
function splitByNoon(rows) {
  let cut = rows.findIndex(function (r) { return r.id === 'goldenDusk'; });
  if (cut <= 0) cut = Math.ceil(rows.length / 2);
  return { am: rows.slice(0, cut), pm: rows.slice(cut) };
}
// ===== 今日与昨日对比 =====
// 昨日数据用同一套 dayPeriods 传昨天的日期算出，不查表、不缓存、不联网。
// 缺任何一天的日出日落就整卡隐藏，不做占位。
function buildCompare(city, p, now) {
  const yp = astro.dayPeriods(city.lat, city.lon,
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const hourOf = function (d) { return d ? d.getHours() + d.getMinutes() / 60 : null; };
  const dayLenText = function (min) {
    return Math.floor(min / 60) + ' 小时 ' + (min % 60) + ' 分';
  };
  const daySeg = function (periods) {
    const r = hourOf(periods.sunrise), s = hourOf(periods.sunset);
    if (r === null || s === null || s <= r) return null;
    const start = Math.round(r / 24 * 1000) / 10;
    const end = Math.round(s / 24 * 1000) / 10;
    // rest 是右端留白（百分比），给 wxml 的 right 用——预览与真机都少一次算术
    return { start: start, end: end, rest: Math.round((100 - end) * 10) / 10 };
  };
  const segToday = daySeg(p), segYesterday = yp ? daySeg(yp) : null;
  if (!segToday || !segYesterday || p.dayLength === null || yp.dayLength === null) return null;

  const diffRow = function (key, label) {
    const x = hourOf(p[key]), y = hourOf(yp[key]);
    if (x === null || y === null) return null;
    const mins = Math.round((x - y) * 60);
    return {
      id: key, k: label,
      today: astro.fmt(p[key]) || '\u2014',
      yesterday: astro.fmt(yp[key]) || '\u2014',
      delta: mins === 0 ? '' : (mins > 0 ? '+' : '-') + Math.abs(mins) + ' 分',
      // 变晚用暖橙、变早用冷蓝；没变就不显示胶囊
      dir: mins > 0 ? 'later' : (mins < 0 ? 'earlier' : 'same')
    };
  };
  const day = function (label, periods, seg) {
    return {
      label: label, dayLength: dayLenText(periods.dayLength),
      sunrise: astro.fmt(periods.sunrise) || '\u2014',
      sunset: astro.fmt(periods.sunset) || '\u2014',
      start: seg.start, end: seg.end, rest: seg.rest
    };
  };
  return {
    today: day('今日白昼', p, segToday),
    yesterday: day('昨日白昼', yp, segYesterday),
    rows: [diffRow('sunrise', '日出'), diffRow('sunset', '日落')].filter(function (r) {
      return !!r;
    })
  };
}

// 由真实月相算出月面的明暗几何。
// 月相的明暗分界是一条椭圆弧（晨昏线），不能用「半个圆 + 矩形」近似，
// 否则上弦月之后会画反。这里用「半个亮盘 + 半个椭圆」的标准构造：
//   · 亏（照亮率 < 50%）：暗盘底 + 亮半盘 + 同侧的暗椭圆（从圆心向外吃掉亮面）
//   · 凸（照亮率 > 50%）：暗盘底 + 亮半盘 + 对侧的亮椭圆（亮面越过圆心扩张）
// 椭圆半短轴 a = 2R·|k-0.5|，椭圆宽 = 2a，相对「半个盘宽」的百分比即 400·|k-0.5|。
//   k=0   → 200%（铺满半盘，全暗，新月）      k=0.5 → 0%（上下弦，正好半亮）
//   k=1   → 200%（铺满半盘，全亮，满月）
function moonShape(m) {
  const raw = (m && typeof m.illum === 'number' && isFinite(m.illum)) ? m.illum : 0;
  const k = Math.max(0, Math.min(1, raw));
  const waxing = (m && typeof m.angle === 'number' && isFinite(m.angle) ? m.angle : 0) < 180; // 上半月，亮面在右
  const gibbous = k > 0.5;
  const litHalf = waxing ? 'r' : 'l';
  // 晨昏线椭圆的横向压缩比。照亮率 k 对应相位角 ψ（cos ψ = 2k−1），
  // 正射投影下晨昏线是半短轴 = R·|cos ψ| 的椭圆，所以 scaleX = |2k−1| = 2|k−0.5|。
  // k=0.5（上下弦）→ 0，晨昏线退化成直线；k=0 或 1 → 1，正好一个整圆。
  const termScale = Math.round(Math.abs(k - 0.5) * 2000) / 1000;
  return {
    litHalf: litHalf,
    ellHalf: gibbous ? (litHalf === 'r' ? 'l' : 'r') : litHalf,
    ellTone: gibbous ? 'light' : 'dark',
    termScale: termScale,
    // 内层纹理要反向缩放回原状，否则会被压扁。只在椭圆确实画得出来时才有意义。
    termInv: termScale > 0.05 ? Math.round(1000 / termScale) / 1000 : 1
  };
}

// 生成一天光线色带的 CSS linear-gradient。
// 横轴表达「此刻到此刻之间天空由暗转亮再转暗」，是概览，不承担精确读数。
// tl 必须是 buildTimeline 的输出（含 key），否则查不到时刻会退化为纯色。
function buildDayRamp(tl) {
  // 与曲线图底色同一套色，保证色带和下面两张图说的是同一件事
  const night = rgbaOf(chart.BAND_COLOR.night);
  const glow = rgbaOf(chart.BAND_COLOR.glow);
  const blue = rgbaOf(chart.BAND_COLOR.blue);
  const golden = rgbaOf(chart.BAND_COLOR.golden);
  const day = rgbaOf(chart.BAND_COLOR.day);

  const at = function (key) {
    for (const n of tl) if (n.key === key) return n.minutes / 1440 * 100;
    return null;
  };
  // 缺某一时段（如极昼）时该段跳过，由界面文案说明原因。
  const stops = [];
  const add = function (pct, color) {
    if (pct === null || pct < 0 || pct > 100) return;
    stops.push({ pct: Math.round(pct * 10) / 10, color: color });
  };

  // CSS 渐变的语义是「到这个位置变成该色」，所以每个色标要写「进入该档的时刻」，
  // 不是「离开的时刻」。上一版把 goldenDawn/goldenDusk 写反了，
  // 结果白昼色落在日出到日落之外——色带中间一段是反的。
  add(0, night);
  add(at('astroDawn'), glow);      // -18°：进入微光
  add(at('civilDawn'), blue);      // -6°：进入蓝调
  add(at('sunrise'), golden);      // 0°：进入黄金
  add(at('goldenDawn'), day);      // +6°：进入白昼
  add(at('goldenDusk'), golden);   // 回落到 +6°：出白昼
  add(at('sunset'), blue);         // 回落到 0°：出黄金
  add(at('civilDusk'), glow);      // -6°：出蓝调
  add(at('astroDusk'), night);     // -18°：天全黑
  add(100, night);

  if (stops.length < 2) return 'linear-gradient(90deg,' + night + ' 0%,' + night + ' 100%)';
  const body = stops.map(function (s) {
    return s.color + ' ' + s.pct + '%';
  }).join(',');
  return 'linear-gradient(90deg,' + body + ')';
}

// 横轴上只保留两个不会互相遮挡的标记：日出与日落。
  // 其余时刻由下方列表按行呈现，避免窄屏文字重叠。
  // align 用于把贴边的标记内收，防止文字被容器裁掉。
  function buildDayMarks(p, now) {
    const marks = [];
    const put = function (date, label) {
      if (!date) return;
      const pct = (date.getHours() * 60 + date.getMinutes()) / 1440 * 100;
      let align = '';
      if (pct < 8) align = 'left';
      else if (pct > 92) align = 'right';
      marks.push({
        label: label,
        time: astro.fmt(date),
        pct: Math.round(pct * 10) / 10,
        align: align
      });
    };
    put(p.sunrise, '日出');
    put(p.sunset, '日落');
    return marks;
  }

// #rrggbb → rgba(r,g,b,1)。色带要写 rgba 形式：
// 测试按 rgba() 解析色标，且将来调透明度时不用改两处。
function rgbaOf(hex) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h, 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',1)';
}


// 供 tests/sky/ 复用，保证预览与真机渲染不会漂移。
// 小程序运行时不会走到这里。
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildDayRamp: buildDayRamp,
    buildDayMarks: buildDayMarks,
    buildKeyMoments: buildKeyMoments,
    buildCompare: buildCompare,
    moonShape: moonShape,
    moonAgeText: moonAgeText
  };
}