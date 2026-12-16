// 高度角曲线图的绘制。
//
// 为什么用 canvas 而不是 SVG：SVG data URI 塞进 <image src> 在真机上**根本不渲染**。
// 月相球那张 PNG 贴图能正常显示，说明 <image> 本身没问题，是 SVG 那条路走不通
// （先后排除了体积、汉字转义、<path> 图元、<polyline> 接缝，四个假设全错，
//  真机始终空白一片，最后是整张图元集合都不认）。
// canvas 是小程序一等公民，不经过任何解析器，没有体积上限，抗锯齿还更好。
//
// 本文件不依赖 Page / wx，只吃一个 CanvasRenderingContext2D 兼容的 ctx，
// 所以同一份绘制代码能在真机 canvas 和浏览器预览 canvas 上跑，两边不会漂移。

// 天光色阶：由暗到亮，五档。
// 上一版七档全挤在一个蓝调里，相邻两档几乎分不出来——图例形同虚设。
// 这一版刻意让色相也跳：近黑 → 灰紫 → 正蓝 → 金橙 → 浅天蓝，
// 就算只看一眼也能说出「现在是第几档」。
const BAND_COLOR = {
  night: '#1f2540',   // 暗夜：太阳低于 -18°，天真正黑下来
  glow: '#4a4f7a',    // 微光：-18°~-6°，天边还有余光，但没有直射阳光
  blue: '#2f6fb8',    // 蓝调：-6°~0°，天空是深蓝色，城市夜景最好看
  golden: '#f0a03c',  // 黄金：0°~+6°，低角度暖光，人像最好看
  day: '#a9d0ea'      // 白昼：高于 +6°，正常白天
};

// 物理分段 → 用户分段。
// 天文/航海/民用是航海与观星的专业门槛，普通人没有体感，
// 所以图上折叠成上面五档；但它们是真实算出来的时刻，
// 在下方「光线渐变的几个时刻」列表里照样列出，只是配上人话说明。
const BAND_VIEW = {
  night: 'night',
  astro: 'glow',
  nautical: 'glow',
  blue: 'blue',
  civil: 'blue',
  golden: 'golden',
  day: 'day'
};

// 图例。五档一行排完，393px 宽的真机上还有余量。
const BAND_LEGEND = [
  { key: 'night', name: '暗夜' },
  { key: 'glow', name: '微光' },
  { key: 'blue', name: '蓝调' },
  { key: 'golden', name: '黄金' },
  { key: 'day', name: '白昼' }
].map(function (b) {
  return { color: BAND_COLOR[b.key], name: b.name };
});

// 坐标轴与地平线用的中性灰。底色从近黑跨到浅蓝，
// 深色的线在暗带上消失、浅色的线在亮带上消失，只有中性灰两头都看得见。
const AXIS = '#98a1b3';

// 曲线配色。太阳全程暖色，不用蓝——上一版太阳在地平线下用深蓝，
// 看着像月亮，用户提了。
// 更关键的是：太阳在地平线上时底色是白昼/黄金（浅色），线必须深；
// 月亮正好相反，它大多在夜里出现，那时底色是暗夜（深色），线必须浅。
// 「地平线下」那截同理反过来。这样两张图的线在任何底色上都看得清。
// 压边的规则只有一条：**亮芯配暗边，暗芯配亮边**。
// 反例：给深色芯配白边，白边太粗会把芯整个吞掉，两段曲线读起来一模一样。
const THEME_SUN = {
  up: '#d9601f', upHalo: 'rgba(255,255,255,0.80)',   // 暗芯 → 亮边
  down: '#f3cf9a', downHalo: 'rgba(0,0,0,0.34)',      // 亮芯 → 暗边
  glow: '#ffc266'
};
const THEME_MOON = {
  up: '#f2f7ff', upHalo: 'rgba(0,0,0,0.34)',        // 亮芯 → 暗边
  down: '#8496c4', downHalo: 'rgba(0,0,0,0.34)',     // 亮芯 → 暗边
  glow: '#eef3fc'
};

// 深色下只有两处颜色要翻，都落在**卡片底色**上（浅色时是白卡，深色时是深卡）。
//
// 中性灰的轴（上面的 AXIS）一个字不动：绘图区被天光色带满铺，
// 而那五档色是真实天色，深色下一模一样地画——夜间还是近黑、白昼还是浅天蓝。
// 中性灰「两头都看得见」成立的前提没变，改了反而把现在好好的图弄坏。
// 同理：色带半透明那一档透的是云，云在深色下透出的比例跟浅色一样（都不到一成），
// 所以白昼档不会像我想当然那样被深卡拖成一团灰泥。
const MARK_DARK = '#c9cfda';   // 图顶的时刻标注（日出 / 日落 / 月出 / 月落）
const TICK_DARK = '#8b939c';   // 时间刻度

// 设计坐标系。画布实际尺寸随屏宽变，按 contain 缩放居中。
const DESIGN_W = 320, DESIGN_H = 190;
const PAD_X = 12, PAD_TOP = 22, PAD_BOT = 24;

// 曲线上保留的点数（所有段合计）。
// 平滑靠两点，缺一不可：① 点够密（120 个点铺 296px ≈ 2.5px 一个，弦高约 0.01px）；
// ② lineJoin='round'——默认的 miter 接缝会在每个拐点支出小尖刺，
// 密集折线上串起来就是用户说的「棱角」。曲线本身是平滑的，棱角是画法作出来的。
const CURVE_PTS = 120;

// 把物理分段里显示色相同的相邻段并起来。
// 不并在 twilightBands 里：物理分段本身还要留给精确读数与测试。
function displayBands(bands) {
  const out = [];
  for (let i = 0; i < bands.length; i++) {
    const view = BAND_VIEW[bands[i].key] || 'night';
    const last = out[out.length - 1];
    if (last && last.key === view) last.to = bands[i].to;
    else out.push({ from: bands[i].from, to: bands[i].to, key: view });
  }
  return out;
}

// 一天的天空分段：由 dayPeriods 的时刻切出来，供曲线图做背景。
// 分段的含义来自 PRD D3 固定的太阳高度角门槛，这里不再重复定义角度。
//   黎明侧按太阳爬升排：-18 天文 → -12 航海 → -6 起蓝调 → -4 起民用 → 日出起黄金 → +6 起白昼
//   黄昏侧反过来。蓝调段是 civilDawn(-6°) 到 blueDawnEnd(-4°)，别写反。
// 每个元素是 { from, to, key }，key 决定配色；相邻同色会自动合并。
function twilightBands(p, condition) {
  const bands = [];
  const hourOf = function (d) {
    return d ? d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 : null;
  };
  const marks = [];
  const put = function (d, key) {
    const h = hourOf(d);
    if (h === null || !isFinite(h)) return;
    marks.push({ hour: h, key: key });
  };
  // 第二个参数是从该时刻起进入的状态。
  put(p.astroDawn, 'astro');
  put(p.nauticalDawn, 'nautical');
  put(p.civilDawn, 'blue');
  put(p.blueDawnEnd, 'civil');
  put(p.sunrise, 'golden');
  put(p.goldenDawn, 'day');
  put(p.goldenDusk, 'golden');
  put(p.sunset, 'civil');
  put(p.blueDuskStart, 'blue');
  put(p.civilDusk, 'nautical');
  put(p.nauticalDusk, 'astro');
  put(p.astroDusk, 'night');
  marks.sort(function (a, b) { return a.hour - b.hour; });

  // 极昼时全天都是白昼，不能默认补成天文夜
  const head = condition === 'polarDay' ? 'day' : 'night';
  const push = function (from, to, key) {
    if (to - from < 0.02) return; // 不足 1 分钟的碎段丢掉
    const last = bands[bands.length - 1];
    if (last && last.key === key) last.to = to;
    else bands.push({ from: from, to: to, key: key });
  };

  let cur = 0;
  let state = head;
  for (let i = 0; i < marks.length; i++) {
    if (marks[i].hour > cur) push(cur, Math.min(marks[i].hour, 24), state);
    cur = Math.min(marks[i].hour, 24);
    state = marks[i].key;
  }
  if (cur < 24) push(cur, 24, state);
  return bands;
}

// 把一天的高度角轨迹切成若干「连续段」：连续在地平线上的一段是一个 run，
// 在地平线下的一段是另一个 run，段与段之间不连。
//
// 为什么要按 run 画，不能把同侧的点堆在一起连一条线：
// **月亮一天可能升两次**（日落后升起、临晨前再落一次），
// 于是「在地平线上」的点其实是两段互不相连的弧。
// 堆在一起连，老代码会从 13:50 的点直接连到 23:00 的点，
// 在图上画出一条横穿整张图的水平线——那不是天体轨迹，是数据拼接的缝。
// 太阳一天只有一次升降所以看不出来，月亮几乎天天露馅。
//
// 段边界上插入按线性插值求出的 0° 交点，相邻两段共用它，
// 于是曲线仍然连续，跨越地平线处也不会断口。
function splitRuns(track) {
  const runs = [];
  let cur = null;
  for (let i = 0; i < track.length; i++) {
    const p = track[i];
    const above = p.altitude > 0;
    if (i > 0) {
      const prev = track[i - 1];
      if ((prev.altitude > 0) !== above) {
        const ratio = (0 - prev.altitude) / (p.altitude - prev.altitude);
        const cross = { hour: prev.hour + (p.hour - prev.hour) * ratio, altitude: 0 };
        if (cur) { cur.points.push(cross); runs.push(cur); }
        cur = { above: above, points: [cross] };
      }
    }
    if (!cur) cur = { above: above, points: [] };
    cur.points.push(p);
  }
  if (cur) runs.push(cur);
  return runs;
}

// 按各段点数比例分配抽稀预算，总数控制在 CURVE_PTS 上下。
// 按段独立抽稀会让长段吃掉全部预算，短段被抽成折线。
// 返回值仍然保留 above 标记——丢了它地上/地下会画反。
function thinRuns(runs, budget) {
  let total = 0;
  for (let i = 0; i < runs.length; i++) total += runs[i].points.length;
  return runs.map(function (r) {
    const n = r.points.length;
    if (n <= 3) return r;
    const want = Math.max(3, Math.round(budget * n / total));
    const k = Math.min(n, want);
    const out = [];
    for (let i = 0; i < k; i++) out.push(r.points[Math.round(i * (n - 1) / (k - 1))]);
    return { above: r.above, points: out };
  });
}

// 天空里的积云。原型 01「今天的光」卡片是这么画的：
// **整张云图放大后铺在图表底下，让它溢出绘图区**，两坨云从左右探出来、
// 中间留空给太阳和曲线。原图是 3:1 宽幅，直接按绘图区宽度铺会又扁又小——
// 原型里云明显是**放大后**贴的（用户原话：「整个云就贴图在图的中间，别人是放大后用的」）。
//
// 云必须在色带**之下**（原型就是云在下、色带压上去）：
// 我上一版画在色带之上，等于用云把色带糊掉——五档天光靠色带读，
// 云一压上去「微光/蓝调」那段就分不出来。
//
// 云图**必须已经 load 完**（有 naturalWidth）。没 load 好就整段跳过，
// 不能拿一张半张的往画布上糊：宁可没有云，也不要一坨被截断的色块。
const CLOUD_SCALE = 1.6// 放大倍数：3:1 铺满绘图区太扁，要放大；1.9 会糊满整个天空
const CLOUD_BOTTOM = 0.62      // 云脚落在绘图区高度的百分之几（原型约 0.62，下方留白给海面）
const CLOUD_ALPHA = 0.88

// 色带是**实色**，不是整条都半透明。
//
// 我为了「让云透出来」把整条色带都调成半透明（0.4），用户直接指出
// 「你直接把柱子透明度全调了，看都看不清楚」。原型里半透明的只有
// **中间白昼那一档**——那是天空，太阳照着的时段，允许云从里面透出来；
// 暗夜/微光/蓝调/黄金四档都是实色，因为那几档要靠色块本身读时刻，半透明就糊了。
// 所以按档给alpha：白昼半透明，其余全实。
const BAND_ALPHA = 1.0         // 暗夜 / 微光 / 蓝调 / 黄金：实色
const DAY_ALPHA = 0.5          // 白昼：半透明蓝天空，云从里面透出来


function drawCloudLayer(ctx, opts, geo) {
  const img = opts.cloudImage;
  if (!img || !img.naturalWidth) return;
  ctx.save();
  ctx.globalAlpha = opts.cloudAlpha == null ? CLOUD_ALPHA : opts.cloudAlpha;
  // **放大后居中铺，让它横向溢出绘图区**——这是原型的关键。
  // 原图 3:1 按绘图区宽铺出来又扁又小，两坨云挤在边上像贴纸；
  // 放大到1.9 倍并居中后，两侧各溢出约 45% 绘图区宽，
  // 云从图的两边探出来，中间正好留空给太阳和曲线。
  // 高度按原图比例跟着放大，云脚沉到地平线下一小段（像远处的云脚被地平线切住）。
  const w = geo.chartW * CLOUD_SCALE;
  const h = (w * img.naturalHeight) / img.naturalWidth;
  const x = geo.px + (geo.chartW - w) / 2;
  // 云脚按绘图区高度定位（不是贴地平线）——原型里云只占上半部，
  // 下方留白给海面和地平线，云和色带之间不能有缝。
  const y = geo.topY + geo.chartH * CLOUD_BOTTOM - h;
  ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

// 在 ctx 上画一张高度角曲线图。ctx 由调用方按 dpr 缩放好。
// opts: { track, nowPos, periods, condition, theme, width, height,
//         xFrom, xTo, marks, cloudImage }
//
// xFrom / xTo 是横轴范围（小时）。不传就是全天 0~24；传了就把轨迹、色带、刻度
// 全部裁到那个窗口。
// designW / designH 是设计坐标系尺寸。缩放比 = min(实际/设计)，
// 所以并排小图要把设计尺寸设成接近实际像素数，否则字会被缩得看不清。
// 纵轴范围也只按窗口内的点算，所以放大窗口里看得到细节。
// marks 是 [{ hour, label }]，画在图顶；挤在一起会自动错成上下两行。
// cloudImage 是已经 load 完的云图；没给或没 load 好就整段跳过。
// 返回 true 表示画成功。
function drawChart(ctx, opts) {
  const w = opts.width, h = opts.height;
  if (!ctx || !opts.track || !w || !h) return false;
  const DW = typeof opts.designW === 'number' ? opts.designW : DESIGN_W;
  const DH = typeof opts.designH === 'number' ? opts.designH : DESIGN_H;
  // 边距也随设计宽度缩一点，窄图上留白不至于把曲线挤没
  const PX = DW < 240 ? 8 : PAD_X;
  const theme = opts.theme;
  // 深色由调用方显式传（见 utils/theme.js）。不在这里自己猜：
  // 这张图也给月相复用，默认打开等于替别人做了个没人要求的决定。
  const dark = !!opts.dark;
  const nowPos = opts.nowPos;
  const xFrom = typeof opts.xFrom === 'number' ? opts.xFrom : 0;
  const xTo = typeof opts.xTo === 'number' ? opts.xTo : 24;
  if (!(xTo - xFrom > 0.2)) return false;

  // 轨迹裁到窗口。
  //
  // **这里只做裁剪，不做任何时间平移。** 窗口跨午夜时（xTo > 24 或 xFrom < 0）
  // 由调用方负责把轨迹扩到对应的日子——平移会撞车：
  // 第二天 12 点的数据平移 -24 就变成了「当天 12 点」，
  // 和真正的当天 12 点重影，曲线会出现锯齿。
  const track = opts.track.filter(function (p) {
    return p.hour >= xFrom - 1e-6 && p.hour <= xTo + 1e-6;
  });
  if (track.length < 2) return false;
  const hourOf = function (d) { return d.getHours() + d.getMinutes() / 60; };
  const nowHour = nowPos && nowPos.date ? hourOf(nowPos.date) : null;
  const nowInside = nowHour !== null && nowHour >= xFrom - 1e-6 && nowHour <= xTo + 1e-6;

  let min = Infinity, max = -Infinity;
  for (let i = 0; i < track.length; i++) {
    const a = track[i].altitude;
    if (a < min) min = a;
    if (a > max) max = a;
  }
  if (nowInside && typeof nowPos.altitude === 'number') {
    if (nowPos.altitude < min) min = nowPos.altitude;
    if (nowPos.altitude > max) max = nowPos.altitude;
  }
  if (min === max) return false;
  const chartH = DH - PAD_TOP - PAD_BOT;
  // 纵轴范围**以地平线为对称中心**，而不是把数据的上下极值各留 12% 余量。
  //
  // 之前按极值取值时，地下占 38%、天上占 62%，地平线落在偏下的位置，
  // 天空被压扁、曲线显得又高又尖。用户先说「把地平线的虚线升高一点」，
  // 接着说「整体的线条不要这么尖」——**这两条其实是同一件事**：
  // 取 ±max 对称范围后地平线正好落在图幅中间，天空和地下各占一半，
  // 同样的高度角跨度数变小，曲线自然变缓。
  const half = Math.max(Math.abs(max), Math.abs(min)) * 1.1;
  const lo = -half, hi = half;

  // 横轴：默认等比；给了 opts.spans 就走**单调三次插值（PCHIP）**的非等比映射。
  // 节点位置按 weight 分配（白天 50%、晨昏各 25%），
  // 但斜率在节点处平滑过渡，所以曲线在日出、日落两处**不会折角**——
  // 分段线性会在那里留下明显的拐点，用户原话：「没必要转弯」。
  // 刻度仍标真实小时，哪里被拉开看刻度间距就知道。
  const xOf = (function () {
    const plotW = DW - PX * 2;
    if (!opts.spans || opts.spans.length < 2) {
      return function (hour) {
        return PX + (hour - xFrom) / (xTo - xFrom) * plotW;
      };
    }
    const total = opts.spans.reduce(function (s, p) { return s + p.weight; }, 0);
    // 节点：每段的两端，x 按权重累加
    const t = [opts.spans[0].from];
    const xv = [0];
    let acc = 0;
    for (let i = 0; i < opts.spans.length; i++) {
      acc += opts.spans[i].weight / total * plotW;
      t.push(opts.spans[i].to);
      xv.push(acc);
    }
    const n = t.length - 1;
    // 割线斜率（像素 / 小时）
    const d = [];
    for (let i = 0; i < n; i++) {
      const h = t[i + 1] - t[i];
      d.push(h > 1e-9 ? (xv[i + 1] - xv[i]) / h : 0);
    }
    // 切线：端点用单边，内部用调和平均（Fritsch–Carlson）。
    // 调和平均保证映射始终单调——不会因为平滑过头而把曲线扭出多余的拐点。
    const m = [d[0]];
    for (let i = 1; i < n; i++) {
      m.push(d[i - 1] * d[i] > 0 ? 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) : 0);
    }
    m.push(d[n - 1]);
    return function (hour) {
      if (hour <= t[0]) return PX;
      if (hour >= t[n]) return PX + plotW;
      let i = 0;
      while (i < n - 1 && hour > t[i + 1]) i++;
      const h = t[i + 1] - t[i];
      if (h < 1e-9) return PX + xv[i];
      const s = (hour - t[i]) / h;
      const s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1;
      const h10 = s3 - 2 * s2 + s;
      const h01 = -2 * s3 + 3 * s2;
      const h11 = s3 - s2;
      return PX + h00 * xv[i] + h10 * h * m[i] + h01 * xv[i + 1] + h11 * h * m[i + 1];
    };
  })();
  const yOf = function (alt) { return PAD_TOP + (hi - alt) / (hi - lo) * chartH; };

  // 等比缩放居中：设计坐标系 320×190 放进实际画布
  const s = Math.min(w / DW, h / DH);
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.translate((w - DW * s) / 2, (h - DH * s) / 2);
  ctx.scale(s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. 云。原型 01「今天的光」卡片的天空里铺了一层柔和积云，
  //     **云在色带底下**，靠色带半透明盖上去透出来（不是压在色带之上——
  //     那样等于用云把色带糊掉，五档天光就分不出来了）。
  //     图的构图是两侧高中间低，正午（曲线最高点）落在中间那片空白里，
  //     天然不跟曲线打架——这也是不再手画云的原因。
  //     顺序很关键：先铺云（铺满整个绘图区当地形），再压色带。
  drawCloudLayer(ctx, opts, {
    px: PX, chartW: DW - PX * 2, chartH: chartH, topY: PAD_TOP, horizonY: yOf(0)
  });

  // 2. 背景天光。物理七档先折叠成用户五档，再裁到窗口内。
  //    窗口跨过 24 点时，把后一天的同一批分段整体 +24 接上去。
  //    色带以 BAND_ALPHA 半透明压下，云才能从里面透出来。
  const raw = displayBands(twilightBands(opts.periods || {}, opts.condition));
  const bands = raw.slice();
  if (xTo > 24) {
    for (let i = 0; i < raw.length; i++) {
      if (raw[i].to + 24 > xFrom && raw[i].from + 24 < xTo) {
        bands.push({ from: raw[i].from + 24, to: raw[i].to + 24, key: raw[i].key });
      }
    }
  }
  if (xFrom < 0) {
    for (let i = 0; i < raw.length; i++) {
      if (raw[i].to - 24 > xFrom && raw[i].from - 24 < xTo) {
        bands.push({ from: raw[i].from - 24, to: raw[i].to - 24, key: raw[i].key });
      }
    }
  }
  // 跨午夜时同一天的两段会首尾相接（今天的 20~24 和「今天+24」的 24~28）。
  // 两块同色矩形各自抗锯齿，接缝上会留下一道可见的细线——合并掉。
  bands.sort(function (a, b) { return a.from - b.from; });
  for (let i = bands.length - 1; i > 0; i--) {
    if (bands[i].key === bands[i - 1].key && bands[i].from <= bands[i - 1].to + 1e-6) {
      bands[i - 1].to = Math.max(bands[i - 1].to, bands[i].to);
      bands.splice(i, 1);
    }
  }
  const edges = [];
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const from = Math.max(b.from, xFrom);
    const to = Math.min(b.to, xTo);
    if (to - from <= 0) continue;
    // **按档给透明度**：只有白昼档半透明（那是天空，太阳照着，云透出来），
    // 其余四档实色。我上一轮把整条色带都调成 0.4，用户直接指出
    // 「你直接把柱子透明度全调了，看都看不清楚」——那四档要靠色块本身读时刻。
    ctx.globalAlpha = b.key === 'day' ? DAY_ALPHA : BAND_ALPHA;
    ctx.fillStyle = BAND_COLOR[b.key] || BAND_COLOR.night;
    ctx.fillRect(xOf(from), PAD_TOP, xOf(to) - xOf(from), chartH);
    ctx.globalAlpha = 1;
    // 只画真正的天光转折点。0 点 / 24 点是「一天」的接缝，
    // 不是一次暮光交接，跨午夜窗口里画它会多出一根假竖线。
    const isSeam = Math.abs(b.from % 24) < 1e-6 || Math.abs(b.from % 24 - 24) < 1e-6;
    if (!isSeam && b.from > xFrom && b.from < xTo) edges.push(b.from);
  }
  // 档位边界画一根极淡的竖线：颜色拉得开，但「黎明到哪、黄昏从哪开始」
  // 还是得有条线才看得出位置。
  if (edges.length) {
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let i = 0; i < edges.length; i++) {
      ctx.moveTo(xOf(edges[i]), PAD_TOP);
      ctx.lineTo(xOf(edges[i]), PAD_TOP + chartH);
    }
    ctx.stroke();
  }

  // 2. 地平线
  ctx.strokeStyle = AXIS;
  ctx.lineWidth = 0.9;
  ctx.globalAlpha = 0.9;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(PX, yOf(0));
  ctx.lineTo(DW - PX, yOf(0));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // 3. 曲线：按「连续在地平线上/下」分段画，段间不连（见 splitRuns 的说明）。
  //    每段先描一层反差色的粗边（地图上的「压边」），再画本体。
  //    底色从近黑一路跨到浅蓝，单靠线本身的颜色总会有一段糊掉；
  //    压边取本体的反差色——深色芯配白边，在暗底上是边在起作用，
  //    在亮底上是芯在起作用，两头都看得清。
  //    反例：给深色芯配白边，白边太粗会把芯整个吞掉，两段读起来一模一样。
  //    lineJoin='round' 不能省：默认 miter 会在每个拐点支出小尖刺。
  const runs = thinRuns(splitRuns(track), CURVE_PTS);
  for (let i = 0; i < runs.length; i++) {
    const pts = runs[i].points;
    if (pts.length < 2) continue;
    ctx.beginPath();
    for (let j = 0; j < pts.length; j++) {
      const x = xOf(pts[j].hour), y = yOf(pts[j].altitude);
      if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = runs[i].above ? theme.upHalo : theme.downHalo;
    ctx.lineWidth = 4.6;
    ctx.stroke();
    ctx.strokeStyle = runs[i].above ? theme.up : theme.down;
    ctx.lineWidth = runs[i].above ? 2.4 : 1.8;
    ctx.stroke();
  }

  // 4. 图顶的关键时刻标注（日出 / 日落 / 月出 / 月落）。
  //    「竖虚线 + 文字」，文字横向夹在画布内，两根挨太近就错成上下两行。
  if (opts.marks) {
    const rowEnds = [];
    opts.marks.forEach(function (mk) {
      if (!(mk.hour >= xFrom && mk.hour <= xTo)) return;
      const x = xOf(mk.hour);
      const tw = mk.label.length * 10 + 6;
      const left = Math.max(PX, Math.min(x - tw / 2, DW - PX - tw));
      let row = 0;
      while (rowEnds[row] !== undefined && left < rowEnds[row] + 4) row++;
      rowEnds[row] = left + tw;
      const yTop = PAD_TOP - 8 + row * 12;
      ctx.strokeStyle = AXIS;
      ctx.lineWidth = 0.8;
      ctx.globalAlpha = 0.65;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(x, yTop + 3);
      ctx.lineTo(x, PAD_TOP + chartH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // 标注文字在图顶、刻度在图底，两处都落在卡片底色上，深色必须跟着翻
      ctx.fillStyle = dark ? MARK_DARK : '#39404a';
      ctx.font = '10px sans-serif';
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(mk.label, left, yTop);
    });
  }

  // 5. 此刻：一个发光的亮点——外圈柔光 + 光环 + 白热芯。
  //    不要用红点：红点在暖金曲线上像颗图钉，也跟整个页面的暖色系打架。
  //    落在窗口外就不画，缩小窗口时不会莫名其妙冒一个点。
  if (nowInside) {
    const cx = xOf(nowHour), cy = yOf(nowPos.altitude);
    // 竖虚线用中性灰：它要横跨近黑的暗夜与浅蓝的白昼，本体色在黄金档上会消失
    ctx.strokeStyle = AXIS;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.8;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, PAD_TOP);
    ctx.lineTo(cx, PAD_TOP + chartH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    // 三层发光。半径给得足——这是图上唯一的「现在」，太小就没人看得见。
    ctx.fillStyle = theme.glow;
    ctx.globalAlpha = 0.15;
    ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.38;
    ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = theme.glow;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 7.5, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
  }

  // 6. 时间刻度。落在色块之外的卡片底色上，用深一点的灰。
  //    等比轴：步长随总宽度变，免得刻度挤在一起。
  //    分段轴：逐段算步长（晨昏段窄，白天段宽，步长本来就该不同），
  //    并且标的都是真实小时——哪里被拉开了，看刻度间距就知道。
  //    跨过 24 点的窗口要把 26 时显示成「02 时」，否则会看到 26 这种怪数字。
  const label = function (t) {
    let hh = Math.round(t);
    if (hh >= 24) {
      if (Math.round(t) === 24) return '24时';
      hh -= 24;
    }
    return (hh < 10 ? '0' : '') + hh + '时';
  };
  const ticks = [];
  const pushTick = function (t) {
    for (let i = 0; i < ticks.length; i++) {
      if (Math.abs(ticks[i] - t) < 0.02) return; // 段边界会重复，去掉
    }
    ticks.push(t);
  };
  if (opts.spans && opts.spans.length > 1) {
    for (let i = 0; i < opts.spans.length; i++) {
      const sp = opts.spans[i];
      const hours = sp.to - sp.from;
      if (hours <= 0.2) continue;
      const step = hours <= 2 ? 1 : hours <= 5 ? 2 : 3;
      for (let t = Math.ceil(sp.from / step) * step; t < sp.to - 1e-6; t += step) {
        pushTick(t);
      }
    }
  } else {
    const spanH = xTo - xFrom;
    const step = spanH <= 3.2 ? 1 : spanH <= 7 ? 2 : spanH <= 13 ? 3 : 6;
    for (let t = Math.ceil(xFrom / step) * step; t <= xTo + 1e-6; t += step) {
      pushTick(t);
    }
  }
  ctx.fillStyle = dark ? TICK_DARK : '#6b7280';
  ctx.font = '9px sans-serif';
  ctx.textBaseline = 'alphabetic';
  ticks.forEach(function (t) {
    const x = xOf(t);
    const head = x - PX < 14;
    const tail = DW - PX - x < 14;
    ctx.textAlign = head ? 'left' : (tail ? 'right' : 'center');
    ctx.fillText(label(t), head ? PX : (tail ? DW - PX : x), DH - 7);
  });

  ctx.restore();
  return true;
}

module.exports = {
  BAND_COLOR: BAND_COLOR,
  BAND_VIEW: BAND_VIEW,
  BAND_LEGEND: BAND_LEGEND,
  AXIS: AXIS,
  THEME_SUN: THEME_SUN,
  THEME_MOON: THEME_MOON,
  DESIGN_W: DESIGN_W,
  DESIGN_H: DESIGN_H,
  CURVE_PTS: CURVE_PTS,
  twilightBands: twilightBands,
  displayBands: displayBands,
  splitRuns: splitRuns,
  thinRuns: thinRuns,
  drawChart: drawChart
};
