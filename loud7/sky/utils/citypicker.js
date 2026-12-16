// 城市选择与定位的共享行为。
//
// 天象页和潮汐页都要能让用户自由选城市——潮汐只看潮位表，
// 却不能选城市，等于「换个海边城市看看」这件事做不到。
//
// 逻辑只写在这里，两个页面各自 `Object.assign({}, citypicker.behavior, {...})` 合并进去。
// 页面必须实现 **applyCity(city, isDefault)**（写缓存 + 刷新自己的数据）与 **refresh()**。
//
// 为什么不共用 WXML 模板：<template> 的数据展开在真机上没法离线验证，
// 写错了就是两个页面的城市栏一起空白。标记在两页各留一份（20 行纯结构、无逻辑），
// 由 tests/sky/page.test.js 断言两份**逐字节一致**，漂移会被测试挡住。
// 样式在 styles/citypicker.wxss，两页 @import 同一份。
const location = require('./location.js');

// 打开选择器时先给的热门城市，省得用户一进来就面对空列表
const HOT = ['北京', '上海', '广州', '深圳', '杭州', '厦门', '青岛', '大连'];

const state = {
  usingDefault: true,   // 尚无缓存且定位失败，展示的是默认城市
  locateHint: '',       // 定位降级或超距时的说明
  canLocate: false,
  pickerOpen: false,
  keyword: '',
  candidates: [],
  showInput: false
};

const behavior = {
  onTogglePicker: function () {
    if (this.data.pickerOpen) {
      this.setData({ pickerOpen: false, keyword: '', candidates: [], showInput: false });
      return;
    }
    const self = this;
    const hot = [];
    HOT.forEach(function (name) {
      location.search(name).forEach(function (c) {
        if (hot.length < 8 && !hot.some(function (x) { return x.name === c.name; })) {
          hot.push(c);
        }
      });
    });
    this.setData({ pickerOpen: true, candidates: hot });
    // 延后聚焦：input 刚挂上时 focus 不生效
    setTimeout(function () { self.setData({ showInput: true }); }, 50);
  },

  onKeyword: function (e) {
    const kw = (e.detail && e.detail.value) || '';
    this.setData({
      keyword: kw,
      candidates: kw ? location.search(kw) : []
    });
  },

  onPickCity: function (e) {
    const idx = Number(e.currentTarget.dataset.index);
    const c = this.data.candidates[idx];
    if (!c) return;
    const profile = {
      name: c.name, province: c.province,
      lat: c.lat, lon: c.lon, savedAt: Date.now()
    };
    location.save(wx, profile);
    this.setData({
      pickerOpen: false, keyword: '', candidates: [], showInput: false,
      locateHint: '', usingDefault: false
    });
    this.applyCity(profile, false);
    wx.showToast({ title: '已切换到' + c.name, icon: 'none' });
  },

  onTapLocate: function () {
    this.doLocate(false);
  },

  // silent = 首次进入时的静默定位（失败不弹提示，只在页面上给一句话）
  doLocate: function (silent) {
    const self = this;
    location.locate(wx).then(function (res) {
      if (!res.ok) {
        self.setData({
          locateHint: res.reason === 'denied'
            ? '未获得位置权限，可手动选择城市'
            : '暂时无法获取位置，可手动选择城市'
        });
        if (!self.data.loaded) self.refresh();
        return;
      }
      const hit = location.nearest(res.lat, res.lon);
      if (!hit.matched) {
        const nearName = hit.city ? hit.city.name : '附近';
        self.setData({
          locateHint: '当前位置不在收录城市内（最近的' + nearName + '约 ' +
            hit.distanceKm + ' km），可手动选择'
        });
        if (!self.data.loaded) self.refresh();
        return;
      }
      const profile = {
        name: hit.city.name,
        province: hit.city.province,
        lat: hit.city.lat,
        lon: hit.city.lon,
        savedAt: Date.now()
      };
      location.save(wx, profile);
      self.setData({ locateHint: '', usingDefault: false });
      self.applyCity(profile, false);
      if (!silent) wx.showToast({ title: '已定位到' + profile.name, icon: 'none' });
    });
  },

  // 两页共用的进入流程：有缓存直接用；没有就先摆上默认城市再静默定位，
  // 避免白屏等定位。defaultCity 由页面自己定（天象页和潮汐页可以给不同的默认城市）。
  bootCity: function (defaultCity) {
    const cached = location.load(wx);
    if (cached) {
      this.setData({ canLocate: true });
      this.applyCity(cached, false);
      return;
    }
    this.setData({ canLocate: true });
    this.applyCity(defaultCity, true);
    this.doLocate(true);
  }
};

module.exports = { state: state, behavior: behavior, HOT: HOT };
