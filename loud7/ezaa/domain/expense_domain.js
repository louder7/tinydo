const { createId } = require('../utils/id');
const { getCategoryById } = require('../config/categories');

const RECORD_KIND = {
  EXPENSE: 'expense',
  INCOME: 'income',
  TRANSFER: 'transfer'
};

const REVOKE_REASON_MAX_LENGTH = 30;

const REVOKE_ERROR = {
  RECORD_NOT_FOUND: 'REVOKE_RECORD_NOT_FOUND',
  PERMISSION_DENIED: 'REVOKE_PERMISSION_DENIED'
};

function normalizeRevokeReason(reason) {
  return String(reason || '').trim().slice(0, REVOKE_REASON_MAX_LENGTH);
}

function canRevokeRecord(record, openid, organizerOpenid) {
  if (!openid) {
    return false;
  }

  const isRecorder = record.audit && record.audit.createdByOpenid === openid;
  const isOrganizer = Boolean(organizerOpenid) && organizerOpenid === openid;
  return Boolean(isRecorder) || isOrganizer;
}

function createExpense(input) {
  const amountFen = Number(input.amountFen);
  if (!Number.isSafeInteger(amountFen) || amountFen <= 0) {
    throw new Error('消费金额必须大于 0');
  }

  if (!input.payer) {
    throw new Error('付款人不能为空');
  }

  if (!Array.isArray(input.participants) || input.participants.length === 0) {
    throw new Error('参与人不能为空');
  }

  return {
    id: createId('expense'),
    payer: input.payer,
    amountFen,
    participants: input.participants,
    createdAt: Date.now(),
    meta: {
      note: input.meta && input.meta.note ? String(input.meta.note).trim() : '',
      category: input.meta && input.meta.category ? input.meta.category : '',
      icon: input.meta && input.meta.icon ? input.meta.icon : '',
      source: input.meta && input.meta.source ? input.meta.source : 'manual'
    }
  };
}

function createLedgerRecord(input) {
  const amountFen = Number(input.amountFen);
  const kind = input.kind;
  if (!Object.values(RECORD_KIND).includes(kind)) {
    throw new Error('账务类型无效');
  }
  if (!Number.isSafeInteger(amountFen) || amountFen <= 0) {
    throw new Error('金额必须大于 0');
  }

  // 校验账目分类是否属于当前记账类型 kind（4.1 分类合法性校验）。
  const category = input.meta && input.meta.category ? String(input.meta.category).trim() : '';
  const resolvedCategory = category ? getCategoryById(category, kind) : null;
  if (category && resolvedCategory === null) {
    throw new Error('账目分类与记账类型不匹配');
  }

  // 图标由分类解析，服务端统一决定，避免客户端伪造。
  const icon = resolvedCategory ? resolvedCategory.icon : '';

  const record = {
    id: createId('record'),
    kind,
    currency: input.currency || 'CNY',
    amountFen,
    status: 'active',
    createdAt: Date.now(),
    audit: {
      createdByOpenid: input.createdByOpenid || '',
      createdByMemberId: input.createdByMemberId || '',
      revokedByOpenid: '',
      revokedAt: 0,
      revokeReason: ''
    },
    meta: {
      note: input.meta && input.meta.note ? String(input.meta.note).trim() : '',
      category: category,
      icon: icon,
      source: 'manual'
    }
  };

  if (kind === RECORD_KIND.EXPENSE) {
    if (!input.payer || !Array.isArray(input.participants) || input.participants.length === 0
      || new Set(input.participants).size !== input.participants.length) {
      throw new Error('支出信息不完整');
    }
    record.payer = input.payer;
    record.participants = input.participants;
    if (input.meta && input.meta.receiptFileId) record.meta.receiptFileId = input.meta.receiptFileId;
  }

  if (kind === RECORD_KIND.INCOME) {
    if (!input.receiver || !Array.isArray(input.beneficiaries) || input.beneficiaries.length === 0
      || new Set(input.beneficiaries).size !== input.beneficiaries.length) {
      throw new Error('收入信息不完整');
    }
    record.receiver = input.receiver;
    record.beneficiaries = input.beneficiaries;
  }

  if (kind === RECORD_KIND.TRANSFER) {
    if (!input.from || !input.to || input.from === input.to) {
      throw new Error('转账成员无效');
    }
    record.from = input.from;
    record.to = input.to;
  }

  return record;
}

function revokeRecord(records, recordId, options) {
  const list = Array.isArray(records) ? records : [];
  const { openid, organizerOpenid, reason } = options || {};

  const target = list.find((record) => record && record.id === recordId);
  if (!target) {
    const error = new Error('待撤销的记录不存在');
    error.code = REVOKE_ERROR.RECORD_NOT_FOUND;
    throw error;
  }

  if (!canRevokeRecord(target, openid, organizerOpenid)) {
    const error = new Error('只有记账人或组织者可以撤销这条记录');
    error.code = REVOKE_ERROR.PERMISSION_DENIED;
    throw error;
  }

  return list.map((record) => {
    if (record.id !== recordId || record.status === 'revoked') {
      return record;
    }

    return {
      ...record,
      status: 'revoked',
      audit: {
        ...record.audit,
        revokedByOpenid: openid,
        revokedAt: Date.now(),
        revokeReason: normalizeRevokeReason(reason)
      }
    };
  });
}

module.exports = {
  RECORD_KIND,
  REVOKE_ERROR,
  REVOKE_REASON_MAX_LENGTH,
  canRevokeRecord,
  createExpense,
  createLedgerRecord,
  normalizeRevokeReason,
  revokeRecord
};
