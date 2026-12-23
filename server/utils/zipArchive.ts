import path from 'path';
import zlib from 'zlib';

// Standard IEEE 802.3 CRC-32 table used by PKZIP / WinZip
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

/**
 * Checks whether a buffer begins with a standard PKZIP / WinZip local file header.
 */
export function isZipBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07) &&
    (buf[3] === 0x04 || buf[3] === 0x06 || buf[3] === 0x08)
  );
}

/**
 * Creates a standard WinZip / PKZIP 2.0 compatible .zip archive containing a single file
 * compressed with DEFLATE (method 8). Compatible with WinZip, Windows Explorer, 7-Zip,
 * macOS Archive Utility, and email attachment scanners (Gmail, Outlook, Yahoo).
 */
export function createSingleFileZipBuffer(entryName: string, content: Buffer): Buffer {
  const safeName = path.basename(entryName || 'backup.db').replace(/[\\/]/g, '_');
  const nameBuf = Buffer.from(safeName, 'utf8');
  const compressed = zlib.deflateRawSync(content, { level: zlib.constants.Z_BEST_SPEED });
  const useDeflate = compressed.length < content.length;
  const payload = useDeflate ? compressed : content;
  const method = useDeflate ? 8 : 0;
  const checksum = crc32(content);
  const { dosTime, dosDate } = getDosDateTime(new Date());

  // 1. Local file header (30 bytes + filename)
  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0); // Signature
  localHeader.writeUInt16LE(20, 4); // Version needed (2.0)
  localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
  localHeader.writeUInt16LE(method, 8); // Compression method
  localHeader.writeUInt16LE(dosTime, 10);
  localHeader.writeUInt16LE(dosDate, 12);
  localHeader.writeUInt32LE(checksum, 14);
  localHeader.writeUInt32LE(payload.length, 18); // Compressed size
  localHeader.writeUInt32LE(content.length, 22); // Uncompressed size
  localHeader.writeUInt16LE(nameBuf.length, 26); // File name length
  localHeader.writeUInt16LE(0, 28); // Extra field length

  // 2. Central directory header (46 bytes + filename)
  const centralHeader = Buffer.alloc(46);
  centralHeader.writeUInt32LE(0x02014b50, 0); // Signature
  centralHeader.writeUInt16LE(20, 4); // Version made by
  centralHeader.writeUInt16LE(20, 6); // Version needed
  centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
  centralHeader.writeUInt16LE(method, 10);
  centralHeader.writeUInt16LE(dosTime, 12);
  centralHeader.writeUInt16LE(dosDate, 14);
  centralHeader.writeUInt32LE(checksum, 16);
  centralHeader.writeUInt32LE(payload.length, 20);
  centralHeader.writeUInt32LE(content.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt16LE(0, 30); // Extra length
  centralHeader.writeUInt16LE(0, 32); // Comment length
  centralHeader.writeUInt16LE(0, 34); // Disk start
  centralHeader.writeUInt16LE(0, 36); // Internal attrs
  centralHeader.writeUInt32LE(0, 38); // External attrs
  centralHeader.writeUInt32LE(0, 42); // Relative offset of local header

  const centralDirOffset = localHeader.length + nameBuf.length + payload.length;
  const centralDirSize = centralHeader.length + nameBuf.length;

  // 3. End of central directory record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // Signature
  eocd.writeUInt16LE(0, 4); // Disk number
  eocd.writeUInt16LE(0, 6); // Disk with CD
  eocd.writeUInt16LE(1, 8); // Total entries on disk
  eocd.writeUInt16LE(1, 10); // Total entries
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(centralDirOffset, 16);
  eocd.writeUInt16LE(0, 20); // Comment length

  return Buffer.concat([localHeader, nameBuf, payload, centralHeader, nameBuf, eocd]);
}

const MAX_EXTRACTED_BYTES = 200 * 1024 * 1024; // 200 MB zip-bomb guard

/**
 * Extracts the best matching file (e.g. .db / .sqlite) from a standard PKZIP / WinZip buffer.
 * Supports STORE (0) and DEFLATE (8) compression methods safely with size guard.
 */
export function extractFirstFileFromZipBuffer(
  zipBuffer: Buffer,
  preferredExtensions: string[] = ['.db', '.sqlite', '.sqlite3', '.bak', '.json']
): { filename: string; data: Buffer } | null {
  if (!isZipBuffer(zipBuffer)) return null;

  // Locate End of Central Directory (EOCD) scanning backward up to 64 KB + 22 bytes
  const minPos = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= minPos; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  interface Candidate {
    filename: string;
    method: number;
    compressedSize: number;
    uncompressedSize: number;
    localHeaderOffset: number;
    score: number;
  }

  const candidates: Candidate[] = [];
  for (let i = 0; i < totalEntries && cdOffset + 46 <= zipBuffer.length; i++) {
    if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) break;
    const method = zipBuffer.readUInt16LE(cdOffset + 10);
    const compressedSize = zipBuffer.readUInt32LE(cdOffset + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cdOffset + 24);
    const nameLen = zipBuffer.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);
    const rawName = zipBuffer.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    // Skip directories and macOS metadata files
    if (!rawName || rawName.endsWith('/') || rawName.includes('__MACOSX/')) continue;
    const baseName = path.basename(rawName);
    if (!baseName || baseName.startsWith('._')) continue;

    const lower = baseName.toLowerCase();
    const extIdx = preferredExtensions.findIndex((ext) => lower.endsWith(ext));
    candidates.push({
      filename: baseName,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      score: extIdx >= 0 ? extIdx : 999,
    });
  }

  candidates.sort((a, b) => a.score - b.score);

  for (const cand of candidates) {
    if (cand.method !== 0 && cand.method !== 8) continue;
    if (cand.uncompressedSize > MAX_EXTRACTED_BYTES) continue;
    const lfh = cand.localHeaderOffset;
    if (lfh + 30 > zipBuffer.length || zipBuffer.readUInt32LE(lfh) !== 0x04034b50) continue;

    const lfhNameLen = zipBuffer.readUInt16LE(lfh + 26);
    const lfhExtraLen = zipBuffer.readUInt16LE(lfh + 28);
    const dataStart = lfh + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + cand.compressedSize;
    if (dataEnd > zipBuffer.length) continue;

    const compressedSlice = zipBuffer.subarray(dataStart, dataEnd);
    try {
      const data =
        cand.method === 0
          ? Buffer.from(compressedSlice)
          : zlib.inflateRawSync(compressedSlice, { maxOutputLength: MAX_EXTRACTED_BYTES });
      return { filename: cand.filename, data };
    } catch {
      continue;
    }
  }

  return null;
}

export function getZipFilenameForDb(dbFilename: string): string {
  const clean = path.basename(dbFilename || 'Abrar_Backup.db').replace(/[^a-zA-Z0-9._-]/g, '_');
  if (clean.toLowerCase().endsWith('.zip')) return clean;
  if (/\.(db|sqlite|sqlite3)$/i.test(clean)) {
    return clean.replace(/\.(db|sqlite|sqlite3)$/i, '.zip');
  }
  return `${clean}.zip`;
}
