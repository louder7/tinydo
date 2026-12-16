// 位置管理：定位、城市搜索、最近城市匹配、本地缓存。
// 坐标只留在设备本地，不上传服务器。
const { CITIES, MATCH_RADIUS_KM } = require('../data/cities.js');

const STORAGE_KEY = 'sky_profile';

// haversine 球面距离（公里）。
function distanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// 最近城市匹配。超过 MATCH_RADIUS_KM 时返回 matched:false，
// 由界面提示用户手动选择，不得静默显示一个错误城市名。
function nearest(lat, lon) {
  // 纬度超出 ±90 或经度超出 ±180 时不得参与匹配，否则会匹配到南半球镜像城市。
  if (typeof lat !== 'number' || typeof lon !== 'number' ||
      !Number.isFinite(lat) || !Number.isFinite(lon) ||
      lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return { matched: false, reason: 'invalid', distanceKm: null, city: null };
  }
  let best = null, bestD = Infinity;
  for (let i = 0; i < CITIES.length; i++) {
    const c = CITIES[i];
    const d = distanceKm(lat, lon, c.lat, c.lon);
    if (d < bestD) { bestD = d; best = c; }
  }
  const matched = bestD <= MATCH_RADIUS_KM;
  return {
    matched: matched,
    reason: matched ? 'ok' : 'tooFar',
    distanceKm: Math.round(bestD * 10) / 10,
    city: best ? { name: best.n, province: best.p, lat: best.lat, lon: best.lon } : null
  };
}

// 城市搜索：名称或省份包含关键字即命中，名称命中权重更高。
function search(keyword) {
  const kw = String(keyword || '').trim();
  if (!kw) return [];
  const hits = [];
  for (let i = 0; i < CITIES.length; i++) {
    const c = CITIES[i];
    const inName = c.n.indexOf(kw) >= 0;
    const inProv = c.p.indexOf(kw) >= 0;
    if (!inName && !inProv) continue;
    hits.push({
      name: c.n,
      province: c.p,
      lat: c.lat,
      lon: c.lon,
      // 精确开头命中排前面
      score: (c.n.indexOf(kw) === 0 ? 0 : 1) + (inName ? 0 : 0.5)
    });
  }
  hits.sort(function (a, b) {
    if (a.score !== b.score) return a.score - b.score;
    return a.name.length - b.name.length;
  });
  return hits.slice(0, 30);
}

function load(wx) {
  try {
    const v = wx.getStorageSync(STORAGE_KEY);
    if (v && typeof v.lat === 'number' && typeof v.lon === 'number') return v;
  } catch (e) { /* 存储不可用时按未缓存处理 */ }
  return null;
}

function save(wx, profile) {
  try {
    wx.setStorageSync(STORAGE_KEY, profile);
  } catch (e) { /* 缓存失败不影响使用 */ }
}

function clear(wx) {
  try { wx.removeStorageSync(STORAGE_KEY); } catch (e) { /* 忽略 */ }
}

// 请求当前位置。权限被拒或失败时 resolve 为 { ok:false }，
// 不抛错、不弹系统提示，页面据此降级为手动选城市。
function locate(wx) {
  return new Promise(function (resolve) {
    if (!wx || typeof wx.getLocation !== 'function') {
      resolve({ ok: false, reason: 'unsupported' });
      return;
    }
    wx.getLocation({
      type: 'wgs84',
      success: function (res) {
        if (typeof res.latitude !== 'number' || typeof res.longitude !== 'number') {
          resolve({ ok: false, reason: 'badPayload' });
          return;
        }
        resolve({ ok: true, lat: res.latitude, lon: res.longitude });
      },
      fail: function (err) {
        const msg = (err && err.errMsg) || '';
        resolve({ ok: false, reason: msg.indexOf('auth') >= 0 || msg.indexOf('deny') >= 0 ? 'denied' : 'failed' });
      }
    });
  });
}

module.exports = {
  STORAGE_KEY: STORAGE_KEY,
  MATCH_RADIUS_KM: MATCH_RADIUS_KM,
  cityCount: CITIES.length,
  distanceKm: distanceKm,
  nearest: nearest,
  search: search,
  locate: locate,
  load: load,
  save: save,
  clear: clear
};