// 规则档案页：管理多套命名规则模板（麻将计分分值自定义）。
// 两种模式：
//  - mode=pick（默认，从开桌页进来）：挑一套开新桌（冻结），或从默认档案开桌。
//  - mode=library：模板库管理（新建/编辑/删除）。
// 详见 docs/mahjong/规则档案.md。
//
// 输入约定（与卡路里模块一致）：输入框绑定**原始文本** fields.*Text，
// 避免每敲一个键就回写 value 导致光标跳位、无法清空重输；
// 真正参与算分的数值在 collectDraft() 里归一，越界当场给提示而不是静默改写。
const api = require('../../utils/api.js');
const rp = require('../../utils/rule_profile.js');

var MODE_PICK = 'pick';

Page({
  data: {
    mode: MODE_PICK,
    loading: true,
    saving: false,
    defaultRule: null,
    templates: [],      // {id,name,summary}
    // 编辑态
    editing: false,
    editId: '',         // 空=新建
    draft: null,        // 归一后的档案（算分与预览用）
    nameText: '',       // 规则名输入框文本
    fields: null,       // {pinghu, gangshangKaihua, baotingOpening, baotingAfterDiscard, gangs:{...}, chickens:{...}} 原始文本
    specialRows: [],    // {i,id,name,pointsText}
    errors: []
  },

  onLoad(options) {
    this.setData({ mode: options.mode === 'library' ? 'library' : MODE_PICK });
    this.load();
  },

  load() {
    var that = this;
    this.setData({ loading: true });
    return api.ruleTemplates()
      .then(function (res) {
        that.setData({
          loading: false,
          defaultRule: rp.normalizeRule(res.defaultRule),
          templates: (res.templates || []).map(function (t) {
            var r = rp.normalizeRule(t.rule);
            return { id: t.id, name: r.name, summary: summarize(r), rule: r };
          })
        });
      })
      .catch(function (err) {
        that.setData({ loading: false });
        wx.showModal({ title: '读不到规则模板', content: err.message || '网络异常，稍后再试', showCancel: false });
      });
  },

  // —— 模板库：新建（以默认档案为蓝本）——
  onNew() {
    this.openEditor('', rp.defaultRule());
  },

  // —— 模板库：编辑已有模板 ——
  onEdit(e) {
    var hit = this.data.templates.filter(function (t) { return t.id === e.currentTarget.dataset.id; })[0];
    if (hit) this.openEditor(hit.id, hit.rule);
  },

  // —— 出厂默认也能「照着改一套」：以默认档案为蓝本新建自己的模板 ——
  onEditDefault() {
    this.openEditor('', this.data.defaultRule || rp.defaultRule());
  },

  // —— 打开编辑器：把归一后的档案摊成「输入框文本」——
  openEditor(id, rule) {
    var r = rp.normalizeRule(rule);
    this.setData({
      editing: true,
      editId: id || '',
      draft: r,
      nameText: r.name,
      fields: {
        pinghu: String(r.pinghu),
        gangshangKaihua: String(r.gangshangKaihua),
        baotingOpening: String(r.baoting.opening),
        baotingAfterDiscard: String(r.baoting.afterDiscard),
        gangs: {
          ankong: String(r.gangs.ankong), bugang: String(r.gangs.bugang),
          zhigang: String(r.gangs.zhigang), hanbao: String(r.gangs.hanbao)
        },
        chickens: {
          c2: String(r.chickens.c2), c4: String(r.chickens.c4),
          c8: String(r.chickens.c8), c16: String(r.chickens.c16)
        }
      },
      specialRows: r.specials.map(function (s, i) {
        return { i: i, id: s.id, name: s.name, pointsText: String(s.points) };
      }),
      errors: []
    });
  },

  onCancelEdit() {
    this.setData({ editing: false, editId: '', draft: null, fields: null, specialRows: [], errors: [] });
  },

  onNameInput(e) {
    this.setData({ nameText: e.detail.value });
  },

  // —— 分值输入：只存文本，不回写数值 ——
  onScoreInput(e) {
    var path = e.currentTarget.dataset.path; // pinghu | gangs.ankong | chickens.c2 …
    var text = e.detail.value;
    var fields = this.data.fields;
    var parts = path.split('.');
    if (parts.length === 2) fields[parts[0]][parts[1]] = text;
    else fields[path] = text;
    this.setData({ fields: fields });
  },

  onSpecialName(e) {
    var rows = this.data.specialRows.slice();
    rows[+e.currentTarget.dataset.i] = Object.assign({}, rows[+e.currentTarget.dataset.i], { name: e.detail.value });
    this.setData({ specialRows: rows });
  },

  onSpecialPoints(e) {
    var rows = this.data.specialRows.slice();
    rows[+e.currentTarget.dataset.i] = Object.assign({}, rows[+e.currentTarget.dataset.i], { pointsText: e.detail.value });
    this.setData({ specialRows: rows });
  },

  // —— 牌型：新增（用户自定义牌型，生成稳定 id）——
  onAddSpecial() {
    var rows = this.data.specialRows.slice();
    if (rows.length >= rp.MAX_SPECIALS) {
      wx.showToast({ title: '牌型最多 ' + rp.MAX_SPECIALS + ' 个', icon: 'none' });
      return;
    }
    rows.push({ i: rows.length, id: rp.genId(), name: '', pointsText: '' });
    this.setData({ specialRows: rows });
  },

  // —— 牌型：删除（内置 id 也允许删；只是这张档案里不再有这个牌型）——
  onDelSpecial(e) {
    var rows = this.data.specialRows.slice();
    var gone = rows[+e.currentTarget.dataset.i];
    rows.splice(+e.currentTarget.dataset.i, 1);
    this.setData({ specialRows: rows });
    if (gone && gone.name) wx.showToast({ title: '已删掉「' + gone.name + '」', icon: 'none' });
  },

  // —— 存为模板 ——
  onSaveTemplate() {
    var that = this;
    var check = this.collectDraft();
    if (check.errors.length) { this.setData({ errors: check.errors }); return; }
    if (this.data.saving) return;
    this.setData({ saving: true, errors: [] });
    // 返回 promise：保存完成（含重新拉模板库）后调用方才算完
    return api.saveRuleTemplate(this.data.editId, check.rule)
      .then(function () {
        that.setData({ saving: false, editing: false, editId: '', draft: null, fields: null, specialRows: [] });
        return that.load().then(function () { wx.showToast({ title: '已存好', icon: 'success' }); });
      })
      .catch(function (err) {
        that.setData({ saving: false });
        wx.showModal({ title: '没存上', content: err.message, showCancel: false });
      });
  },

  // —— 从模板库删（只影响以后开的桌）——
  onRemove(e) {
    var that = this;
    var id = e.currentTarget.dataset.id;
    var name = e.currentTarget.dataset.name || '这套规则';
    wx.showModal({
      title: '删掉「' + name + '」？',
      content: '只是删掉这个模板。已经开出去的牌桌不受影响，桌上的分值不会变。',
      confirmText: '删掉',
      confirmColor: '#c0392b',
      success: function (res) {
        if (!res.confirm) return;
        api.removeRuleTemplate(id)
          .then(function () { return that.load(); })
          .then(function () { wx.showToast({ title: '已删掉', icon: 'success' }); })
          .catch(function (err) { wx.showModal({ title: '没删掉', content: err.message, showCancel: false }); });
      }
    });
  },

  // —— pick 模式：选定这套规则去开桌（可当场微调，不落模板）——
  onPickTemplate(e) {
    var hit = this.data.templates.filter(function (t) { return t.id === e.currentTarget.dataset.id; })[0];
    if (hit) this.confirmAndCreate(this.findRule(hit.id));
  },

  onPickDefault() {
    this.confirmAndCreate(this.data.defaultRule);
  },

  findRule(id) {
    var hit = this.data.templates.filter(function (t) { return t.id === id; })[0];
    return hit ? rp.normalizeRule(hit.rule) : null;
  },

  confirmAndCreate(rule) {
    if (!rule) return;
    var that = this;
    wx.showModal({
      title: '按「' + rule.name + '」开桌？',
      content: '开桌后这套分值就定下了，这张桌从头到尾都用它，中途不能改；想换分值要另开一桌。',
      confirmText: '就按这套开',
      cancelText: '再改改',
      success: function (res) {
        if (res.confirm) { that.doCreate(rule); return; }
        // 「再改改」：开一个不落库的临时微调
        that.openEditor('', rule);
        that.setData({ mode: 'tweak' });
      }
    });
  },

  // tweak 模式：微调完直接开桌（不存模板）
  onCreateFromTweak() {
    var check = this.collectDraft();
    if (check.errors.length) { this.setData({ errors: check.errors }); return; }
    this.doCreate(check.rule);
  },

  doCreate(rule) {
    var name = (wx.getStorageSync('mj_my_name') || '').trim();
    if (!name) {
      wx.showModal({ title: '先填名字', content: '回到上一页填上你的名字再开桌。', showCancel: false });
      return;
    }
    wx.showLoading({ title: '开桌中' });
    // 返回 promise：跳转/失败提示完成后调用方才算完
    return api.createTable(name, rule)
      .then(function (res) {
        if (!res.ok) throw new Error(res.error || '建桌失败');
        api.rememberGame({
          gameId: res.gameId, name: res.game.name, myPlayerId: res.game.players[0].id,
          createdAt: res.game.createdAt, updatedAt: res.game.updatedAt
        });
        return uploadMyAvatar(res.gameId).then(function () { return res; });
      })
      .then(function (res) {
        wx.hideLoading();
        wx.redirectTo({ url: '/mahjong/pages/table/table?gameId=' + res.gameId });
      })
      .catch(function (err) {
        wx.hideLoading();
        wx.showModal({ title: '没开成', content: err.message, showCancel: false });
      });
  },

  // 把输入框文本收成一份可用档案。越界/非法值**报出来**，不静默改写用户输入。
  collectDraft() {
    var errors = [];
    var f = this.data.fields || {};
    var rows = this.data.specialRows || [];

    function num(text, label) {
      var s = (text === undefined || text === null) ? '' : String(text).trim();
      if (s === '') return 0; // 清空 = 0 分，不是错误
      if (!/^\d+$/.test(s)) {
        errors.push(label + '只能填 0 或正整数，现在是「' + s + '」');
        return 0;
      }
      var n = parseInt(s, 10);
      if (n > rp.MAX_SCORE) {
        errors.push(label + '最大 ' + rp.MAX_SCORE + '，现在是 ' + n);
        return rp.MAX_SCORE;
      }
      return n;
    }

    var name = (this.data.nameText || '').trim();
    if (!name) errors.push('给这套规则起个名字，比如「老家打法」');

    var specials = [];
    rows.forEach(function (r) {
      var n = (r.name || '').trim();
      if (!n) return; // 没填名字的牌型直接忽略（用户可能只是点了「＋」还没写）
      specials.push({ id: r.id, name: n, points: num(r.pointsText, '牌型「' + n + '」的分值') });
    });
    if (rows.length && specials.length === 0) errors.push('至少留一个有名字的牌型');
    if (specials.length > rp.MAX_SPECIALS) errors.push('牌型最多 ' + rp.MAX_SPECIALS + ' 个');

    var rule = rp.normalizeRule({
      name: name,
      pinghu: num(f.pinghu, '平胡'),
      gangshangKaihua: num(f.gangshangKaihua, '杠上开花加分'),
      specials: specials.length ? specials : rp.defaultRule().specials,
      baoting: {
        opening: num(f.baotingOpening, '开局报听分'),
        afterDiscard: num(f.baotingAfterDiscard, '首张后报听分')
      },
      gangs: {
        ankong: num(f.gangs && f.gangs.ankong, '暗杠分'),
        bugang: num(f.gangs && f.gangs.bugang, '补杠分'),
        zhigang: num(f.gangs && f.gangs.zhigang, '点杠分'),
        hanbao: num(f.gangs && f.gangs.hanbao, '憨包杠分')
      },
      chickens: {
        c2: num(f.chickens && f.chickens.c2, '普通鸡分'),
        c4: num(f.chickens && f.chickens.c4, '冲锋鸡分'),
        c8: num(f.chickens && f.chickens.c8, '金鸡分'),
        c16: num(f.chickens && f.chickens.c16, '冲锋金鸡分')
      }
    });
    return { rule: rule, errors: errors };
  }
});

// 一行摘要：让用户不打开也能比较两套规则的差别
function summarize(rule) {
  var r = rp.normalizeRule(rule);
  var s = r.specials.map(function (x) { return x.name + '+' + x.points; }).join(' ');
  return '平胡' + r.pinghu + ' · ' + s + ' · 杠' + r.gangs.ankong + ' · 鸡' +
    r.chickens.c2 + '/' + r.chickens.c4 + '/' + r.chickens.c8 + '/' + r.chickens.c16;
}

// 有头像就顺手传；失败必须说出来，不能静默留下一个没头像的座位
function uploadMyAvatar(gameId) {
  var avatar = wx.getStorageSync('mj_my_avatar');
  if (!avatar) {
    wx.showToast({ title: '还没选头像，牌桌上先用名字', icon: 'none' });
    return Promise.resolve();
  }
  return api.uploadAvatar(gameId, avatar).catch(function () {
    wx.showToast({ title: '头像没传上去，牌桌先用名字', icon: 'none' });
  });
}
