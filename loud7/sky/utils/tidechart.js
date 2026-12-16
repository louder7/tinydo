// 潮位曲线图的绘制。
//
// 为什么不复用 chart.js：那张图认的是天光分档、地平线与「线上/下」三段语义，
// 潮位图一个都没有（潮位是绝对水位，没有地平线这个天然参照）。
// 硬塞进去要把 chart.js 改成一堆 if，两边都会坏。
//
// 与 chart.js 同一约定：只吃一个 CanvasRenderingContext2D 兼容的 ctx，
// 不依赖 Page / wx，所以同一份代码能在真机 canvas 和浏览器预览 canvas 上跑。
//
// 数据口径：points 的 hour 是**当日的 0~24 小时**（跨午夜的那个 00:00 记 24），
// level 是相对平均海面的潮高（米）。两者都由页面侧从 tide.day() 的 series 换算，
// 本模块只负责画，不碰 Date。

// 与 chart.js 的 BAND_COLOR 取同一组色：潮汐页不该另起一套配色。
const COLOR = {
  line: '#2f6fb8',                     // 曲线本体：蓝（= BAND_C.blue）
  fillTop: 'rgba(47,111,184,0.24)',    // 线下浅蓝面积填充的顶部
  fillBottom: 'rgba(47,111,184,0.02)', // 到底部淡出
  low: '#2f6fb8',                      // 低潮点：蓝
  high: '#f0a03c',                     // 高潮点：琥珀（= BAND_C.golden）
  now: '#df582e',                      // 此刻 + 峰值胶囊：页面暖色强调
  grid: '#e8eef6',
  axis: '#dfe6ee',
  label: '#6b7280',
  unit: '#9aa1ab',
  pillText: '#ffffff',
  ring: '#ffffff'
};

// 深色下的同一套笔。
//
// 只翻落在**卡片底色**上的那几样：网格、横轴、刻度读数、单位。
// 曲线本体（蓝）、低潮（蓝）、高潮（琥珀）、此刻/峰值（强调橙）一个都不动——
// 它们和图例里那几颗圆点是一一对应的，那几颗圆点是 wxss 画在页面上的，
// wxss 翻得过去，这里也得跟着翻才对得上；反过来这里改了那边就会打架。
// fillTop/fillBottom 同理不动：浅底上是一片极淡的蓝雾，深底上是一片极淡的深蓝，
// 清淡程度本来就相当，没必要为了让谁「更明显」去动水位本体。
//
// 这里不能像天象曲线那样连坐标轴中性灰一起翻：潮位图没有地平线，
// 图表里那条基准线就是网格本身，它得继续退到后面，不能抢曲线的戏。
const COLOR_DARK = {
  line: '#2f6fb8',
  fillTop: 'rgba(47,111,184,0.24)',
  fillBottom: 'rgba(47,111,184,0.02)',
  low: '#2f6fb8',
  high: '#f0a03c',
  now: '#df582e',
  grid: '#2b313a',
  axis: '#3a424d',
  label: '#8b939c',
  unit: '#7f8894',
  pillText: '#ffffff',
  ring: '#ffffff'
};

// 设计坐标系。画布实际尺寸随屏宽变，按 contain 缩放居中（与 chart.js 同法）。
const DESIGN_W = 320, DESIGN_H = 150;
const PAD_L = 30, PAD_R = 8, PAD_TOP = 26, PAD_BOT = 22;
const TAU = Math.PI * 2;

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

// 纵轴刻度间隔取「好看的数」。潮差通常 1~4 米，所以候选里保留 0.25 / 0.5。
// 目标 4 条线，多了会糊成一片，少了读不出水位。
function niceStep(range) {
  const raw = range / 4;
  const cands = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20];
  for (let i = 0; i < cands.length; i++) {
    if (raw <= cands[i]) return cands[i];
  }
  return 20;
}

function fmtTick(v, step) {
  return step < 1 ? v.toFixed(1) : String(Math.round(v));
}

function hourLabel(t) {
  const hh = Math.round(t);
  return (hh < 10 ? '0' : '') + hh + '时';
}

// 在 ctx 上画一张潮位曲线图。ctx 由调用方按 dpr 缩放好。
//
// opts: { points, extremes, nowHour, nowLevel, peak, width, height,
//         designW, designH }
//
// points    [{ hour, level }]，hour 0~24，至少两个点
// extremes  [{ hour, level, high }]，画在曲线上的圆点
// nowHour / nowLevel  此刻的位置；不传或落在 0~24 之外就不画
// peak      { hour, level, label }，当天最高的那一个高潮，画橙色胶囊标注
//
// 返回 true 表示画成功；数据不足或拿不到尺寸时返回 false 不抛错，
// 由页面降级隐藏这张卡——绝不画半张或空白画布。
function drawTideChart(ctx, opts) {
  const w = opts && opts.width, h = opts && opts.height;
  if (!ctx || !w || !h) return false;

  const pts = ((opts && opts.points) || []).filter(function (p) {
    return p && isFinite(p.hour) && isFinite(p.level);
  });
  if (pts.length < 2) return false;

  // 深色由调用方显式传（见 utils/theme.js），这里不自己猜主题
  const C = opts && opts.dark ? COLOR_DARK : COLOR;

  const DW = typeof opts.designW === 'number' ? opts.designW : DESIGN_W;
  const DH = typeof opts.designH === 'number' ? opts.designH : DESIGN_H;
  const PX = DW < 240 ? 8 : PAD_L;
  const plotW = DW - PX - PAD_R;
  const plotH = DH - PAD_TOP - PAD_BOT;
  if (plotW <= 24 || plotH <= 24) return false;

  // 纵轴范围：当日极值各留 12% 余量。
  // **不强制以 0 为对称中心**——潮位是绝对水位，不像高度角有地平线这个参照。
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].level < lo) lo = pts[i].level;
    if (pts[i].level > hi) hi = pts[i].level;
  }
  if (!isFinite(lo) || !isFinite(hi)) return false;
  if (hi - lo < 0.05) { lo -= 0.5; hi += 0.5; } // 平潮：给一条能画出来的带
  const padY = (hi - lo) * 0.12;
  lo -= padY;
  hi += padY;

  const xOf = function (hour) { return PX + hour / 24 * plotW; };
  const yOf = function (level) { return PAD_TOP + (hi - level) / (hi - lo) * plotH; };
  const bottom = PAD_TOP + plotH;

  const s = Math.min(w / DW, h / DH);
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.translate((w - DW * s) / 2, (h - DH * s) / 2);
  ctx.scale(s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. 横向网格 + 纵轴读数。潮位图不画竖向网格：
  //    横轴是等比的 24 小时，竖线除了添乱没有别的信息。
  const step = niceStep(hi - lo);
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
    ticks.push(Math.round(v * 100) / 100);
  }
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < ticks.length; i++) {
    const y = yOf(ticks[i]);
    ctx.moveTo(PX, y);
    ctx.lineTo(DW - PAD_R, y);
  }
  ctx.stroke();
  // 横轴（图幅底边）比网格实一点，给曲线一个落脚处
  ctx.strokeStyle = C.axis;
  ctx.beginPath();
  ctx.moveTo(PX, bottom);
  ctx.lineTo(DW - PAD_R, bottom);
  ctx.stroke();

  ctx.fillStyle = C.label;
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < ticks.length; i++) {
    ctx.fillText(fmtTick(ticks[i], step), PX - 6, yOf(ticks[i]));
  }

  // 纵轴单位。写在图幅左上角，和 chart.js 一样不占绘图区。
  // 写成「潮高(m)」不带空格，宽度刚好压在 PX 之内，不会压到峰值胶囊。
  ctx.fillStyle = C.unit;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '10px sans-serif';
  ctx.fillText('潮高(m)', 0, PAD_TOP - 12);

  // 2. 线下浅蓝面积填充。到底部闭合而不是贴着曲线，才有「一片水位」的观感。
  const grad = ctx.createLinearGradient(0, PAD_TOP, 0, bottom);
  grad.addColorStop(0, C.fillTop);
  grad.addColorStop(1, C.fillBottom);
  ctx.beginPath();
  ctx.moveTo(xOf(pts[0].hour), bottom);
  for (let i = 0; i < pts.length; i++) {
    ctx.lineTo(xOf(pts[i].hour), yOf(pts[i].level));
  }
  ctx.lineTo(xOf(pts[pts.length - 1].hour), bottom);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // 3. 曲线。送进来的点已经是 30 分钟一个，密度够，直接连折线即可；
  //    lineJoin='round' 不能省——默认 miter 会在每个拐点支出小尖刺。
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const x = xOf(pts[i].hour), y = yOf(pts[i].level);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  // 4. 此刻：橙色实心点 + 一条竖虚线落到横轴。
  //    先画竖线再画点，点压在线上，不会被线切出一道口子。
  const nowHour = opts.nowHour, nowLevel = opts.nowLevel;
  const nowIn = isFinite(nowHour) && nowHour >= 0 && nowHour <= 24 && isFinite(nowLevel);
  if (nowIn) {
    const nx = xOf(nowHour), ny = yOf(nowLevel);
    ctx.strokeStyle = C.now;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(nx, ny);
    ctx.lineTo(nx, bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.now;
    ctx.beginPath();
    ctx.arc(nx, ny, 3.4, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = C.ring;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // 5. 极值点：低潮蓝、高潮琥珀，与图例一一对应。白圈让点从曲线上「浮」起来。
  const ex = opts.extremes || [];
  for (let i = 0; i < ex.length; i++) {
    const e = ex[i];
    if (!e || !isFinite(e.hour) || !isFinite(e.level)) continue;
    if (e.hour < 0 || e.hour > 24) continue;
    ctx.beginPath();
    ctx.arc(xOf(e.hour), yOf(e.level), 3.2, 0, TAU);
    ctx.fillStyle = e.high ? C.high : C.low;
    ctx.fill();
    ctx.strokeStyle = C.ring;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // 6. 峰值胶囊：只标当天最高的那一个高潮。
  //    胶囊底边固定悬在点上方 10px，下面一个小三角指回该点；
  //    横向夹在绘图区内，贴着左右边缘时不会被裁掉。
  if (opts.peak && isFinite(opts.peak.hour) && isFinite(opts.peak.level)) {
    const label = opts.peak.label || '';
    const px = xOf(opts.peak.hour), py = yOf(opts.peak.level);
    ctx.font = 'bold 10px sans-serif';
    const tw = ctx.measureText(label).width;
    const ph = 16, pw = tw + 14;
    let bx = px - pw / 2;
    bx = Math.max(0, Math.min(bx, DW - pw));
    let by = py - 10 - ph;
    if (by < 1) by = 1; // 点贴在顶边时胶囊往上顶，不越出设计框
    roundRect(ctx, bx, by, pw, ph, 8);
    ctx.fillStyle = C.now;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(px - 4, by + ph - 0.5);
    ctx.lineTo(px + 4, by + ph - 0.5);
    ctx.lineTo(px, Math.min(by + ph + 5, py - 1));
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.pillText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + pw / 2, by + ph / 2 + 0.5);
  }

  // 7. 横轴刻度：00 / 06 / 12 / 18 / 24 时，等比。
  //    贴边的两个改成左右对齐，否则「24时」会被设计框裁掉半截。
  ctx.fillStyle = C.label;
  ctx.font = '10px sans-serif';
  ctx.textBaseline = 'alphabetic';
  [0, 6, 12, 18, 24].forEach(function (t) {
    const x = xOf(t);
    const head = x - PX < 14;
    const tail = DW - PAD_R - x < 14;
    ctx.textAlign = head ? 'left' : (tail ? 'right' : 'center');
    ctx.fillText(hourLabel(t), head ? PX : (tail ? DW - PAD_R : x), DH - 7);
  });

  ctx.restore();
  return true;
}

module.exports = {
  COLOR: COLOR,
  DESIGN_W: DESIGN_W,
  DESIGN_H: DESIGN_H,
  niceStep: niceStep,
  drawTideChart: drawTideChart
};
