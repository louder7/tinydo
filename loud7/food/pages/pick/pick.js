// 记一餐的二级页：选日期 + 选餐别 + 搜食物，选中一样就回记录页。
// 为什么要二级页（2026-10-04）：日期与餐别是「这一餐属于谁」的元信息，
// 与「这一餐吃了什么」是两类决策。混在一页时搜索框上方压着四颗餐别按钮 + 一个日期
// 选择器，真正高频的「搜食物」被挤到中间。现在把它们收进本页，
// 记录页只剩清单与保存。
const nutrition = require('../../domain/nutrition');
const limits = require('../../domain/limits');
const meta = require('../../domain/meal_meta');

Page({
  data: {
    // 日期
    addDate: '',
    addDateLabel: '',
    addDateNote: '',
    dateMin: '',
    dateMax: '',
    // 餐别
    mealType: 'lunch',
    types: meta.TYPE_ORDER.map(function (t) {
      return { type: t, label: meta.TYPE_LABEL[t] };
    }),
    // 搜索
    keyword: '',
    results: [],
    searched: false,
    libSize: 0
  },

  onLoad(options) {
    const opts = options || {};
    // 记录页把当前选择带进来（改的是同一餐，不要每次进来都重置成默认值）。
    // query 是外部输入，checkAddDate 独立复检一遍。
    const dateCheck = meta.checkAddDate(opts.date);
    const addDate = dateCheck.ok ? dateCheck.value : meta.defaultAddDate(opts.date);
    const mealType = meta.TYPE_ORDER.indexOf(opts.type) >= 0 ? opts.type : 'lunch';
    const win = meta.dateWindow();
    this.setData({
      addDate: addDate,
      addDateLabel: meta.dateLabel(addDate),
      addDateNote: meta.addDateNote(),
      dateMin: win.min,
      dateMax: win.max,
      mealType: mealType,
      libSize: Object.keys(nutrition.NUTRITION).length
    });
  },

  onAddDate(e) {
    const check = meta.checkAddDate(String((e.detail && e.detail.value) || ''));
    if (!check.ok) {
      wx.showToast({ title: check.message, icon: 'none' });
      return;
    }
    this.setData({ addDate: check.value, addDateLabel: meta.dateLabel(check.value) });
  },

  onMealType(e) {
    this.setData({ mealType: e.currentTarget.dataset.type });
  },

  onKeyword(e) {
    const keyword = String(e.detail.value || '').trim();
    this.setData({
      keyword: keyword,
      results: keyword ? nutrition.searchFoods(keyword, 20) : [],
      searched: !!keyword
    });
  },

  // 选一样 → 回记录页加进清单。日期与餐别一并回传（用户可能顺手改过）。
  onPick(e) {
    const hit = this.data.results[Number(e.currentTarget.dataset.index)];
    if (!hit) return;
    this.back({ name: hit.name, kcal: hit.kcal, proteinG: hit.proteinG, fatG: hit.fatG, carbG: hit.carbG });
  },

  // 手动添加也在本页做：搜索是这一页的主题，"库里没有"是搜索的自然延续，
  // 让用户先回记录页再找手动入口是多余的往返。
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
        // 只写了菜名：先到库里模糊匹配，命中就按库算（回记录页后仍可改重量）
        const item = { name: name, kcal: kcal === null ? 0 : kcal, needManual: kcal === null };
        if (kcal === null) {
          const hit = nutrition.searchFoods(name, 1)[0];
          if (hit) Object.assign(item, { name: hit.name, kcal: hit.kcal, proteinG: hit.proteinG, fatG: hit.fatG, carbG: hit.carbG, needManual: false });
        }
        that.back(item);
      }
    });
  },

  back(item) {
    // 先取上一页实例再返回：navigateBack 的 success 回调触发时本页已出栈，
    // getCurrentPages 里 pages[length-1] 就是上一页，顺序不能反。
    // 不用 eventChannel：它要在 navigateTo 时预先注册 success 回调，
    // 而这里是"用户选完才确定有结果"。
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    const prev = pages.length >= 2 ? pages[pages.length - 2] : null;
    wx.navigateBack({
      fail() { /* 页面栈里没有上一页：留在本页，不静默失败 */ }
    });
    if (prev && prev.onPickedFood) {
      prev.onPickedFood({
        food: item,
        addDate: this.data.addDate,
        addDateLabel: this.data.addDateLabel,
        mealType: this.data.mealType
      });
    }
  }
});
