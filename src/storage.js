// Image storage.
// - BLOB_READ_WRITE_TOKEN set: Vercel Blob (public URLs on *.public.blob.vercel-storage.com).
// - Otherwise: local disk in DATA_DIR/uploads, served at /uploads.
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./config');

const useBlob = !!process.env.BLOB_READ_WRITE_TOKEN;
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

async function saveUpload(name, buffer, contentType) {
  if (useBlob) {
    const { put } = require('@vercel/blob');
    const blob = await put('uploads/' + name, buffer, { access: 'public', contentType, addRandomSuffix: false });
    return blob.url;
  }
  if (process.env.VERCEL) {
    throw new Error('Image uploads need Vercel Blob. Add a Blob store to this project (Vercel → Storage).');
  }
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buffer);
  return '/uploads/' + name;
}

module.exports = { saveUpload, UPLOAD_DIR };
