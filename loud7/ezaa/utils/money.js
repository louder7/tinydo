function parseYuanToFen(value) {
  const text = String(value || '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error('金额最多支持两位小数');
  }

  const parts = text.split('.');
  const yuan = Number(parts[0]);
  const fenText = (parts[1] || '').padEnd(2, '0');
  return yuan * 100 + Number(fenText);
}

function formatFen(fen) {
  const sign = fen < 0 ? '-' : '';
  const absFen = Math.abs(fen);
  const yuan = Math.floor(absFen / 100);
  const cents = String(absFen % 100).padStart(2, '0');
  return `${sign}${yuan}.${cents}`;
}

function splitAmountEvenly(amountFen, participantCount) {
  if (participantCount <= 0) {
    throw new Error('参与人不能为空');
  }

  const base = Math.floor(amountFen / participantCount);
  const remainder = amountFen % participantCount;

  return Array.from({ length: participantCount }, (_, index) => {
    return base + (index < remainder ? 1 : 0);
  });
}

module.exports = {
  parseYuanToFen,
  formatFen,
  splitAmountEvenly
};
