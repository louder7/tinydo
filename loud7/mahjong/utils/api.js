// 云调用与本机“我的牌桌”缓存。读写都走云函数；数据库不对客户端开放。
// 加入方式：桌主分享小程序卡片（携带 gameId），不再使用桌号。
function call(name, data) {
  return wx.cloud.callFunction({ name: name, data: data || {} }).then(function (res) {
    var r = res && res.result;
    if (!r) return Promise.reject(new Error('云函数无返回'));
    return r;
  });
}

// 建桌：ruleProfile 会被云函数归一后**冻结**进牌桌，之后该桌规则不可再改
function createTable(myName, ruleProfile) {
  return call('mahjong-create-table', { myName: myName, ruleProfile: ruleProfile || null });
}

// —— 规则模板库（每用户私有，集合 mj_rule_sets）——
// 模板只影响以后开的桌；已开桌的档案已冻结在牌桌上，改模板不影响进行中的牌局。
function ruleTemplates() {
  return call('mahjong-rule-sets', { action: 'list' }).then(function (res) {
    if (!res.ok) throw new Error(res.error || '读取规则模板失败');
    return res;
  });
}

function saveRuleTemplate(id, rule) {
  return call('mahjong-rule-sets', { action: 'save', id: id || '', rule: rule });
}

function removeRuleTemplate(id) {
  return call('mahjong-rule-sets', { action: 'remove', id: id });
}

function getGame(gameId) {
  if (!gameId) return Promise.reject(new Error('缺少牌桌信息'));
  return call('mahjong-join-table', { action: 'get', gameId: gameId }).then(function (res) {
    if (!res.ok) throw new Error(res.error || '加载牌桌失败');
    return res.game;
  });
}

// 受邀加入（gameId 来自分享卡片）
function joinGame(gameId, myName) {
  return call('mahjong-join-table', { action: 'join', gameId: gameId, myName: myName });
}

// 桌主手动添加虚拟成员（无微信绑定，由桌主代记分）
function addMember(gameId, name) {
  return call('mahjong-join-table', { action: 'add-member', gameId: gameId, name: name });
}

// 上传自己的微信头像（tempFilePath → base64 → 云函数转存云存储）
function uploadAvatar(gameId, tempFilePath) {
  return new Promise(function (resolve, reject) {
    wx.getFileSystemManager().readFile({
      filePath: tempFilePath,
      encoding: 'base64',
      success: function (r) { resolve(r.data); },
      fail: function () { reject(new Error('读取头像失败')); }
    });
  }).then(function (base64) {
    return call('mahjong-join-table', { action: 'avatar', gameId: gameId, base64: base64 });
  });
}

// 头像走服务端代理发临时链接（云存储保持私有）；失败就退回名字牌，不阻塞牌桌渲染
function avatarUrls(gameId, playerIds) {
  return call('mahjong-media-service', { action: 'avatarUrls', gameId: gameId, playerIds: playerIds || [] });
}

// —— 我的牌桌（本机记录，仅方便回访，不是权威数据）——
var KEY = 'mj_my_games';

function myGames() {
  var list = wx.getStorageSync(KEY) || [];
  return list.filter(function (g) { return g.savedAt > Date.now() - 1000 * 60 * 60 * 24 * 30; });
}

function rememberGame(game) {
  var list = wx.getStorageSync(KEY) || [];
  list = list.filter(function (g) { return g.gameId !== game.gameId; });
  list.unshift({
    gameId: game.gameId, name: game.name, code: game.code || '',
    myPlayerId: game.myPlayerId, createdAt: game.createdAt || 0, updatedAt: game.updatedAt || 0,
    savedAt: Date.now()
  });
  wx.setStorageSync(KEY, list.slice(0, 10));
}

// 每次打开牌桌刷新本机的名称/时间展示（权威数据仍在云端）
function touchGame(game) {
  var list = wx.getStorageSync(KEY) || [];
  var hit = false;
  list = list.map(function (g) {
    if (g.gameId !== game.gameId) return g;
    hit = true;
    return Object.assign({}, g, { name: game.name, createdAt: game.createdAt || g.createdAt, updatedAt: game.updatedAt || g.updatedAt });
  });
  if (hit) wx.setStorageSync(KEY, list);
}

function fmtTime(ts) {
  if (!ts) return '';
  var d = new Date(ts);
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function forgetGame(gameId) {
  var list = (wx.getStorageSync(KEY) || []).filter(function (g) { return g.gameId !== gameId; });
  wx.setStorageSync(KEY, list);
}

function fmtSigned(n) {
  if (!n) return '0';
  return (n > 0 ? '+' : '') + n;
}

module.exports = {
  call: call, getGame: getGame, joinGame: joinGame, addMember: addMember,
  createTable: createTable, ruleTemplates: ruleTemplates, saveRuleTemplate: saveRuleTemplate,
  removeRuleTemplate: removeRuleTemplate,
  uploadAvatar: uploadAvatar, avatarUrls: avatarUrls, myGames: myGames, rememberGame: rememberGame,
  touchGame: touchGame, fmtTime: fmtTime,
  forgetGame: forgetGame, fmtSigned: fmtSigned
};
