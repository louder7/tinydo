const api = require('../../data/api');
const nutrition = require('../../domain/nutrition');
const { calcNutrition } = nutrition;
const limits = require('../../domain/limits');
// 日期/餐别/记录时间戳的规则在二级页（pick）也要用，抽到 domain 共享。
// 不能让 pick 反向 require 本页面模块来拿函数——那会把这里的 Page({}) 注册冲掉。
const meta = require('../../domain/meal_meta');

const TYPE_LABEL = meta.TYPE_LABEL;
const TYPE_ORDER = meta.TYPE_ORDER;
const DEFAULT_TARGET = 2000;
const DEFAULT_WEIGHT = 100;

let keySeed = 0;
function nextKey() {
  keySeed += 1;
  return 'f' + keySeed;
}

// 库里有条目：按重量换算。手动自建、库里没有的条目：保留用户自己填的热量。
function withWeight(item, weightG) {
  const weight = Math.max(0, Math.round(Number(weightG) || 0));
  const next = Object.assign({}, item, { weightG: weight, _err: '' });
  if (next.needManual) {
    next.kcal = Math.max(0, Math.round(Number(item.kcal) || 0));
  } else {
    const n = calcNutrition(next.name, weight);
    if (!n) Object.assign(next, { kcal: 0, needManual: true, confidence: 'low', source: 'manual' });
    else Object.assign(next, { kcal: n.kcal, proteinG: n.proteinG, fatG: n.fatG, carbG: n.carbG, sugarG: n.sugarG, fiberG: n.fiberG, sodiumMg: n.sodiumMg, source: 'manual' });
  }
  return Object.assign(next, { weightText: String(weight), kcalText: String(next.kcal) });
}

// 输入框显示内容与数值解耦：非法输入留在框里提示，不悄悄改数值
function withText(item) {
  return Object.assign({}, item, {
    weightText: item.weightText == null ? String(item.weightG == null ? '' : item.weightG) : item.weightText,
    kcalText: item.kcalText == null ? String(item.kcal == null ? '' : item.kcal) : item.kcalText,
    _err: item._err || ''
  });
}

function sumTotal(items) {
  const totals = { kcal: 0, proteinG: 0, fatG: 0, carbG: 0 };
  (items || []).forEach(function (item) {
    totals.kcal += item.kcal || 0;
    totals.proteinG += item.proteinG || 0;
    totals.fatG += item.fatG || 0;
    totals.carbG += item.carbG || 0;
  });
  return totals;
}

function pad(n) { return n < 10 ? '0' + n : '' + n; }
function ymd(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function fmtTime(ts) {
  const d = new Date(ts);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}
// 只接受真实存在的日期：2023-02-30 这种"形状对但不存在"的串会被 JS 悄悄顺延，
// 必须挡掉，否则页面会显示一个永远没有记录的假日期。
function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2], 12);
  return ymd(d.getTime()) === value;
}
function dpr() {
  try { if (wx.getWindowInfo) return wx.getWindowInfo().pixelRatio || 2; } catch (e) {}
  return (wx.getSystemInfoSync && wx.getSystemInfoSync().pixelRatio) || 2;
}

// —— 记到哪一天：规则都在 domain/meal_meta（与二级页 pick 共用）——
// ymd / isValidDate 上面已定义，不重复声明别名。
const dateLabel = meta.dateLabel;
const defaultAddDate = meta.defaultAddDate;
const recordedAtFor = meta.recordedAtFor;

Page({
  data: {
    loading: true,
    hasData: false,
    target: DEFAULT_TARGET,
    remaining: 0,
    remainAbs: 0,
    over: false,
    ringPercent: 0,
    viewDate: '',
    isTodayView: true,
    day: { kcal: 0, proteinG: 0, fatG: 0, carbG: 0 },
    dayGroups: [],
    history: [],
    posterPath: '',
    // —— 记一餐清单（清单 + 保存，常驻本页）——
    items: [],
    totalKcal: 0,
    totalWeight: 0,
    // 餐别与日期由二级页（pick）选完回传，这里只保存并显示摘要
    mealType: 'lunch',
    mealTypeLabel: TYPE_LABEL.lunch,
    addDate: '',
    addDateLabel: '',
    // 搜索是通往二级页的入口（用户反馈：一来就点「手动添加」，
    // 结果库里没有、白花注意力）。把库规模写出来，让人知道先搜更划算。
    libSize: Object.keys(nutrition.NUTRITION).length,
    saving: false
  },

  onLoad(options) {
    // 日历点某一天进来时，只回看那一天
    const requested = options && options.date;
    this.viewDate = isValidDate(requested) ? requested : ymd(Date.now());
    const addDate = defaultAddDate(this.viewDate);
    this.setData({ addDate: addDate, addDateLabel: dateLabel(addDate) });
  },

  // 进二级页：把当前餐别与日期带过去（改的是同一餐，不要每次进来都重置）
  onOpenPick() {
    wx.navigateTo({
      url: '/food/pages/pick/pick?date=' + this.data.addDate + '&type=' + this.data.mealType
    });
  },

  // 二级页回传：加一样食物 + 它选好的日期/餐别
  onPickedFood(payload) {
    if (!payload) return;
    // 二级页也可能只改了日期/餐别而没选食物（改完直接返回），两种都要接住。
    // 所以先落日期/餐别，再看有没有食物——早退放在 patch 之后。
    const type = TYPE_ORDER.indexOf(payload.mealType) >= 0 ? payload.mealType : this.data.mealType;
    const dateCheck = meta.checkAddDate(payload.addDate || this.data.addDate);
    const patch = { mealType: type, mealTypeLabel: TYPE_LABEL[type] };
    if (dateCheck.ok) {
      patch.addDate = dateCheck.value;
      patch.addDateLabel = dateLabel(dateCheck.value);
    }
    if (!payload.food) {
      this.setData(patch);
      return;
    }
    const food = payload.food;
    const item = {
      _key: nextKey(), name: food.name, weightG: DEFAULT_WEIGHT,
      confidence: 'medium', source: 'manual', needManual: !!food.needManual,
      kcal: food.kcal || 0, proteinG: food.proteinG || 0, fatG: food.fatG || 0, carbG: food.carbG || 0
    };
    this.applyItems(this.data.items.concat([withWeight(withText(item), DEFAULT_WEIGHT)]));
    this.setData(patch);
    wx.showToast({ title: '已加入，可改重量', icon: 'none', duration: 1200 });
  },

  onShow() {
    // 必须把加载 Promise 透出去：否则调用方（含回归测试）等不到数据，首屏只能读到 loading=true
    return this.loadMeals();
  },

  loadMeals() {
    const that = this;
    this.setData({ loading: true });
    return Promise.all([api.listMeals(), api.getPref()]).then(function (arr) {
      that.derive(arr[0], arr[1].dailyKcalTarget || DEFAULT_TARGET);
    }).catch(function (err) {
      that.setData({ loading: false });
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    });
  },

  derive(list, target) {
    const that = this;
    target = target || DEFAULT_TARGET;
    const viewDate = this.viewDate || ymd(Date.now());
    const dayGroups = {};
    const historyMap = {};
    const day = { kcal: 0, proteinG: 0, fatG: 0, carbG: 0 };

    (list || []).forEach(function (m) {
      m._time = fmtTime(m.recordedAt);
      m._typeLabel = TYPE_LABEL[m.mealType] || '餐';
      if (ymd(m.recordedAt) === viewDate) {
        (dayGroups[m.mealType] = dayGroups[m.mealType] || []).push(m);
        day.kcal += (m.totalKcal || 0);
        day.proteinG += (m.totalProteinG || 0);
        day.fatG += (m.totalFatG || 0);
        day.carbG += (m.totalCarbG || 0);
      } else {
        const key = ymd(m.recordedAt);
        (historyMap[key] = historyMap[key] || { date: key, kcal: 0, items: [] }).items.push(m);
        historyMap[key].kcal += (m.totalKcal || 0);
      }
    });

    const groups = TYPE_ORDER.filter(function (t) { return dayGroups[t] && dayGroups[t].length; })
      .map(function (t) { return { type: t, label: TYPE_LABEL[t], items: dayGroups[t] }; });
    const history = Object.keys(historyMap).sort().reverse().map(function (k) { return historyMap[k]; });

    const remaining = target - day.kcal;
    this.setData({
      loading: false,
      hasData: list && list.length > 0,
      viewDate: viewDate,
      isTodayView: viewDate === ymd(Date.now()),
      target: target,
      remaining: remaining,
      remainAbs: Math.abs(remaining),
      over: remaining < 0,
      ringPercent: target > 0 ? Math.min(100, Math.round(day.kcal / target * 100)) : 0,
      day: day,
      dayGroups: groups,
      history: history
    }, function () {
      that.drawRing();
      that.drawPoster();
    });
  },

  // 页面内环形图（Canvas 2D）
  drawRing() {
    const that = this;
    wx.createSelectorQuery().select('#ring').fields({ node: true, size: true }).exec(function (res) {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const w = res[0].width, h = res[0].height;
      const d = dpr();
      canvas.width = w * d; canvas.height = h * d;
      ctx.scale(d, d);
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2 - 9;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.lineWidth = 11; ctx.strokeStyle = '#f0e6da'; ctx.stroke();
      const pct = that.data.target > 0 ? Math.min(1, that.data.day.kcal / that.data.target) : 0;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
      ctx.lineWidth = 11; ctx.lineCap = 'round';
      ctx.strokeStyle = that.data.over ? '#e0532e' : '#df582e'; ctx.stroke();
      ctx.fillStyle = '#5a4a3a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 ' + Math.round(r * 0.46) + 'px sans-serif';
      ctx.fillText(String(that.data.day.kcal), cx, cy - 4);
      ctx.font = Math.round(r * 0.2) + 'px sans-serif'; ctx.fillStyle = '#9a8f82';
      ctx.fillText('/ ' + that.data.target, cx, cy + r * 0.42);
    });
  },

  // 分享海报（离屏 Canvas）：我的饮食日记。只在看今天时生成，避免张冠李戴。
  drawPoster() {
    const that = this;
    if (!this.data.isTodayView) return;
    wx.createSelectorQuery().select('#poster').fields({ node: true, size: true }).exec(function (res) {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const W = res[0].width, H = res[0].height;
      const d = dpr();
      canvas.width = W * d; canvas.height = H * d;
      ctx.scale(d, d);
      ctx.fillStyle = '#fffaf3'; ctx.fillRect(0, 0, W, H);

      // 顶部色条 + 标题
      ctx.fillStyle = '#df582e'; ctx.fillRect(0, 0, W, 60);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.font = '600 20px sans-serif';
      ctx.fillText('我的饮食日记', 18, 30);

      // 日期
      const now = new Date();
      const dateStr = now.getFullYear() + '.' + pad(now.getMonth() + 1) + '.' + pad(now.getDate());
      ctx.fillStyle = '#9a8f82'; ctx.textAlign = 'right'; ctx.font = '14px sans-serif';
      ctx.fillText(dateStr, W - 18, 30);

      // 环形图（居中偏上）
      const cx = W / 2, cy = 200, r = 78;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.lineWidth = 18; ctx.strokeStyle = '#f0e6da'; ctx.stroke();
      const pct = that.data.target > 0 ? Math.min(1, that.data.day.kcal / that.data.target) : 0;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
      ctx.lineWidth = 18; ctx.lineCap = 'round';
      ctx.strokeStyle = that.data.over ? '#e0532e' : '#df582e'; ctx.stroke();
      ctx.fillStyle = '#5a4a3a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 34px sans-serif';
      ctx.fillText(String(that.data.day.kcal), cx, cy - 6);
      ctx.font = '14px sans-serif'; ctx.fillStyle = '#9a8f82';
      ctx.fillText('of ' + that.data.target + ' kcal', cx, cy + r * 0.5);

      // 剩余/超出
      ctx.fillStyle = that.data.over ? '#e0532e' : '#3a8f5a';
      ctx.font = '600 16px sans-serif';
      const tip = that.data.over ? ('已超出 ' + that.data.remainAbs + ' kcal') : ('还可吃 ' + that.data.remainAbs + ' kcal');
      ctx.fillText(tip, cx, cy + r + 26);

      // 宏量一行
      const macros = '蛋白 ' + that.data.day.proteinG + 'g   脂肪 ' + that.data.day.fatG + 'g   碳水 ' + that.data.day.carbG + 'g';
      ctx.fillStyle = '#5a4a3a'; ctx.font = '15px sans-serif';
      ctx.fillText(macros, cx, cy + r + 52);

      // 今日餐别列表（最多 6 条）
      let y = cy + r + 92;
      ctx.textAlign = 'left'; ctx.fillStyle = '#b0a89e'; ctx.font = '13px sans-serif';
      ctx.fillText('今日记录', 18, y);
      y += 22;
      const names = [];
      that.data.dayGroups.forEach(function (g) {
        g.items.forEach(function (m) {
          const foodNames = (m.foods || []).map(function (f) { return f.name; }).join('、');
          names.push(g.label + ' ' + m._time + '  ' + foodNames + '  ' + m.totalKcal + 'kcal');
        });
      });      if (!names.length) {
        ctx.fillStyle = '#b0a89e';
        ctx.fillText('（还没有记录，去拍一餐吧）', 18, y);
      } else {
        names.slice(0, 6).forEach(function (line) {
          ctx.fillStyle = '#5a4a3a'; ctx.font = '14px sans-serif';
          ctx.fillText(line.length > 26 ? line.slice(0, 25) + '…' : line, 18, y);
          y += 22;
        });
      }

      // 底部品牌
      ctx.fillStyle = '#cbb89c'; ctx.textAlign = 'center'; ctx.font = '12px sans-serif';
      ctx.fillText('小事一下 · 卡路里记录', cx, H - 18);

      wx.canvasToTempFilePath({
        canvas: canvas,
        success: function (r) { that.setData({ posterPath: r.tempFilePath }); },
        fail: function () {}
      });
    });
  },

  onSetTarget() {
    const that = this;
    wx.showModal({
      title: '设置每日目标',
      editable: true,
      placeholderText: 'kcal，如 2000',
      content: String(this.data.target),
      success(r) {
        if (!r.confirm) return;
        const t = parseInt(r.content, 10);
        if (isNaN(t)) { wx.showToast({ title: '请输入数字', icon: 'none' }); return; }
        api.savePref(t).then(function () {
          that.loadMeals();
          wx.showToast({ title: '已保存', icon: 'success' });
        }).catch(function (err) {
          wx.showToast({ title: err.message || '保存失败', icon: 'none' });
        });
      }
    });
  },

  onDelete(e) {
    const id = e.currentTarget.dataset.id;
    const that = this;
    wx.showModal({
      title: '删除这条记录',
      content: '删除后不再显示在记录里（仍可追溯）。',
      confirmText: '删除',
      success(r) {
        if (!r.confirm) return;
        api.removeMeal(id).then(function () {
          that.loadMeals();
          wx.showToast({ title: '已删除', icon: 'success' });
        }).catch(function (err) {
          wx.showToast({ title: err.message || '删除失败', icon: 'none' });
        });
      }
    });
  },

  // onKeyword / onPick 已搬到二级页（food/pages/pick），搜索是那边的主题。
  // 这里只留清单的增删改与保存。

  onWeightInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    const raw = String(event.detail.value == null ? '' : event.detail.value);
    const items = this.data.items.slice();
    const item = items[index];
    if (!item) return;
    // 清空、非数字（abc / -50 / 1e5）都留在框里提示，数值保持上一次的有效值
    const check = raw === '' ? { ok: false, message: '请填重量' } : limits.checkWeight(raw);
    if (!check.ok) {
      items[index] = Object.assign({}, item, { weightText: raw, _err: check.message });
      this.setData({ items: items });
      return;
    }
    items[index] = withWeight(item, check.value);
    this.applyItems(items);
  },

  // 库里没有 / 需要按包装热量填
  onKcalInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    const raw = String(event.detail.value == null ? '' : event.detail.value);
    const items = this.data.items.slice();
    const item = items[index];
    if (!item) return;
    const check = raw === '' ? { ok: false, message: '请填热量' } : limits.checkKcal(raw, item.needManual);
    if (!check.ok) {
      items[index] = Object.assign({}, item, { kcalText: raw, _err: check.message });
      this.setData({ items: items });
      return;
    }
    items[index] = Object.assign({}, item, { kcal: check.value, kcalText: String(check.value), _err: '' });
    this.applyItems(items);
  },

  onRemove(event) {
    const index = Number(event.currentTarget.dataset.index);
    const items = this.data.items.slice();
    items.splice(index, 1);
    this.applyItems(items);
  },

  // 手动添加：搜索框下那行「搜不到，手动填 ›」直接调这里（不经二级页——
  // 用户已经明确要自己填了，再跳一次页只是绕路）。
  onCustom() {
    const that = this;
    wx.showModal({
      title: '手动添加',
      content: '',
      editable: true,
      placeholderText: '菜名，或「菜名 热量」如：卤肉饭 380',
      success(res) {
        if (!res.confirm) return;
        const raw = String(res.content || '').trim();
        if (!raw) return;
        const parts = raw.split(/\s+/);
        let name = raw;
        let kcal = null;
        if (parts.length > 1 && limits.parseInteger(parts[parts.length - 1]) !== null) {
          kcal = limits.parseInteger(parts.pop());
          name = parts.join(' ').trim();
        }
        if (!name) return;
        const item = {
          _key: nextKey(), name: name, weightG: DEFAULT_WEIGHT, kcal: kcal === null ? 0 : kcal,
          proteinG: 0, fatG: 0, carbG: 0, sugarG: 0, fiberG: 0, sodiumMg: 0,
          confidence: 'low', source: 'manual', needManual: kcal === null
        };
        if (kcal !== null) {
          // 用户给了热量就按他给的来（含「菜名 热量」一次输入），超限当场标红
          const check = limits.checkKcal(kcal, false);
          if (check.ok) { item.kcal = check.value; item.needManual = false; }
          else { item.kcal = 0; item.needManual = true; item._err = check.message; }
        } else {
          // 只写了菜名：先到库里模糊匹配，命中就按库算；没命中才让用户补热量
          const hit = nutrition.searchFoods(name, 1)[0];
          if (hit) {
            item.name = hit.name;
            item.confidence = 'medium';
            const n = calcNutrition(item.name, DEFAULT_WEIGHT);
            if (n) Object.assign(item, n, { needManual: false });
            else item.needManual = true;
          }
        }
        that.applyItems(that.data.items.concat([withText(item)]));
        wx.showToast({ title: item.needManual ? '还差热量，填上就能保存' : '已加入', icon: 'none', duration: 1600 });
      }
    });
  },

  applyItems(items) {
    this.setData({
      items: items,
      totalKcal: sumTotal(items).kcal,
      totalWeight: items.reduce(function (sum, item) { return sum + (item.weightG || 0); }, 0)
    });
  },

  // onMealType / onAddDate 已搬到二级页（food/pages/pick），那边才是选它们的地方。

  // 保存这一餐：校验 → 落库 → 清空清单并刷新
  onSave() {
    const that = this;
    if (!this.data.items.length) {
      wx.showToast({ title: '先选一样食物', icon: 'none' });
      return;
    }
    const blocked = this.data.items.filter(item => item._err)[0];
    if (blocked) {
      wx.showToast({ title: blocked._err || '先把标红的项改好', icon: 'none', duration: 1800 });
      return;
    }
    // 保存前用同一套边界再校验一遍，异常重量/热量不进云端
    const foods = limits.normalizeFoods(this.data.items);
    const check = limits.checkFoods(foods);
    if (!check.ok) {
      wx.showModal({ title: '还不能保存', content: check.message, showCancel: false });
      return;
    }
    // 记录时间同样先过一遍 limits（与 food-save 同一份规则）
    const addDate = this.data.addDate || defaultAddDate(this.viewDate);
    const recordedAt = recordedAtFor(addDate, this.data.mealType);
    const at = limits.checkRecordedAt(recordedAt, Date.now());
    if (!at.ok) {
      wx.showToast({ title: at.message, icon: 'none' });
      return;
    }
    if (this.data.saving) return;
    this.setData({ saving: true });
    const meal = {
      mealType: this.data.mealType,
      recordedAt: at.value,
      foods: foods,
      estimateBasis: 'manual',
      meta: { note: '' }
    };
    const savedDate = addDate;
    api.saveMeal(meal).then(function () {
      that.setData({ saving: false, keyword: '', results: [], searched: false, mealType: 'lunch' });
      that.applyItems([]);
      // 补记往日时把视图也切过去，否则记完看不到刚加的那一餐
      if (savedDate !== that.viewDate) {
        that.viewDate = savedDate;
        wx.pageScrollTo({ scrollTop: 0 });
      }
      wx.showToast({ title: '已记到' + dateLabel(savedDate), icon: 'none', duration: 1600 });
      return that.loadMeals();
    }).catch(function (err) {
      that.setData({ saving: false });
      wx.showModal({ title: '保存失败', content: err.message || '请重试', showCancel: false });
    });
  },

  onPickDate(e) {
    const date = e.currentTarget.dataset.date;
    if (!date) return Promise.resolve();
    this.viewDate = date;
    // 切换查看日期时，面板的「记到哪天」跟着走：从历史列表点某天补记，
    // 默认就该记到那天，而不是留在今天
    this.setData({ addDate: defaultAddDate(date), addDateLabel: dateLabel(defaultAddDate(date)) });
    wx.pageScrollTo({ scrollTop: 0 });
    return this.loadMeals();
  },

  onGoToday() {
    this.viewDate = ymd(Date.now());
    this.setData({ addDate: defaultAddDate(this.viewDate), addDateLabel: dateLabel(defaultAddDate(this.viewDate)) });
    return this.loadMeals();
  },

  onShareAppMessage() {
    const d = this.data;
    const tip = d.over ? ('已超出 ' + d.remainAbs + ' kcal') : ('还可吃 ' + d.remainAbs + ' kcal');
    return {
      title: '今日 ' + d.day.kcal + ' / ' + d.target + ' kcal，' + tip,
      path: '/food/pages/history/history',
      imageUrl: d.posterPath || ''
    };
  }
});
