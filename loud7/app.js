const { initCloud, callFunction } = require('./utils/cloud_db');

App({
  onLaunch() {
    initCloud();
  },

  async loadOpenId() {
    if (this.globalData.openid) {
      return this.globalData.openid;
    }

    const result = await callFunction('ezaa-get-open-id', {});
    this.globalData.openid = result.result.openid;
    return this.globalData.openid;
  },

  globalData: {
    openid: '',
    currentGame: null
  }
});
