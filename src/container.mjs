import { createHash } from 'node:crypto';

const MAGIC = Buffer.from('DVS1');
export const MAX_IMAGE = 6 * 1024 * 1024;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const pngSignature = Buffer.from([137,80,78,71,13,10,26,10]);

export function imageType(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_IMAGE || bytes.length < 12) throw new Error('Image must be between 12 bytes and 6 MiB.');
  if (bytes.subarray(0, 8).equals(pngSignature) && bytes.subarray(12,16).toString() === 'IHDR') return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217) return 'image/jpeg';
  throw new Error('Only PNG and JPEG files are accepted.');
}

export function pack(a, b) {
  const meta = {version: 1, images: [a,b].map(bytes => ({mime: imageType(bytes), size: bytes.length, sha256: hash(bytes)}))};
  const header = Buffer.from(JSON.stringify(meta));
  const size = Buffer.alloc(4); size.writeUInt32BE(header.length);
  return Buffer.concat([MAGIC, size, header, a, b]);
}

export function unpack(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8 || !bytes.subarray(0,4).equals(MAGIC)) throw new Error('Invalid DVS1 signature.');
  const length = bytes.readUInt32BE(4);
  if (length < 2 || length > 4096 || 8 + length > bytes.length) throw new Error('Invalid header length.');
  const meta = JSON.parse(bytes.subarray(8,8+length).toString('utf8'));
  if (meta.version !== 1 || !Array.isArray(meta.images) || meta.images.length !== 2) throw new Error('Invalid DVS1 manifest.');
  let offset = 8 + length;
  const images = meta.images.map(entry => {
    if (!Number.isSafeInteger(entry.size) || entry.size < 12 || entry.size > MAX_IMAGE || offset + entry.size > bytes.length) throw new Error('Invalid image size.');
    const data = bytes.subarray(offset, offset + entry.size); offset += entry.size;
    if (imageType(data) !== entry.mime || hash(data) !== entry.sha256) throw new Error('Image type or SHA-256 mismatch.');
    return {...entry, data};
  });
  if (offset !== bytes.length) throw new Error('Unexpected trailing bytes.');
  return {version: 1, size: bytes.length, sha256: hash(bytes), images};
}

export function inspect(bytes) {
  const {images, ...meta} = unpack(bytes);
  return {...meta, format: 'DVS1', integrity: 'verified', images: images.map(({data, ...entry}, i) => ({variant: i === 0 ? 'A' : 'B', ...entry}))};
}
