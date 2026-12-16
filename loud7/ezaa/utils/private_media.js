const { callFunction } = require('../../utils/cloud_db');
const { MEDIA_ENABLED } = require('../config/media');
const MAX_BYTES = 1024 * 1024;

function requireEnabled() {
  if (!MEDIA_ENABLED) throw new Error('照片功能暂未开放');
}

async function choosePhoto() {
  requireEnabled();
  const choice = await new Promise((resolve, reject) => wx.chooseImage({
    count: 1, sizeType: ['compressed'], sourceType: ['camera', 'album'], success: resolve, fail: reject
  }));
  return preparePhoto(choice.tempFilePaths[0]);
}

async function preparePhoto(sourcePath) {
  requireEnabled();
  if (!sourcePath) throw new Error('没有选择照片');
  let path = sourcePath;
  const fileSize = (filePath) => new Promise((resolve, reject) => wx.getFileInfo({
    filePath, success: (result) => resolve(result.size), fail: reject
  }));
  for (const options of [{ quality: 75, compressedWidth: 1800 }, { quality: 50, compressedWidth: 1400 }]) {
    if (await fileSize(path) <= MAX_BYTES) return path;
    try {
      const compressed = await new Promise((resolve, reject) => wx.compressImage({
        src: path, ...options, success: resolve, fail: reject
      }));
      path = compressed.tempFilePath;
    } catch (error) { break; }
  }
  if (await fileSize(path) > MAX_BYTES) throw new Error('照片压缩后仍超过 1 MB，请换一张');
  return path;
}

function readBase64(path) {
  return new Promise((resolve, reject) => wx.getFileSystemManager().readFile({ filePath: path, encoding: 'base64', success: (result) => resolve(result.data), fail: reject }));
}

async function uploadPhoto(tripId, purpose, path, memberId) {
  requireEnabled();
  const base64 = await readBase64(path);
  const result = (await callFunction('ezaa-media-service', { action: 'upload', tripId, purpose, memberId, base64 })).result;
  if (!result.ok) throw new Error(result.message || '照片上传失败');
  return result.fileId;
}

async function readPhoto(tripId, purpose, targetId, fileId) {
  requireEnabled();
  const parts = [];
  let extension = 'jpg';
  let chunks = 1;
  for (let chunk = 0; chunk < chunks; chunk++) {
    const result = (await callFunction('ezaa-media-service', { action: 'read', tripId, purpose, targetId, chunk })).result;
    if (!result.ok) throw new Error(result.message || '照片读取失败');
    chunks = result.chunks;
    extension = result.extension;
    parts.push(result.base64);
  }
  const imageId = String(fileId || targetId || tripId).split('/').pop().replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `${wx.env.USER_DATA_PATH}/ezaa_${tripId}_${purpose}_${imageId}.${extension}`;
  await new Promise((resolve, reject) => wx.getFileSystemManager().writeFile({ filePath: path, data: parts.join(''), encoding: 'base64', success: resolve, fail: reject }));
  return path;
}

module.exports = { choosePhoto, preparePhoto, uploadPhoto, readPhoto };
