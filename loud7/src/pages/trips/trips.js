Page({
  onLoad(options) {
    const tripId = options && options.tripId;
    const query = tripId ? `?tripId=${encodeURIComponent(tripId)}` : '';
    wx.redirectTo({ url: `/ezaa/pages/trips/trips${query}` });
  }
});
