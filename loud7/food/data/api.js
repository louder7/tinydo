// 卡路里记录：读写都走云函数。
// 读取必须走 food-list：小程序端 limit() 最大 20，客户端直读 meals 只能拿到最近 20 条，
// 历史页与日历/热力图要回看更长区间就不可能靠客户端查询做到。
function call(name, data) {
  return wx.cloud.callFunction({ name: name, data: data || {} }).then(function (res) {
    var r = res && res.result;
    if (!r) return Promise.reject(new Error('云函数无返回'));
    return r;
  });
}

// 用户当地时区偏移（UTC+8 → 480），交给服务端按"当地哪天"归集，不依赖云函数时区。
function tzOffset() {
  try { return -new Date().getTimezoneOffset(); } catch (e) { return 480; }
}

function isCollectionMissing(err) {
  return !!err && (err.errCode === -502005 || /not exist/i.test(String(err.errMsg || err.message || '')));
}

// 保存一条餐食记录（foods 已由搜索页/结果页换算好）
function saveMeal(meal) {
  return call('food-save', { meal: meal }).then(function (res) {
    if (!res.ok) throw new Error(res.message || '保存失败');
    return res;
  });
}

// 最近/区间内的餐食明细。options: { from:'YYYY-MM-DD', to:'YYYY-MM-DD', limit }
function listMeals(options) {
  var opts = options || {};
  return call('food-list', {
    mode: 'records',
    from: opts.from,
    to: opts.to,
    limit: opts.limit,
    tzOffset: tzOffset()
  }).then(function (res) {
    if (!res.ok) throw new Error(res.message || '读取失败');
    return res.meals || [];
  }).catch(function (err) {
    // 还没建集合（一条都没记过）= 空列表，而不是加载失败
    if (isCollectionMissing(err)) return [];
    throw err;
  });
}

// 按天聚合（给日历/热力图用）：返回 [{ date, count, kcal }]，一次可回看一年。
function listMealDays(from, to) {
  return call('food-list', { mode: 'days', from: from, to: to, tzOffset: tzOffset() }).then(function (res) {
    if (!res.ok) throw new Error(res.message || '读取失败');
    return res.days || [];
  }).catch(function (err) {
    if (isCollectionMissing(err)) return [];
    throw err;
  });
}

// 某一天的餐食明细（当日详情页用）
function listMealsOn(date) {
  return listMeals({ from: date, to: date, limit: 50 });
}

// 软删除：仅置 status=deleted，归属校验在服务端（food-remove）完成
function removeMeal(id) {
  if (!id) return Promise.reject(new Error('缺少记录 id'));
  return call('food-remove', { id: id }).then(function (res) {
    if (!res.ok) throw new Error(res.message || '删除失败');
    return res;
  });
}

// 每日 kcal 目标：get 返回目标（无则默认），set 写入服务端校验后的目标
function getPref() {
  return call('food-pref', { action: 'get' }).then(function (res) {
    if (!res.ok) throw new Error(res.message || '读取目标失败');
    return res;
  });
}
function savePref(target) {
  return call('food-pref', { action: 'set', dailyKcalTarget: target }).then(function (res) {
    if (!res.ok) throw new Error(res.message || '保存失败');
    return res;
  });
}

module.exports = {
  call: call,
  tzOffset: tzOffset,
  saveMeal: saveMeal,
  listMeals: listMeals,
  listMealDays: listMealDays,
  listMealsOn: listMealsOn,
  removeMeal: removeMeal,
  getPref: getPref,
  savePref: savePref
};
