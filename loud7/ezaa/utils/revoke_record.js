const repository = require('../data/trip_repository');

async function confirmRevoke(trip, recordId) {
  const answer = await new Promise((resolve, reject) => wx.showModal({
    title: '撤销这笔记录？',
    content: '撤销后不可恢复，余额和平账清单将重新计算。',
    confirmText: '确认撤销',
    confirmColor: '#b91c1c',
    success: resolve,
    fail: reject
  }));
  if (!answer.confirm) return false;
  const reason = await new Promise((resolve, reject) => wx.showModal({
    title: '撤销原因（选填）',
    editable: true,
    placeholderText: '可留空，最多30字',
    confirmText: '撤销记录',
    confirmColor: '#b91c1c',
    success: resolve,
    fail: reject
  }));
  if (!reason.confirm) return false;
  const result = await repository.revokeRecord(trip._id, trip.version, recordId, reason.content || '');
  if (!result.ok) throw new Error(result.message || '撤销失败，请刷新后重试');
  return true;
}

module.exports = { confirmRevoke };
