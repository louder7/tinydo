const {
  canRevokeInvitation,
  createManualMember,
  exitMember,
  getDisplayStatus,
  resolveOrganizerOpenid,
  revokeInvitation
} = require('../../domain/member_domain');
const tripRepository = require('../../data/trip_repository');
const { MEDIA_ENABLED } = require('../../config/media');
const { preparePhoto, uploadPhoto, readPhoto } = require('../../utils/private_media');

Page({
  data: { loading: true, memberName: '', trip: null, members: [], mediaEnabled: MEDIA_ENABLED },

  onLoad(options) { this.tripId = options.tripId; },

  async onShow() { await this.loadTrip(); },

  onMemberNameInput(event) { this.setData({ memberName: event.detail.value }); },

  async loadTrip() {
    this.setData({ loading: true });
    try {
      const trip = await tripRepository.getTrip(this.tripId);
      const openid = await getApp().loadOpenId();
      this.trip = trip;
      const displayMembers = (trip.members || []).map((member) => {
        const isOwnWechatMember = Boolean(member.openid && member.openid === openid);
        return {
          ...member,
          avatarText: String(member.name || '?').charAt(0),
          avatarUrl: '',
          displayStatus: getDisplayStatus(member.id, trip.expenses || [], member.status),
          canRevoke: canRevokeInvitation(member.id, trip.expenses || [])
            && (!member.openid || isOwnWechatMember || resolveOrganizerOpenid(trip) === openid),
          canExit: !member.openid || isOwnWechatMember,
          canSetAvatar: MEDIA_ENABLED && member.status !== 'exited' && isOwnWechatMember
        };
      });
      this.setData({ trip, members: displayMembers, loading: false });
      if (MEDIA_ENABLED) {
        for (const member of displayMembers) {
          if (!(member.meta && member.meta.avatarFileId)) continue;
          try {
            const avatarUrl = await readPhoto(this.tripId, 'avatar', member.id, member.meta.avatarFileId);
            this.setData({ members: this.data.members.map((item) => item.id === member.id ? { ...item, avatarUrl } : item) });
          } catch (error) { /* 首字母占位保持可见。 */ }
        }
      }
    } catch (error) {
      this.setData({ loading: false, trip: null });
      if (error.code === 'NO_PERMISSION' || error.code === 'NOT_FOUND') {
        wx.redirectTo({ url: '/ezaa/pages/trips/trips' });
        return;
      }
      wx.showToast({ title: error.message || '加载失败', icon: 'none' });
    }
  },

  async addManualMember() {
    const name = this.data.memberName;
    try {
      const member = createManualMember(name);
      const trip = this.data.trip;
      const members = [...(trip.members || []), member];
      const result = await tripRepository.updateTrip(trip._id, trip.version, { members });
      if (!result.ok) throw new Error(result.message || '添加失败');
      this.setData({ memberName: '' });
      await this.loadTrip();
    } catch (error) {
      wx.showToast({ title: error.message || '添加失败', icon: 'none' });
    }
  },

  async onChooseAvatar(event) {
    const memberId = event.currentTarget.dataset.memberId;
    const member = this.data.members.find((item) => item.id === memberId);
    if (!member || !member.canSetAvatar || !event.detail.avatarUrl) return;
    try {
      const path = await preparePhoto(event.detail.avatarUrl);
      const fileId = await uploadPhoto(this.tripId, 'avatar', path, memberId);
      const result = await tripRepository.updateAvatar(this.tripId, this.data.trip.version, memberId, fileId);
      if (!result.ok) throw new Error(result.message || '保存头像失败');
      await this.loadTrip();
    } catch (error) { wx.showToast({ title: error.message || '保存头像失败', icon: 'none' }); }
  },

  async revokeOrExitMember(event) {
    const { memberId } = event.currentTarget.dataset;
    const trip = this.data.trip;
    const targetMember = (trip.members || []).find((member) => member.id === memberId);
    const isSelf = Boolean(targetMember && targetMember.openid && targetMember.openid === await getApp().loadOpenId());
    const actionLabel = canRevokeInvitation(memberId, trip.expenses || []) ? '移出' : '退出';
    if (isSelf) {
      const confirmed = await new Promise((resolve) => {
        wx.showModal({
          title: '确认退出？',
          content: '退出后历史账务保留，用同一微信再次加入可恢复。',
          confirmText: '退出',
          cancelText: '留下',
          success: (response) => resolve(response.confirm),
          fail: () => resolve(false)
        });
      });
      if (!confirmed) return;
    }
    let members;
    try {
      if (canRevokeInvitation(memberId, trip.expenses || [])) {
        members = revokeInvitation(trip.members || [], memberId, trip.expenses || []);
      } else {
        members = exitMember(trip.members || [], memberId);
      }
      const patch = { members };
      if (targetMember && targetMember.openid) {
        patch.memberOpenids = (trip.memberOpenids || []).filter((openid) => openid !== targetMember.openid);
      }
      const result = await tripRepository.updateTrip(trip._id, trip.version, patch);
      if (!result.ok) throw new Error(result.message || '操作失败');
      await this.loadTrip();
    } catch (error) {
      wx.showToast({ title: error.message || `${actionLabel}失败`, icon: 'none' });
    }
  },

  onShareAppMessage() {
    const trip = this.data.trip;
    return {
      title: trip ? `加入${trip.name}的旅行AA` : '加入旅行AA',
      path: `/ezaa/pages/trips/trips?tripId=${this.tripId}`
    };
  }
});
