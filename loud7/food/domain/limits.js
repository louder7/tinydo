'use strict';

// 卡路里记录的输入边界。
// 这是手动通道唯一的事实来源：营养库只负责"每 100g 是多少"，边界由这里管。
// ⚠️ 页面上的拦截只是体验，不是安全控制：云函数 food-save 用同一份文件
// （`npm run sync:food` 复制到 cloudfunctions/food-save/limits.js）再校验一遍。
var LIMITS = {
  minWeightG: 1,       // 0 克等于没记，不能保存
  maxWeightG: 2000,    // 一餐一样食物超过 2kg 基本是输错了
  minKcal: 0,          // 白开水等确实可以是 0
  maxKcal: 5000,       // 单条超过 5000 kcal 基本是输错了
  minManualKcal: 1,    // 库里没有、由用户自己填的项，0 表示"还没填"
  maxFoods: 20,        // 一次最多记多少样
  maxNameLength: 40,
  // 补记窗口：历史页最多拉 300 条，往更早补记基本翻不到，等于白记；
  // food-list 一次最多回看 400 天，90 天是两者都够得着的保守值。
  maxBackDays: 90,
  // 端上 picker 本身不让选未来，服务端只多给 5 分钟容差兜客户端时钟偏差
  futureToleranceMs: 5 * 60 * 1000
};

// 只认纯整数：abc、-50、1e5、1.5 一律不算数字（避免 Number('1e5') 变成 100000）
function parseInteger(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  var text = String(value == null ? '' : value).trim();
  if (!/^\d{1,7}$/.test(text)) return null;
  return parseInt(text, 10);
}

// 全是数字但长得离谱时按"超范围"提示，而不是"不是数字"
function isHuge(text) {
  return /^\d{8,}$/.test(String(text == null ? '' : text).trim());
}

function checkWeight(value) {
  var weight = parseInteger(value);
  if (weight === null) {
    return isHuge(value) ? { ok: false, code: 'WEIGHT_OUT_OF_RANGE', message: '重量请填 ' + LIMITS.minWeightG + '–' + LIMITS.maxWeightG + ' 克' } : { ok: false, code: 'WEIGHT_INVALID', message: '重量请只填数字' };
  }
  if (weight < LIMITS.minWeightG || weight > LIMITS.maxWeightG) {
    return { ok: false, code: 'WEIGHT_OUT_OF_RANGE', message: '重量请填 ' + LIMITS.minWeightG + '–' + LIMITS.maxWeightG + ' 克' };
  }
  return { ok: true, value: weight };
}

function checkKcal(value, needManual) {
  var kcal = parseInteger(value);
  if (kcal === null) {
    return isHuge(value) ? { ok: false, code: 'KCAL_OUT_OF_RANGE', message: '单条热量最多 ' + LIMITS.maxKcal + ' kcal' } : { ok: false, code: 'KCAL_INVALID', message: '热量请只填数字' };
  }
  if (kcal > LIMITS.maxKcal) return { ok: false, code: 'KCAL_OUT_OF_RANGE', message: '单条热量最多 ' + LIMITS.maxKcal + ' kcal' };
  if (needManual && kcal < LIMITS.minManualKcal) {
    return { ok: false, code: 'KCAL_MISSING', message: '请填这一项的热量（' + LIMITS.minManualKcal + '–' + LIMITS.maxKcal + ' kcal）' };
  }
  return { ok: true, value: kcal };
}

// 记录时间（recordedAt）边界：不能记到未来，也不能往太久以前补记。
// 端上 picker 的 start/end 是同一条规则的 UI 形态，但 UI 拦截不是安全控制，
// food-save 用同一份文件再校验一遍（客户端可绕过 picker 直接构造请求）。
// 往回多给 24h 余量：picker 是"天"粒度，用户选最早那天存的是当天 00:00，
// 比"此刻往前推 90 天"最多还能早 23h59m，不留余量会把合法选择判成越界。
var DAY_MS = 86400000;
function checkRecordedAt(value, nowMs) {
  var ts = Number(value);
  if (!isFinite(ts) || ts <= 0) {
    return { ok: false, code: 'RECORDED_AT_INVALID', message: '记录时间无效' };
  }
  var now = Number(nowMs) || Date.now();
  if (ts > now + LIMITS.futureToleranceMs) {
    return { ok: false, code: 'RECORDED_AT_FUTURE', message: '还不能记未来的餐' };
  }
  if (ts < now - (LIMITS.maxBackDays + 1) * DAY_MS) {
    return { ok: false, code: 'RECORDED_AT_TOO_OLD', message: '只能补记最近 ' + LIMITS.maxBackDays + ' 天' };
  }
  return { ok: true, value: Math.round(ts) };
}

// 保存前的整单校验：页面与云函数共用
function checkFoods(foods) {
  if (!Array.isArray(foods) || foods.length === 0) return { ok: false, code: 'INVALID_INPUT', message: '餐食数据不完整' };
  if (foods.length > LIMITS.maxFoods) return { ok: false, code: 'TOO_MANY_FOODS', message: '一次最多记 ' + LIMITS.maxFoods + ' 样食物' };
  for (var i = 0; i < foods.length; i += 1) {
    var food = foods[i] || {};
    var name = String(food.name == null ? '' : food.name).trim();
    if (!name) return { ok: false, code: 'FOOD_NAME_MISSING', message: '第 ' + (i + 1) + ' 样食物缺少名称' };
    if (name.length > LIMITS.maxNameLength) return { ok: false, code: 'FOOD_NAME_TOO_LONG', message: '菜名最多 ' + LIMITS.maxNameLength + ' 个字' };
    var weight = checkWeight(food.weightG);
    if (!weight.ok) return { ok: false, code: weight.code, message: '「' + name + '」' + weight.message };
    var kcal = checkKcal(food.kcal, !!food.needManual);
    if (!kcal.ok) return { ok: false, code: kcal.code, message: '「' + name + '」' + kcal.message };
  }
  return { ok: true };
}

// 收成规范记录：只保留约定字段（页面上的 _err / weightText 等不进库），数值取整
function normalizeFoods(foods) {
  return (foods || []).map(function (food) {
    return {
      name: String(food.name == null ? '' : food.name).trim().slice(0, LIMITS.maxNameLength),
      weightG: Math.round(Number(food.weightG) || 0),
      kcal: Math.round(Number(food.kcal) || 0),
      proteinG: Math.max(0, Math.round(Number(food.proteinG) || 0)),
      fatG: Math.max(0, Math.round(Number(food.fatG) || 0)),
      carbG: Math.max(0, Math.round(Number(food.carbG) || 0)),
      sugarG: Math.max(0, Math.round(Number(food.sugarG) || 0)),
      fiberG: Math.max(0, Math.round(Number(food.fiberG) || 0)),
      sodiumMg: Math.max(0, Math.round(Number(food.sodiumMg) || 0)),
      confidence: ['low', 'medium', 'high'].indexOf(food.confidence) >= 0 ? food.confidence : 'medium',
      source: ['lib', 'llm-est', 'llm', 'manual'].indexOf(food.source) >= 0 ? food.source : 'manual',
      needManual: !!food.needManual
    };
  });
}

module.exports = { LIMITS, parseInteger, checkWeight, checkKcal, checkFoods, checkRecordedAt, normalizeFoods };
