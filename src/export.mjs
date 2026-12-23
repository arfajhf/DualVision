import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const sharp = require('sharp');

const formats = Object.freeze({
  png: {mime:'image/png', ext:'png'},
  jpg: {mime:'image/jpeg', ext:'jpg'},
  webp: {mime:'image/webp', ext:'webp'}
});
const MAX_PIXELS = 16_000_000;
const MAX_EXPORT_BYTES = 32 * 1024 * 1024;

export async function exportImage(data, format) {
  if (!Object.hasOwn(formats, format)) throw Object.assign(new Error('Unsupported export format.'), {status:400});
  let result;
  try {
    // Decode the actual source, auto-orient, and re-encode only the chosen image.
    // Do not copy metadata, embed the other image, or append container bytes.
    const image = sharp(data, {limitInputPixels:MAX_PIXELS, failOn:'error', pages:1}).rotate().toColourspace('srgb').timeout({seconds:10});
    if (format === 'png') result = await image.png({compressionLevel:6}).toBuffer();
    if (format === 'jpg') result = await image.flatten({background:'#ffffff'}).jpeg({quality:90}).toBuffer();
    if (format === 'webp') result = await image.webp({quality:90}).toBuffer();
  } catch {
    throw Object.assign(new Error('Cannot encode image. Check that it is valid and at most 16 megapixels.'), {status:422});
  }
  if (!result || result.length > MAX_EXPORT_BYTES) throw Object.assign(new Error('Export exceeds the 32 MiB limit.'), {status:413});
  return {...formats[format], data:result};
}
