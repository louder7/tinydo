const api = require('../../utils/api.js');

Page({
  data: {
    myName: '',
    myAvatar: '',
    recent: [],
    joining: false,
    invite: null // { gameId, name, players, full, isMember, loading }
  },

  onLoad(options) {
    this._inviteGameId = options.gameId || '';
  },

  onShow() {
    var recent = api.myGames().map(function (g) {
      var t = [];
      if (g.createdAt) t.push('开局 ' + api.fmtTime(g.createdAt));
      if (g.updatedAt) t.push('记分至 ' + api.fmtTime(g.updatedAt));
      return Object.assign({}, g, { timeText: t.join(' · ') });
    });
    this.setData({
      myName: wx.getStorageSync('mj_my_name') || '',
      myAvatar: wx.getStorageSync('mj_my_avatar') || '',
      recent
    });
    this.loadInvite();
  },

  loadInvite() {
    var that = this;
    if (!this._inviteGameId) return;
    var gameId = this._inviteGameId;
    that.setData({ invite: { gameId: gameId, loading: true } });
    api.getGame(gameId)
      .then(function (game) {
        that.setData({
          invite: {
            gameId: gameId,
            name: game.name,
            players: (game.players || []).length,
            full: (game.players || []).length >= 4,
            isMember: !!game.isMember,
            canEdit: !!game.canEdit,
            createdAt: game.createdAt,
            updatedAt: game.updatedAt,
            loading: false
          }
        });
      })
      .catch(function (err) {
        that.setData({ invite: null });
        wx.showModal({ title: '邀请已失效', content: err.message || '打不开这个牌桌', showCancel: false });
      });
  },

  // —— 身份卡：复用微信头像与昵称（头像按钮 open-type=chooseAvatar，昵称输入 type=nickname）——
  onChooseAvatar(e) {
    var path = e.detail && e.detail.avatarUrl;
    if (!path) return;
    wx.setStorageSync('mj_my_avatar', path);
    this.setData({ myAvatar: path });
  },

  onNameInput(e) {
    wx.setStorageSync('mj_my_name', e.detail.value);
    this.setData({ myName: e.detail.value });
  },

  needName() {
    const name = (this.data.myName || '').trim();
    if (!name) {
      wx.showToast({ title: '先填你的名字', icon: 'none' });
      return '';
    }
    return name;
  },

  // 有头像就顺手传；失败必须说出来，不能静默留下一个没头像的座位
  tryUploadAvatar(gameId) {
    var avatar = this.data.myAvatar;
    if (!avatar) {
      wx.showToast({ title: '还没选头像，牌桌上先用名字', icon: 'none' });
      return Promise.resolve();
    }
    return api.uploadAvatar(gameId, avatar).catch(function () {
      wx.showToast({ title: '头像没传上去，牌桌先用名字', icon: 'none' });
    });
  },

  // 开桌：先选规则档案（可当场微调），点开桌那一刻档案被冻结。
  // 这里只做「去挑规则」这一步，真正的建桌在 rules 页完成（需要带档案）。
  onCreate() {
    const name = this.needName();
    if (!name) return;
    wx.navigateTo({ url: '/mahjong/pages/rules/rules?mode=pick' });
  },

  // 直接进模板库管理
  onManageRules() {
    wx.navigateTo({ url: '/mahjong/pages/rules/rules?mode=library' });
  },

  // 受邀加入（点桌主分享的卡片进来）
  onJoinInvite() {
    const invite = this.data.invite;
    if (!invite || invite.loading) return;
    var that = this;
    if (invite.isMember || invite.canEdit) {
      wx.navigateTo({ url: '/mahjong/pages/table/table?gameId=' + invite.gameId });
      return;
    }
    if (invite.full) {
      // 满员也可围观
      api.rememberGame({ gameId: invite.gameId, name: invite.name, myPlayerId: null, createdAt: invite.createdAt, updatedAt: invite.updatedAt });
      wx.navigateTo({ url: '/mahjong/pages/table/table?gameId=' + invite.gameId });
      return;
    }
    const name = this.needName();
    if (!name) return;
    if (this.data.joining) return;
    this.setData({ joining: true });
    api.joinGame(invite.gameId, name)
      .then((res) => {
        if (!res.ok) throw new Error(res.error || '加入失败');
        api.rememberGame({ gameId: invite.gameId, name: invite.name, myPlayerId: res.playerId, createdAt: invite.createdAt, updatedAt: invite.updatedAt });
        return this.tryUploadAvatar(invite.gameId).then(() => {
          wx.navigateTo({ url: '/mahjong/pages/table/table?gameId=' + invite.gameId });
        });
      })
      .catch((err) => that.toastErr(err))
      .then(() => that.setData({ joining: false }));
  },

  onDemo() {
    wx.navigateTo({ url: '/mahjong/pages/table/table?demo=1' });
  },

  onOpenRecent(e) {
    const g = e.currentTarget.dataset.game;
    wx.navigateTo({ url: '/mahjong/pages/table/table?gameId=' + g.gameId });
  },

  onForget(e) {
    var that = this;
    const name = e.currentTarget.dataset.name || '这桌';
    const gameId = e.currentTarget.dataset.gameid;
    wx.showModal({
      title: '从列表移除？',
      content: '只是从这台手机的「我的牌桌」里移除「' + name + '」，牌桌和已记的分都还在；桌主仍可邀请你回来。',
      confirmText: '移除',
      confirmColor: '#c0392b',
      success(res) {
        if (!res.confirm) return;
        api.forgetGame(gameId);
        that.setData({ recent: api.myGames() });
        wx.showToast({ title: '已移除', icon: 'success' });
      }
    });
  },

  toastErr(err) {
    wx.showModal({
      title: '没成功',
      content: (err && err.message) || '网络或云环境异常，请确认已开通云开发并部署云函数',
      showCancel: false
    });
  }
});
