const { createId } = require('../utils/id');

const MEMBER_STATUS = {
  ACTIVE: 'active',
  LOCKED: 'locked',
  EXITED: 'exited'
};

function createManualMember(name) {
  const trimmedName = String(name || '').trim();
  if (!trimmedName) {
    throw new Error('成员姓名不能为空');
  }

  return {
    id: createId('member'),
    name: trimmedName,
    status: MEMBER_STATUS.ACTIVE,
    meta: {
      source: 'manual'
    }
  };
}

function createWechatMember(openid, name) {
  if (!openid) {
    throw new Error('缺少微信用户标识');
  }

  return {
    id: `wx_${openid}`,
    openid,
    name: String(name || '微信成员').trim(),
    status: MEMBER_STATUS.ACTIVE,
    meta: {
      source: 'wechat'
    }
  };
}

function hasLedgerActivity(memberId, expenses) {
  return expenses.some((expense) => {
    return [expense.payer, expense.receiver, expense.from, expense.to].includes(memberId)
      || (Array.isArray(expense.participants) && expense.participants.includes(memberId))
      || (Array.isArray(expense.beneficiaries) && expense.beneficiaries.includes(memberId));
  });
}

function canRevokeInvitation(memberId, expenses) {
  return !hasLedgerActivity(memberId, expenses);
}

function getDisplayStatus(memberId, expenses, status) {
  if (status === MEMBER_STATUS.EXITED) {
    return MEMBER_STATUS.EXITED;
  }

  if (hasLedgerActivity(memberId, expenses)) {
    return MEMBER_STATUS.LOCKED;
  }

  return MEMBER_STATUS.ACTIVE;
}

function revokeInvitation(members, memberId, expenses) {
  if (!canRevokeInvitation(memberId, expenses)) {
    throw new Error('该成员已有账务记录，只能退出，不能撤销邀请');
  }

  return members.filter((member) => member.id !== memberId);
}

function exitMember(members, memberId) {
  return members.map((member) => {
    if (member.id !== memberId) {
      return member;
    }

    return {
      ...member,
      status: MEMBER_STATUS.EXITED
    };
  });
}

function getActiveMembers(members) {
  return members.filter((member) => member.status !== MEMBER_STATUS.EXITED);
}

function resolveOrganizerOpenid(trip) {
  if (!trip) {
    return null;
  }

  if (trip.organizerOpenid) {
    return trip.organizerOpenid;
  }

  const firstWechatMember = (trip.members || []).find((member) => member && member.openid);
  return firstWechatMember ? firstWechatMember.openid : null;
}

module.exports = {
  MEMBER_STATUS,
  createManualMember,
  createWechatMember,
  canRevokeInvitation,
  exitMember,
  getActiveMembers,
  getDisplayStatus,
  hasLedgerActivity,
  resolveOrganizerOpenid,
  revokeInvitation
};
