const EXPENSE_CATEGORIES = [
  { id: 'food', name: '餐饮', icon: 'food' },
  { id: 'transport', name: '交通', icon: 'transport' },
  { id: 'hotel', name: '住宿', icon: 'hotel' },
  { id: 'shopping', name: '购物', icon: 'shopping' },
  { id: 'ticket', name: '门票', icon: 'ticket' },
  { id: 'entertainment', name: '娱乐', icon: 'entertainment' },
  { id: 'medical', name: '医疗', icon: 'medical' },
  { id: 'service', name: '服务', icon: 'service' },
  { id: 'other', name: '其他', icon: 'other' }
];

const INCOME_CATEGORIES = [
  { id: 'refund', name: '退款', icon: 'refund' },
  { id: 'tax_refund', name: '退税', icon: 'tax_refund' },
  { id: 'prize', name: '中奖', icon: 'prize' },
  { id: 'secondhand', name: '闲置', icon: 'secondhand' },
  { id: 'other', name: '其他', icon: 'other' }
];

const TRANSFER_CATEGORIES = [
  { id: 'loan', name: '借款', icon: 'loan' },
  { id: 'repayment', name: '还款', icon: 'repayment' },
  { id: 'other', name: '其他', icon: 'other' }
];

const CATEGORIES_BY_KIND = {
  expense: EXPENSE_CATEGORIES,
  income: INCOME_CATEGORIES,
  transfer: TRANSFER_CATEGORIES
};

function getCategoriesByKind(kind) {
  return CATEGORIES_BY_KIND[kind] || [];
}

function getCategoryById(categoryId, kind) {
  const categories = kind
    ? getCategoriesByKind(kind)
    : Object.values(CATEGORIES_BY_KIND).flat();
  return categories.find((category) => category.id === categoryId) || null;
}

module.exports = {
  CATEGORIES: EXPENSE_CATEGORIES,
  CATEGORIES_BY_KIND,
  getCategoriesByKind,
  getCategoryById
};
