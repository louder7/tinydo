'use strict';

// 记一餐的共享逻辑：日期窗口、餐别、日期文案、记录时间戳换算。
// 为什么单独抽：这些规则现在被两个页面同时需要——记录页（history）显示「记到哪天/什么餐」，
// 二级页（picker）负责选它们并回传。放在 history.js 里的话，二级页就得反向 require 页面
// 模块去拿函数，而页面模块一被 require 就会执行 `Page({...})`，把注册冲掉。
//
// 唯一事实来源：边界常量仍来自 limits.js，云函数 food-save 用的是同一份（npm run sync:food）。

const limits = require('./limits');

const TYPE_LABEL = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
const TYPE_ORDER = ['breakfast', 'lunch', 'dinner', 'snack'];
const DAY_MS = 86400000;

// 补记往日的默认钟点：按餐别惯常时刻取值，回看时卡片时间排序与实际作息一致，
// 不会因为都取 00:00 而挤成一团。
const TYPE_HOUR = { breakfast: 8, lunch: 12, dinner: 18, snack: 15 };

function pad(n) { return n < 10 ? '0' + n : '' + n; }
function ymd(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

// 只接受真实存在的日期：2023-02-30 这种"形状对但不存在"的串会被 JS 悄悄顺延，
// 必须挡掉，否则页面会显示一个永远没有记录的假日期。
function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2], 12);
  return ymd(d.getTime()) === value;
}

// picker 的可选区间：今天往前 maxBackDays 天（往后不给）。同一个常量也由 food-save
// 复检，所以端上区间与服务端规则不会各说一套。
function dateWindow(nowMs) {
  const now = Number(nowMs) || Date.now();
  return {
    min: ymd(now - limits.LIMITS.maxBackDays * DAY_MS),
    max: ymd(now)
  };
}

// 短标签：给空间窄的提示行用（不带星期）。
function shortLabel(dateKey) {
  if (dateKey === ymd(Date.now())) return '今天';
  const parts = String(dateKey).split('-').map(Number);
  return parts[1] + '月' + parts[2] + '日';
}

// 带星期的完整标签：给日期选择器那一行用。
function dateLabel(dateKey) {
  if (dateKey === ymd(Date.now())) return '今天';
  if (dateKey === ymd(Date.now() - DAY_MS)) return '昨天';
  const parts = String(dateKey).split('-').map(Number);
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(parts[0], parts[1] - 1, parts[2], 12).getDay()];
  return parts[1] + '月' + parts[2] + '日 ' + weekday;
}

// 补记窗口是人话写在界面上的：picker 的 start/end 只是不给他看选不了的日期，
// 不会解释"为什么没有更早的那天"。
function addDateNote(nowMs) {
  const win = dateWindow(nowMs);
  return '可补记 ' + shortLabel(win.min) + ' – ' + shortLabel(win.max) + '（近 ' + limits.LIMITS.maxBackDays + ' 天）';
}

// 默认跟随"正在查看的那一天"：从日历点 3/5 进来补记，默认就落在 3/5，
// 否则用户看的是过去、记的是今天，保存后当前页还看不到刚记的这一餐。
function defaultAddDate(viewDate, nowMs) {
  const win = dateWindow(nowMs);
  return isValidDate(viewDate) && viewDate >= win.min && viewDate <= win.max ? viewDate : win.max;
}

// 把「日期 + 餐别」落成一个时间戳。
// 今天这一餐用真实当前时刻（记的是"我刚吃的"，时间要对得上）；
// 补记往日按餐别惯常时刻取值。
function recordedAtFor(dateKey, mealType) {
  if (dateKey === ymd(Date.now())) return Date.now();
  const parts = String(dateKey).split('-').map(Number);
  const hour = TYPE_HOUR[mealType] == null ? 12 : TYPE_HOUR[mealType];
  const d = new Date(parts[0], parts[1] - 1, parts[2], hour, 0, 0, 0);
  return d.getTime();
}

// picker 值的合法性：picker 已挡住越界选项，但 value 可能来自 navigateTo 的 query
// （改个 URL 就能塞进任意日期），所以这里独立复检一次，两个页面共用。
function checkAddDate(value, nowMs) {
  if (!isValidDate(value)) {
    return { ok: false, code: 'DATE_INVALID', message: '日期不对' };
  }
  const win = dateWindow(nowMs);
  if (value > win.max) {
    return { ok: false, code: 'DATE_FUTURE', message: '还不能记未来的餐' };
  }
  if (value < win.min) {
    return { ok: false, code: 'DATE_TOO_OLD', message: '只能补记最近 ' + limits.LIMITS.maxBackDays + ' 天' };
  }
  return { ok: true, value: value };
}

module.exports = {
  TYPE_LABEL: TYPE_LABEL,
  TYPE_ORDER: TYPE_ORDER,
  DAY_MS: DAY_MS,
  ymd: ymd,
  pad: pad,
  isValidDate: isValidDate,
  dateWindow: dateWindow,
  shortLabel: shortLabel,
  dateLabel: dateLabel,
  addDateNote: addDateNote,
  defaultAddDate: defaultAddDate,
  recordedAtFor: recordedAtFor,
  checkAddDate: checkAddDate
};
