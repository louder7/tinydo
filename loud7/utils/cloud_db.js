const { CLOUD_ENV_ID } = require('../config/cloud');

function initCloud() {
  if (!wx.cloud || !CLOUD_ENV_ID) {
    return;
  }

  wx.cloud.init({
    env: CLOUD_ENV_ID || undefined,
    traceUser: true
  });
}

function getDb() {
  return wx.cloud.database();
}

function callFunction(name, data) {
  return wx.cloud.callFunction({
    name,
    data
  });
}

module.exports = {
  callFunction,
  getDb,
  initCloud
};
