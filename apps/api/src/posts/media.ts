import { LIMITS } from '@cap/shared';
import sharp from 'sharp';

export interface PreparedMedia {
  kind: 'image' | 'video';
  body: Buffer;
  contentType: 'image/jpeg' | 'video/mp4' | 'video/quicktime';
  extension: 'jpg' | 'mp4' | 'mov';
  width: number | null;
  height: number | null;
}

/** A file we will not take; the message is shown to the person who chose it. */
export class MediaError extends Error {}

const startsWith = (b: Buffer, bytes: number[], at = 0) => bytes.every((v, i) => b[at + i] === v);
const ascii = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString('latin1');

// The type is read from the bytes: a file's name and declared type are whatever the sender says.
function sniff(b: Buffer): 'image' | 'mp4' | 'mov' | null {
  if (startsWith(b, [0xff, 0xd8, 0xff]) || startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return 'image';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image';
  if (ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (brand === 'qt  ') return 'mov';
    // HEIC and AVIF photos share the container but are not video.
    return /^(heic|heix|mif1|msf1|avif|avis)$/.test(brand) ? null : 'mp4';
  }
  return null;
}

const MB = 1024 * 1024;
const UNSUPPORTED = 'We can use JPG, PNG or WebP photos and MP4 or MOV videos.';

/** Checks an upload and turns photos into the JPEG that Instagram requires. */
export async function prepareMedia(file: Buffer): Promise<PreparedMedia> {
  const type = sniff(file);
  if (type === 'image') {
    if (file.length > LIMITS.imageBytes) {
      throw new MediaError(`Photos must be ${LIMITS.imageBytes / MB} MB or smaller.`);
    }
    try {
      const { data, info } = await sharp(file)
        .rotate()
        .resize({ width: 1440, height: 1800, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 90 })
        .toBuffer({ resolveWithObject: true });
      return {
        kind: 'image',
        body: data,
        contentType: 'image/jpeg',
        extension: 'jpg',
        width: info.width,
        height: info.height,
      };
    } catch {
      throw new MediaError("We couldn't read that photo. Try saving it again.");
    }
  }
  if (type === 'mp4' || type === 'mov') {
    if (file.length > LIMITS.videoBytes) {
      throw new MediaError(`Videos must be ${LIMITS.videoBytes / MB} MB or smaller.`);
    }
    return {
      kind: 'video',
      body: file,
      contentType: type === 'mov' ? 'video/quicktime' : 'video/mp4',
      extension: type,
      width: null,
      height: null,
    };
  }
  throw new MediaError(UNSUPPORTED);
}
