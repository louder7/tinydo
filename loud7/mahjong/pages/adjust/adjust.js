const api = require('../../utils/api.js');

Page({
  data: {
    gameId: '',
    players: [],
    playerNames: [],
    items: [{ fromIndex: 0, toIndex: 1, amount: '', note: '' }],
    submitting: false
  },

  onLoad(options) {
    this.setData({ gameId: options.gameId });
    var g = getApp().globalData.currentGame;
    var that = this;
    var fill = (players) => {
      players = players.slice().sort((a, b) => a.seat - b.seat);
      that.setData({ players, playerNames: players.map((p) => p.name) });
    };
    if (g && g.gameId === options.gameId) fill(g.players);
    else api.getGame(options.gameId).then((game) => fill(game.players)).catch(() => {});
  },

  addItem() {
    var items = this.data.items.concat([{ fromIndex: 0, toIndex: 1, amount: '', note: '' }]);
    this.setData({ items });
  },
  delItem(e) {
    var items = this.data.items.slice();
    items.splice(e.currentTarget.dataset.index, 1);
    this.setData({ items: items.length ? items : [{ fromIndex: 0, toIndex: 1, amount: '', note: '' }] });
  },
  onFrom(e) { var items = this.data.items.slice(); items[e.currentTarget.dataset.index].fromIndex = +e.detail.value; this.setData({ items }); },
  onTo(e) { var items = this.data.items.slice(); items[e.currentTarget.dataset.index].toIndex = +e.detail.value; this.setData({ items }); },
  onAmount(e) { var items = this.data.items.slice(); items[e.currentTarget.dataset.index].amount = e.detail.value; this.setData({ items }); },
  onNote(e) { var items = this.data.items.slice(); items[e.currentTarget.dataset.index].note = e.detail.value; this.setData({ items }); },

  onSubmit() {
    if (this.data.gameId === 'demo') {
      wx.showModal({ title: '这是演示桌', content: '演示桌只用于查看界面，调整不会保存。', showCancel: false });
      return;
    }
    if (this.data.submitting) return;
    var players = this.data.players;
    var items = this.data.items.map((it) => ({
      from: players[it.fromIndex].id, to: players[it.toIndex].id,
      amount: parseInt(it.amount, 10) || 0, note: it.note || '人工调整'
    }));
    for (var i = 0; i < items.length; i++) {
      if (items[i].from === items[i].to) { wx.showToast({ title: '付款收款不能同一人', icon: 'none' }); return; }
      if (!(items[i].amount > 0)) { wx.showToast({ title: '每笔分数需为正整数', icon: 'none' }); return; }
    }
    var that = this;
    this.setData({ submitting: true });
    wx.showLoading({ title: '入账中' });
    api.call('mahjong-manual-adjust', { gameId: this.data.gameId, items })
      .then((res) => {
        wx.hideLoading(); that.setData({ submitting: false });
        if (!res.ok) { wx.showModal({ title: '没成功', content: res.error || '服务端拒绝', showCancel: false }); return; }
        wx.showToast({ title: '已入账', icon: 'success' });
        setTimeout(() => wx.navigateBack(), 700);
      })
      .catch((err) => { wx.hideLoading(); that.setData({ submitting: false }); wx.showModal({ title: '失败', content: err.message, showCancel: false }); });
  }
});
