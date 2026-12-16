const categoryEmoji = require('../config/category_emoji');
const { formatFen } = require('./money');
const { getCategoryById } = require('../config/categories');
const { canRevokeRecord } = require('../domain/expense_domain');
const { resolveOrganizerOpenid } = require('../domain/member_domain');

function formatTime(value) {
  if (!value) return '未记录';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未记录';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function recordView(record, trip, openid) {
  const members = trip.members || [];
  const activeCount = members.filter((member) => member && member.status !== 'exited').length;
  const name = (id) => (members.find((member) => member.id === id) || {}).name || '历史成员';
  const actor = (id) => (members.find((member) => member.openid === id) || {}).name || '未记录';
  const kind = record.kind || 'expense';
  const audit = record.audit || {};
  const meta = record.meta || {};
  const category = getCategoryById(meta.category, kind);
  // 参与人摘要：覆盖全部在团成员时显示“全员”，否则“张三、李四 等3人”。
  const shareText = (ids) => {
    const list = ids || [];
    if (activeCount > 0 && list.length === activeCount) return '全员';
    const names = list.map(name);
    return names.length > 2 ? `${names.slice(0, 2).join('、')} 等${names.length}人` : names.join('、');
  };
  let relationText;
  let payText;
  if (kind === 'income') {
    relationText = `收款：${name(record.receiver)}；收益归属：${(record.beneficiaries || []).map(name).join('、')}`;
    payText = `${name(record.receiver)} 收`;
  } else if (kind === 'transfer') {
    relationText = `${name(record.from)} 转给 ${name(record.to)}`;
    payText = `${name(record.from)} → ${name(record.to)}`;
  } else {
    relationText = `付款：${name(record.payer)}；参与：${(record.participants || []).map(name).join('、')}`;
    payText = `${name(record.payer)} 付`;
  }
  let shareSummary = '';
  if (kind === 'income') shareSummary = shareText(record.beneficiaries);
  else if (kind === 'expense') shareSummary = shareText(record.participants);
  return {
    ...record,
    meta,
    kindName: { expense: '支出', income: '收入', transfer: '转账' }[kind],
    kindClass: kind,
    categoryEmoji: categoryEmoji[meta.category] || '📝',
    categoryName: category ? category.name : '未分类',
    amountText: `${record.currency || 'CNY'} ${formatFen(record.amountFen)}`,
    relationText,
    payText,
    shareSummary,
    createdAtText: formatTime(record.createdAt),
    creatorName: actor(audit.createdByOpenid),
    revokedAtText: formatTime(audit.revokedAt),
    revokedByName: actor(audit.revokedByOpenid),
    revokeReason: audit.revokeReason || '未填写',
    revoked: record.status === 'revoked',
    canRevoke: record.status !== 'revoked' && canRevokeRecord(record, openid, resolveOrganizerOpenid(trip))
  };
}

module.exports = { recordView };
