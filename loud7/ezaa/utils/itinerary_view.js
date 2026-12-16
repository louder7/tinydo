// 行程目的地既可能是旧版纯文本，也可能是新版地图选点对象；统一在这里收敛。
function placeName(place) {
  if (!place) return '';
  if (typeof place === 'string') return place;
  return String(place.name || '');
}

function placeHasLocation(place) {
  return !!place && typeof place !== 'string'
    && Number.isFinite(place.latitude) && Number.isFinite(place.longitude);
}

function placeSubtitle(place) {
  if (!place || typeof place === 'string') return '';
  return String(place.address || '');
}

// 行程窗口：出发/结束日期（YYYY-MM-DD）。缺失的一侧留空，表示该侧不设限。
function tripWindow(itinerary) {
  const source = itinerary || {};
  return {
    start: String(source.startLocal || '').slice(0, 10),
    end: String(source.endLocal || '').slice(0, 10)
  };
}

function outOfWindow(date, window) {
  const bounds = window || tripWindow();
  if (!date || !bounds.start && !bounds.end) return '';
  if (bounds.start && date < bounds.start) return bounds.start;
  if (bounds.end && date > bounds.end) return bounds.end;
  return '';
}

module.exports = {
  placeName,
  placeHasLocation,
  placeSubtitle,
  tripWindow,
  outOfWindow
};
