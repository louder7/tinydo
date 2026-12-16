const { callFunction } = require('../../utils/cloud_db');

async function listTrips(openid) {
  const result = await callFunction('ezaa-trip-service', {
    action: 'list',
    openid
  });

  return result.result.data || [];
}

async function getTrip(tripId) {
  const result = await callFunction('ezaa-trip-service', {
    action: 'get',
    tripId
  });

  if (!result.result.ok) {
    const error = new Error(result.result.message || '加载失败');
    error.code = result.result.code;
    throw error;
  }

  return result.result.data;
}

async function createTrip(trip) {
  const result = await callFunction('ezaa-trip-service', {
    action: 'create',
    trip
  });

  if (!result.result.ok) {
    throw new Error(result.result.message || '创建失败');
  }

  return result.result.tripId;
}

async function updateTrip(tripId, version, patch) {
  const result = await callFunction('ezaa-update-trip', {
    tripId,
    version,
    patch
  });

  return result.result;
}

async function addRecord(tripId, version, input) {
  const result = await callFunction('ezaa-add-record', {
    tripId,
    version,
    input
  });

  return result.result;
}

async function revokeRecord(tripId, version, recordId, reason) {
  const result = await callFunction('ezaa-update-trip', {
    action: 'revokeRecord',
    tripId,
    version,
    recordId,
    reason
  });

  return result.result;
}

async function updateItinerary(tripId, version, itinerary) {
  const result = await callFunction('ezaa-update-trip', { action: 'updateItinerary', tripId, version, itinerary });
  return result.result;
}

async function updateAvatar(tripId, version, memberId, fileId) {
  const result = await callFunction('ezaa-update-trip', { action: 'updateAvatar', tripId, version, memberId, fileId });
  return result.result;
}

async function joinTrip(tripId, name) {
  const result = await callFunction('ezaa-join-trip', {
    tripId,
    name
  });

  return result.result;
}

async function markPayment(tripId, version, payment) {
  const result = await callFunction('ezaa-update-trip', { action: 'markPayment', tripId, version, payment });
  return result.result;
}

async function unmarkPayment(tripId, version, paymentId) {
  const result = await callFunction('ezaa-update-trip', { action: 'unmarkPayment', tripId, version, paymentId });
  return result.result;
}

module.exports = {
  addRecord,
  createTrip,
  getTrip,
  joinTrip,
  listTrips,
  revokeRecord,
  updateTrip,
  updateItinerary,
  updateAvatar,
  markPayment,
  unmarkPayment
};
