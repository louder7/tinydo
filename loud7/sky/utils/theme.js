// 当前是不是深色模式。
//
// 为什么不写在 wxss 里：两张曲线图是 <canvas>，像素由 JS 一个一个画，
// wxss 的 @media 翻得了页面底色，翻不了画布里的像素。所以绘制侧得自己问一句。
//
// 两条路都要留：真机上 wx.getSystemInfoSync().theme 只有在 app.json 开了 darkmode
// 才给值；浏览器预览里没有这回事，得退回 matchMedia。
// 拿不到任何信号就当浅色——**猜错宁可维持原样，也不要把一张本来好的图画坏**。
function isDark() {
  if (typeof wx !== 'undefined' && wx && typeof wx.getSystemInfoSync === 'function') {
    try {
      const info = wx.getSystemInfoSync();
      if (info && info.theme) return info.theme === 'dark';
    } catch (e) { /* 拿不到就往下走 */ }
  }
  if (typeof window !== 'undefined' && window && typeof window.matchMedia === 'function') {
    try {
      return !!window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch (e) { return false; }
  }
  return false;
}

// 系统主题在页面开着的时候被切换。
// 微信侧只有 darkmode 打开后才有这个回调，之前没有也要能安全跳过。
// 返回「取消监听」的函数——页面卸载时交给调用方，别留着回调指着已销毁的 this。
function onThemeChange(cb) {
  if (typeof wx !== 'undefined' && wx && typeof wx.onThemeChange === 'function') {
    const handler = function (res) {
      if (res && typeof res.theme === 'string') cb(res.theme === 'dark');
    };
    wx.onThemeChange(handler);
    return function () {
      if (typeof wx.offThemeChange === 'function') wx.offThemeChange(handler);
    };
  }
  return function () {};
}

module.exports = {
  isDark: isDark,
  onThemeChange: onThemeChange
};
