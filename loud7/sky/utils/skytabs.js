// 顶部切换栏的唯一数据源。
//
// 天象与潮汐拆成两个页面后，切换入口出现在**两个页面**上。
// 路径写两遍迟早会写错一处，所以只在这里定义一次，两页都读它。
//
// 跳转用 redirectTo 而不是 navigateTo：两页互斥，不该在栈里堆页面；
// 同属 sky 分包，已预下载，不需要额外等待。
const TABS = [
  { key: 'sky', label: '天象', url: '/sky/pages/index/index' },
  { key: 'tide', label: '潮汐', url: '/sky/pages/tide/tide' }
];

// 当前页应高亮哪一项。传入本页的 key，返回它自己。
function current(key) {
  for (let i = 0; i < TABS.length; i++) {
    if (TABS[i].key === key) return TABS[i];
  }
  return TABS[0];
}

module.exports = { TABS: TABS, current: current };
