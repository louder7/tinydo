const api = require('../../utils/api.js');
const demo = require('../../utils/demo.js');
const rp = require('../../utils/rule_profile.js');

var CATEGORY_LABEL = {
  hu: '胡牌', shabao: '杀报', gang: '杠', chicken: '鸡', manual: '人工调整'
};

var CAT_SHORT = { hu: '胡', gang: '杠', chicken: '鸡', shabao: '杀报', manual: '人工' };

// 牌型显示名来自本桌规则档案（牌型可增删改名），不写死常量表。
// 老桌无 ruleProfile 时按默认档案解析，历史局照样显示得出来。
function outcomeLabel(input, names, rule) {
  var o = input.outcome || {};
  if (o.type === 'draw') return '流局';
  var who = names[o.winnerId] || '';
  var hand = input.hand || {};
  var t = hand.specials && hand.specials.length
    ? hand.specials.map(function (k) { return rp.specialName(rule, k); }).join('+') + (hand.winnerBaoting ? '·报听' : '')
    : '平胡';
  if (o.type === 'zimo') return who + ' 自摸 ' + t;
  if (o.type === 'dianpao') return who + ' 胡 ' + (names[o.discarderId] || '') + ' 的炮 · ' + t;
  if (o.type === 'gangshangpao') return who + ' 杠上炮 ' + t;
  if (o.type === 'qianggang') return who + ' 抢杠 ' + (names[o.discarderId] || '') + ' · ' + t;
  return '本局';
}

Page({
  data: {
    gameId: '',
    view: false,
    demoMode: false,
    loading: true,
    game: null,
    seats: [],
    rounds: [],
    validRoundCount: 0,
    totalZero: true,
    isCreator: false,
    playerCount: 0,
    shareName: '麻将记分',
    ruleName: '',
    ruleText: ''
  },

  onLoad(options) {
    var isDemo = options.demo === '1' || options.gameId === 'demo';
    this.setData({ gameId: options.gameId || 'demo', view: options.view === '1', demoMode: isDemo });
  },

  onShow() {
    if (this.data.demoMode) {
      this.applyGame(demo.buildDemoGame());
      return;
    }
    this.refresh();
    this.startSync();
  },

  onHide() { this.stopSync(); },
  onUnload() { this.stopSync(); },

  // 桌主分享邀请：卡片带 gameId，受邀人打开首页即可加入（上限 4 人）
  onShareAppMessage() {
    return {
      title: '来记分：' + this.data.shareName,
      path: '/mahjong/pages/index/index?gameId=' + this.data.gameId
    };
  },

  onPullDownRefresh() {
    if (this.data.demoMode) { wx.stopPullDownRefresh(); return; }
    this.refresh().then(() => wx.stopPullDownRefresh());
  },

  startSync() {
    this.stopSync();
    this._syncTimer = setInterval(() => {
      api.getGame(this.data.gameId).then((game) => this.applyGame(game)).catch(() => {});
    }, 3000);
  },
  stopSync() {
    if (this._syncTimer) clearInterval(this._syncTimer);
    this._syncTimer = null;
  },

  refresh() {
    var that = this;
    this.setData({ loading: true });
    return api.getGame(this.data.gameId)
      .then((game) => { that.applyGame(game); })
      .catch((err) => {
        that.setData({ loading: false });
        wx.showModal({ title: '打不开这桌', content: (err.message || '加载失败') + '，请让牌友重新分享邀请卡片', showCancel: false });
      });
  },

  applyGame(game) {
    var nameMap = {};
    (game.players || []).forEach((p) => { nameMap[p.id] = p.name; });

    // 本桌冻结的规则档案：老桌无此字段则回落默认档案（分数与改造前一致）
    var rule = rp.resolveRule(game.ruleProfile);

    var seats = (game.players || []).slice().sort((a, b) => a.seat - b.seat).map((p) => ({
      id: p.id, name: p.name, avatar: '', hasAvatar: !!p.avatar, virtual: !!p.virtual,
      avatarText: (p.name || '?').slice(0, 1), seat: p.seat,
      net: (game.totalNet && game.totalNet[p.id]) || 0,
      netText: api.fmtSigned((game.totalNet && game.totalNet[p.id]) || 0),
      netClass: ((game.totalNet && game.totalNet[p.id]) || 0) > 0 ? 'net-pos' : ((game.totalNet && game.totalNet[p.id]) || 0) < 0 ? 'net-neg' : 'net-zero'
    }));
    // 补齐 4 个座位，空位给桌主显示「＋ 添加成员」
    while (seats.length < 4) seats.push({ empty: true, seat: seats.length });

    var rounds = (game.rounds || []).slice().reverse().map((r) => {
      var transfers = (r.result.mergedTransfers || []).map((t) => ({
        from: nameMap[t.from] || '?', to: nameMap[t.to] || '?', amount: t.amount,
        category: t.category, catLabel: CATEGORY_LABEL[t.category] || t.category,
        catShort: CAT_SHORT[t.category] || CATEGORY_LABEL[t.category] || t.category, note: t.note, count: t.count
      }));
      var nets = (game.players || []).map((p) => {
        var v = (r.result.net && r.result.net[p.id]) || 0;
        return { id: p.id, name: p.name, v, text: api.fmtSigned(v) };
      });
      return {
        id: r.id, seq: r.seq, revoked: !!r.revoked, system: r.system || '',
        label: r.system === 'manual-adjust' ? '人工调整' : outcomeLabel(r.input, nameMap, rule),
        createdAt: r.createdAt, transfers, nets, expanded: false
      };
    });

    var totalSum = 0;
    (game.players || []).forEach((p) => { totalSum += (game.totalNet && game.totalNet[p.id]) || 0; });
    var validCount = (game.rounds || []).filter((r) => !r.revoked).length;
    var isCreator = !!game.canEdit && !this.data.demoMode;

    this.setData({
      game, seats, rounds, loading: false,
      validRoundCount: validCount,
      totalZero: totalSum === 0,
      isCreator: isCreator,
      playerCount: (game.players || []).length,
      view: !isCreator,
      shareName: game.name || '麻将记分',
      ruleName: rule.name,
      ruleText: '平胡' + rule.pinghu + ' · ' + rule.specials.length + ' 个牌型 · 杠' +
        rule.gangs.ankong + ' · 鸡 ' + rule.chickens.c2 + '/' + rule.chickens.c4 + '/' +
        rule.chickens.c8 + '/' + rule.chickens.c16,
      timeText: this.buildTimeText(game)
    });
    if (!this.data.demoMode) api.touchGame({ gameId: game._id, name: game.name, createdAt: game.createdAt, updatedAt: game.updatedAt });
    // 云存储私有：头像由媒体云函数校验成员身份后发临时链接
    if (!this.data.demoMode && seats.some((x) => x.hasAvatar)) this.loadSeatAvatars(game._id || this.data.gameId);
    var recent = api.myGames().filter((x) => x.gameId === this.data.gameId)[0];
    getApp().globalData.currentGame = {
      gameId: game._id, name: game.name,
      players: game.players, myPlayerId: recent ? recent.myPlayerId : null,
      // 记一局页要按同一份档案算分与显示分值文案
      ruleProfile: rule
    };
    wx.setNavigationBarTitle({ title: game.name || '牌桌' });
  },

  buildTimeText(game) {
    var parts = [];
    if (game.createdAt) parts.push('开局 ' + api.fmtTime(game.createdAt));
    if (game.updatedAt && game.updatedAt !== game.createdAt) parts.push('最近记分 ' + api.fmtTime(game.updatedAt));
    return parts.join(' · ');
  },

  // 桌主点桌名自定义名称
  onRenameTable() {
    if (!this.data.isCreator) return;
    var that = this;
    wx.showModal({
      title: '修改桌名',
      editable: true,
      placeholderText: this.data.game.name || '如：老张家牌局',
      success(res) {
        if (!res.confirm) return;
        var name = (res.content || '').trim();
        if (!name) return;
        api.call('mahjong-join-table', { action: 'set-name', gameId: that.data.gameId, name })
          .then((r) => {
            if (!r.ok) throw new Error(r.error || '改名失败');
            that.refresh();
          })
          .catch((err) => wx.showModal({ title: '没改成', content: err.message, showCancel: false }));
      }
    });
  },

  loadSeatAvatars(gameId) {
    var that = this;
    api.avatarUrls(gameId).then(function (res) {
      if (!res || !res.ok || !res.urls) return;
      var patch = {};
      var hit = false;
      (that.data.seats || []).forEach(function (s, i) {
        var url = res.urls[s.id];
        if (url && s.hasAvatar) { patch['seats[' + i + '].avatar'] = url; hit = true; }
      });
      if (hit) that.setData(patch);
    }).catch(function () {});
  },

  // 头像读不出来（云端权限或旧数据）时回落成名字牌，不留空圈
  onSeatAvatarError(e) {
    var i = e.currentTarget.dataset.index;
    var key = 'seats[' + i + '].avatar';
    var patch = {};
    patch[key] = '';
    this.setData(patch);
  },

  onToggleRound(e) {
    var i = e.currentTarget.dataset.index;
    var key = 'rounds[' + i + '].expanded';
    this.setData({ [key]: !this.data.rounds[i].expanded });
  },

  // 桌主手动添加虚拟成员（没有微信的朋友，由桌主代记分）
  onAddMember() {
    var that = this;
    if (!this.data.isCreator) { wx.showToast({ title: '只有开桌的人可以添加', icon: 'none' }); return; }
    if (this.data.playerCount >= 4) { wx.showToast({ title: '已满 4 人', icon: 'none' }); return; }
    wx.showModal({
      title: '添加牌友',
      editable: true,
      placeholderText: '输入名字（不用微信也能记分）',
      success(res) {
        if (!res.confirm) return;
        var name = (res.content || '').trim();
        if (!name) { wx.showToast({ title: '名字不能为空', icon: 'none' }); return; }
        wx.showLoading({ title: '添加中' });
        api.addMember(that.data.gameId, name)
          .then((r) => {
            wx.hideLoading();
            if (!r.ok) throw new Error(r.error || '添加失败');
            that.refresh();
          })
          .catch((err) => { wx.hideLoading(); wx.showModal({ title: '没成功', content: err.message, showCancel: false }); });
      }
    });
  },

  onGoRecord() {
    if (this.data.view) { wx.showToast({ title: '只有开桌的人可以记分', icon: 'none' }); return; }
    if (this.data.playerCount < 4) {
      wx.showToast({ title: '先凑齐4人再记分（可手动添加）', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: '/mahjong/pages/record/record?gameId=' + this.data.gameId });
  },

  onGoAdjust() {
    if (this.data.view) { wx.showToast({ title: '只有开桌的人可以调整', icon: 'none' }); return; }
    if (this.data.playerCount < 2) { wx.showToast({ title: '人数不足', icon: 'none' }); return; }
    wx.navigateTo({ url: '/mahjong/pages/adjust/adjust?gameId=' + this.data.gameId });
  },

  onRevoke(e) {
    if (this.data.view) { wx.showToast({ title: '只有开桌的人可以作废', icon: 'none' }); return; }
    if (this.data.demoMode) { wx.showToast({ title: '演示桌不能作废', icon: 'none' }); return; }
    var roundId = e.currentTarget.dataset.roundid;
    var that = this;
    wx.showModal({
      title: '作废这一局？',
      content: '会保留这一局的痕迹（标为已作废），累计分自动回退。修正错误请作废后重新记一局。',
      confirmText: '作废',
      confirmColor: '#b42318',
      success(res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.call('mahjong-revoke-round', { gameId: that.data.gameId, roundId })
          .then((r) => {
            wx.hideLoading();
            if (!r.ok) throw new Error(r.error || '操作失败');
            wx.showToast({ title: '已作废', icon: 'success' });
            that.refresh();
          })
          .catch((err) => { wx.hideLoading(); wx.showModal({ title: '没成功', content: err.message, showCancel: false }); });
      }
    });
  }
});
