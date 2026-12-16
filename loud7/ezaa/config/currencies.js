const CURRENCIES = [
  { code: 'CNY', name: '人民币', symbol: '¥', fractionDigits: 2 },
  { code: 'TWD', name: '新台币', symbol: 'NT$', fractionDigits: 2 },
  { code: 'HKD', name: '港币', symbol: 'HK$', fractionDigits: 2 },
  { code: 'JPY', name: '日元', symbol: '¥', fractionDigits: 2 },
  { code: 'KRW', name: '韩元', symbol: '₩', fractionDigits: 2 },
  { code: 'USD', name: '美元', symbol: '$', fractionDigits: 2 },
  { code: 'EUR', name: '欧元', symbol: '€', fractionDigits: 2 },
  { code: 'GBP', name: '英镑', symbol: '£', fractionDigits: 2 },
  { code: 'AUD', name: '澳元', symbol: 'A$', fractionDigits: 2 },
  { code: 'THB', name: '泰铢', symbol: '฿', fractionDigits: 2 }
];

function getCurrencyByCode(code) {
  return CURRENCIES.find((currency) => currency.code === code) || null;
}

module.exports = {
  CURRENCIES,
  getCurrencyByCode
};
