import { constants, type Stats } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { extname, isAbsolute, relative, sep } from 'node:path';

type ImageDimensions = Readonly<{ width: number; height: number }>;

const maxHeaderBytes = 64 * 1024;
const maxCacheEntries = 4096;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const dimensionsCache = new Map<
  string,
  { fingerprint: string; dimensions: ImageDimensions | undefined }
>();

function dimensions(
  width: number,
  height: number,
): ImageDimensions | undefined {
  // Hints cannot meaningfully reserve more than the browser's image viewport.
  // Ignore malformed or unusually large values rather than propagating them.
  return width > 0 && height > 0 && width <= 100_000 && height <= 100_000
    ? { width, height }
    : undefined;
}

function exifSwapsAxes(exif: Buffer): boolean {
  // TIFF starts immediately after the EXIF identifier.
  if (exif.length < 14 || exif.toString('ascii', 0, 6) !== 'Exif\0\0')
    return false;
  const tiff = exif.subarray(6);
  const byteOrder = tiff.toString('ascii', 0, 2);
  if (byteOrder !== 'II' && byteOrder !== 'MM') return false;
  const littleEndian = byteOrder === 'II';
  const readUInt16 = (offset: number) =>
    littleEndian ? tiff.readUInt16LE(offset) : tiff.readUInt16BE(offset);
  const readUInt32 = (offset: number) =>
    littleEndian ? tiff.readUInt32LE(offset) : tiff.readUInt32BE(offset);
  if (readUInt16(2) !== 42) return false;
  const ifd = readUInt32(4);
  if (ifd < 8 || ifd + 2 > tiff.length) return false;
  const entries = Math.min(
    readUInt16(ifd),
    Math.floor((tiff.length - ifd - 2) / 12),
  );
  for (let index = 0; index < entries; index += 1) {
    const tag = ifd + 2 + index * 12;
    if (
      readUInt16(tag) === 0x112 &&
      readUInt16(tag + 2) === 3 &&
      readUInt32(tag + 4) === 1
    ) {
      const orientation = readUInt16(tag + 8);
      return orientation >= 5 && orientation <= 8;
    }
  }
  return false;
}

function jpegDimensions(bytes: Buffer): ImageDimensions | undefined {
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) return undefined;
  let position = 2;
  let swapAxes = false;
  let size: ImageDimensions | undefined;
  while (position + 4 <= bytes.length && bytes[position] === 0xff) {
    while (bytes[position] === 0xff) position += 1;
    const marker = bytes[position];
    position += 1;
    // Stop at the start of compressed image data or the end of the stream.
    if (marker === undefined || marker === 0xda || marker === 0xd9) break;
    if (position + 2 > bytes.length) break;
    const length = bytes.readUInt16BE(position);
    if (length < 2 || position + length > bytes.length) break;
    if (marker === 0xe1)
      swapAxes ||= exifSwapsAxes(
        bytes.subarray(position + 2, position + length),
      );
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc &&
      length >= 8
    ) {
      size = dimensions(
        bytes.readUInt16BE(position + 5),
        bytes.readUInt16BE(position + 3),
      );
    }
    position += length;
  }
  return size && swapAxes ? { width: size.height, height: size.width } : size;
}

function webpDimensions(bytes: Buffer): ImageDimensions | undefined {
  if (
    bytes.length < 25 ||
    bytes.toString('ascii', 0, 4) !== 'RIFF' ||
    bytes.toString('ascii', 8, 12) !== 'WEBP'
  )
    return undefined;
  const chunk = bytes.toString('ascii', 12, 16);
  const chunkSize = bytes.readUInt32LE(16);
  if (chunk === 'VP8X' && chunkSize >= 10 && bytes.length >= 30) {
    // Extended WebP may carry rotation in EXIF after the image data. Do not
    // give the browser a potentially incorrect ratio without reading that EXIF.
    if ((bytes.readUInt8(20) & 0x08) !== 0) return undefined;
    return dimensions(1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3));
  }
  if (chunk === 'VP8L' && chunkSize >= 5 && bytes[20] === 0x2f) {
    const frame = bytes.readUInt32LE(21);
    return dimensions((frame & 0x3fff) + 1, ((frame >>> 14) & 0x3fff) + 1);
  }
  if (
    chunk === 'VP8 ' &&
    chunkSize >= 10 &&
    bytes.length >= 30 &&
    bytes.readUIntBE(23, 3) === 0x9d012a
  ) {
    return dimensions(
      bytes.readUInt16LE(26) & 0x3fff,
      bytes.readUInt16LE(28) & 0x3fff,
    );
  }
}

export function parseImageDimensions(
  bytes: Buffer,
  extension: string,
): ImageDimensions | undefined {
  if (extension === '.png') {
    if (
      bytes.length < 24 ||
      !bytes.subarray(0, 8).equals(pngSignature) ||
      bytes.readUInt32BE(8) !== 13 ||
      bytes.toString('ascii', 12, 16) !== 'IHDR'
    )
      return undefined;
    return dimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
  }
  if (extension === '.jpg' || extension === '.jpeg')
    return jpegDimensions(bytes);
  if (extension === '.webp') return webpDimensions(bytes);
}

/** Read bounded metadata only for assets the existing route can serve. */
export async function readImageDimensions(
  directory: string,
  target: string,
  info: Stats,
): Promise<ImageDimensions | undefined> {
  const extension = extname(target).toLowerCase();
  const limit =
    extension === '.png'
      ? 24
      : extension === '.webp'
        ? 30
        : extension === '.jpg' || extension === '.jpeg'
          ? maxHeaderBytes
          : 0;
  if (!limit || !info.size) return undefined;
  const fingerprint = `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
  try {
    const [actualDirectory, actualTarget] = await Promise.all([
      realpath(directory),
      realpath(target),
    ]);
    const path = relative(actualDirectory, actualTarget);
    if (
      !path ||
      path.startsWith('..') ||
      path.includes(`${sep}..${sep}`) ||
      isAbsolute(path)
    )
      return undefined;
    const cached = dimensionsCache.get(actualTarget);
    if (cached?.fingerprint === fingerprint) {
      dimensionsCache.delete(actualTarget);
      dimensionsCache.set(actualTarget, cached);
      return cached.dimensions;
    }
    const file = await open(
      actualTarget,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const opened = await file.stat();
      if (
        !opened.isFile() ||
        opened.dev !== info.dev ||
        opened.ino !== info.ino
      )
        return undefined;
      const bytes = Buffer.allocUnsafe(Math.min(info.size, limit));
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
      const result = parseImageDimensions(
        bytes.subarray(0, bytesRead),
        extension,
      );
      dimensionsCache.delete(actualTarget);
      dimensionsCache.set(actualTarget, { fingerprint, dimensions: result });
      if (dimensionsCache.size > maxCacheEntries) {
        const oldest = dimensionsCache.keys().next().value;
        if (oldest !== undefined) dimensionsCache.delete(oldest);
      }
      return result;
    } finally {
      await file.close();
    }
  } catch {
    return undefined;
  }
}
