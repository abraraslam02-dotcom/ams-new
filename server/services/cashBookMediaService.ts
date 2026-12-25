import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Request, Response } from 'express';
import { getDatabase } from '../db/connection.ts';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_SLIP_BYTES = 5 * 1024 * 1024; // 5MB compressed limit per slip

export interface CashBookAttachmentDTO {
  id: number;
  voucher_id: number;
  attachment_key: string;
  file_name: string;
  mime_type: string;
  caption: string;
  size_bytes: number;
  uploaded_by: string;
  created_at: string;
  image_url: string;
  thumbnail_url: string;
}

export function getCashBookSlipsDir(): string {
  const dir = path.resolve(process.cwd(), 'data', 'uploads', 'cashbook-slips');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function ensureCashBookAttachmentTable(db = getDatabase()): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cash_book_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_id INTEGER NOT NULL,
      attachment_key TEXT NOT NULL UNIQUE,
      file_name TEXT NOT NULL DEFAULT 'slip.jpg',
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      caption TEXT DEFAULT '',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      image_data_url TEXT NOT NULL,
      thumbnail_data_url TEXT NOT NULL DEFAULT '',
      uploaded_by TEXT NOT NULL DEFAULT 'Super Admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (voucher_id) REFERENCES cash_book_vouchers(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cb_attachments_voucher ON cash_book_attachments(voucher_id);
    CREATE INDEX IF NOT EXISTS idx_cb_attachments_key ON cash_book_attachments(attachment_key);
  `);
}

function parseSlipDataUrl(dataUrl: string): { mimeType: string; buffer: Buffer } {
  const match = String(dataUrl || '').match(/^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Invalid bank slip image format. Expected JPG, JPEG, PNG, or WebP.');
  }
  const mimeType = match[1].toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error(`Unsupported slip format (${mimeType}). Allowed formats: JPG, JPEG, PNG, WebP.`);
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded bank slip image is empty.');
  }
  if (buffer.length > MAX_SLIP_BYTES) {
    throw new Error('Bank slip image exceeds 5 MB limit after compression. Please pick a smaller image.');
  }
  return { mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType, buffer };
}

function writeSlipDiskMirror(
  attachmentKey: string,
  mimeType: string,
  fullBuf: Buffer,
  thumbBuf?: Buffer
): void {
  try {
    const dir = getCashBookSlipsDir();
    const ext = MIME_TO_EXT[mimeType] || 'jpg';
    fs.writeFileSync(path.join(dir, `${attachmentKey}.${ext}`), fullBuf);
    if (thumbBuf) {
      fs.writeFileSync(path.join(dir, `${attachmentKey}_thumb.${ext}`), thumbBuf);
    }
  } catch (err) {
    console.warn('[AMS CashBook Media] Disk mirror write warning:', err);
  }
}

function removeSlipDiskMirror(attachmentKey: string): void {
  try {
    const dir = getCashBookSlipsDir();
    for (const ext of ['jpg', 'png', 'webp']) {
      const fullPath = path.join(dir, `${attachmentKey}.${ext}`);
      const thumbPath = path.join(dir, `${attachmentKey}_thumb.${ext}`);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
    }
  } catch (err) {
    console.warn('[AMS CashBook Media] Disk cleanup warning:', err);
  }
}

function toAttachmentDTO(row: Record<string, any>): CashBookAttachmentDTO {
  const key = String(row.attachment_key || '');
  return {
    id: Number(row.id),
    voucher_id: Number(row.voucher_id),
    attachment_key: key,
    file_name: String(row.file_name || 'slip.jpg'),
    mime_type: String(row.mime_type || 'image/jpeg'),
    caption: String(row.caption || ''),
    size_bytes: Number(row.size_bytes || 0),
    uploaded_by: String(row.uploaded_by || 'Super Admin'),
    created_at: String(row.created_at || ''),
    image_url: `/api/cash-book/slips/${key}`,
    thumbnail_url: `/api/cash-book/slips/${key}?thumb=1`,
  };
}

export function saveCashBookAttachment(params: {
  voucherId: number;
  imageDataUrl: string;
  thumbnailDataUrl?: string;
  fileName?: string;
  caption?: string;
  uploadedBy?: string;
}): CashBookAttachmentDTO {
  const db = getDatabase();
  ensureCashBookAttachmentTable(db);

  const parsedMain = parseSlipDataUrl(params.imageDataUrl);
  const parsedThumb = params.thumbnailDataUrl
    ? parseSlipDataUrl(params.thumbnailDataUrl)
    : parsedMain;

  const attachmentKey = `slip_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
  const cleanFilename = String(params.fileName || 'bank_slip.jpg')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);
  const cleanCaption = String(params.caption || '').trim().slice(0, 240);

  const normalizedMain = `data:${parsedMain.mimeType};base64,${parsedMain.buffer.toString('base64')}`;
  const normalizedThumb = `data:${parsedThumb.mimeType};base64,${parsedThumb.buffer.toString('base64')}`;

  const result = db
    .prepare(
      `INSERT INTO cash_book_attachments (
        voucher_id, attachment_key, file_name, mime_type, caption, size_bytes,
        image_data_url, thumbnail_data_url, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.voucherId,
      attachmentKey,
      cleanFilename,
      parsedMain.mimeType,
      cleanCaption,
      parsedMain.buffer.length,
      normalizedMain,
      normalizedThumb,
      String(params.uploadedBy || 'Super Admin')
    );

  writeSlipDiskMirror(attachmentKey, parsedMain.mimeType, parsedMain.buffer, parsedThumb.buffer);

  const inserted = db
    .prepare(
      `SELECT id, voucher_id, attachment_key, file_name, mime_type, caption, size_bytes, uploaded_by, created_at
       FROM cash_book_attachments WHERE id = ?`
    )
    .get(Number(result.lastInsertRowid)) as Record<string, any>;

  return toAttachmentDTO(inserted);
}

export function listCashBookAttachments(voucherId: number): CashBookAttachmentDTO[] {
  const db = getDatabase();
  ensureCashBookAttachmentTable(db);
  const rows = db
    .prepare(
      `SELECT id, voucher_id, attachment_key, file_name, mime_type, caption, size_bytes, uploaded_by, created_at
       FROM cash_book_attachments
       WHERE voucher_id = ?
       ORDER BY id ASC`
    )
    .all(voucherId) as Array<Record<string, any>>;
  return rows.map(toAttachmentDTO);
}

export function listCashBookAttachmentsByVoucherIds(
  voucherIds: number[]
): Map<number, CashBookAttachmentDTO[]> {
  const result = new Map<number, CashBookAttachmentDTO[]>();
  const cleanIds = Array.from(new Set(voucherIds.filter((n) => Number.isFinite(n) && n > 0)));
  if (cleanIds.length === 0) return result;

  const db = getDatabase();
  ensureCashBookAttachmentTable(db);
  const placeholders = cleanIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT id, voucher_id, attachment_key, file_name, mime_type, caption, size_bytes, uploaded_by, created_at
       FROM cash_book_attachments
       WHERE voucher_id IN (${placeholders})
       ORDER BY id ASC`
    )
    .all(...cleanIds) as Array<Record<string, any>>;

  for (const row of rows) {
    const dto = toAttachmentDTO(row);
    const list = result.get(dto.voucher_id) || [];
    list.push(dto);
    result.set(dto.voucher_id, list);
  }
  return result;
}

export function deleteCashBookAttachment(attachmentId: number): CashBookAttachmentDTO | null {
  const db = getDatabase();
  ensureCashBookAttachmentTable(db);
  const existing = db
    .prepare(
      `SELECT id, voucher_id, attachment_key, file_name, mime_type, caption, size_bytes, uploaded_by, created_at
       FROM cash_book_attachments WHERE id = ?`
    )
    .get(attachmentId) as Record<string, any> | undefined;

  if (!existing) return null;
  db.prepare('DELETE FROM cash_book_attachments WHERE id = ?').run(attachmentId);
  removeSlipDiskMirror(String(existing.attachment_key));
  return toAttachmentDTO(existing);
}

export function deleteAllAttachmentsForVoucher(voucherId: number): void {
  try {
    const db = getDatabase();
    ensureCashBookAttachmentTable(db);
    const rows = db
      .prepare('SELECT id, attachment_key FROM cash_book_attachments WHERE voucher_id = ?')
      .all(voucherId) as Array<{ id: number; attachment_key: string }>;
    if (rows.length === 0) return;
    db.prepare('DELETE FROM cash_book_attachments WHERE voucher_id = ?').run(voucherId);
    for (const r of rows) {
      removeSlipDiskMirror(r.attachment_key);
    }
  } catch (err) {
    console.warn('[AMS CashBook Media] Voucher attachment cleanup warning:', err);
  }
}

/**
 * Express GET handler mounted at /api/cash-book/slips/:attachmentKey
 * Serves bank/deposit slip images cleanly to <img> tags, print previews, and PDF generators.
 */
export function handleServeCashBookSlip(req: Request, res: Response): void {
  try {
    const rawKey = String(req.params.attachmentKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!rawKey) {
      res.status(400).json({ success: false, error: 'Invalid slip attachment key' });
      return;
    }

    const wantThumb = req.query.thumb === '1' || req.query.thumb === 'true';
    const wantDownload = req.query.download === '1' || req.query.download === 'true';
    const dir = getCashBookSlipsDir();

    if (!wantDownload) {
      for (const ext of ['webp', 'jpg', 'png']) {
        const candidate = path.join(dir, wantThumb ? `${rawKey}_thumb.${ext}` : `${rawKey}.${ext}`);
        if (fs.existsSync(candidate)) {
          const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
          res.setHeader('Content-Type', mime);
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.sendFile(candidate);
          return;
        }
      }
    }

    const db = getDatabase();
    ensureCashBookAttachmentTable(db);
    const row = db
      .prepare(
        'SELECT file_name, mime_type, image_data_url, thumbnail_data_url FROM cash_book_attachments WHERE attachment_key = ?'
      )
      .get(rawKey) as
      | {
          file_name: string;
          mime_type: string;
          image_data_url: string;
          thumbnail_data_url: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ success: false, error: 'Bank slip image not found' });
      return;
    }

    const sourceDataUrl =
      wantThumb && row.thumbnail_data_url ? row.thumbnail_data_url : row.image_data_url;
    const parsed = parseSlipDataUrl(sourceDataUrl);
    const fullParsed = wantThumb ? parseSlipDataUrl(row.image_data_url) : parsed;
    const thumbParsed = wantThumb
      ? parsed
      : row.thumbnail_data_url
      ? parseSlipDataUrl(row.thumbnail_data_url)
      : parsed;

    writeSlipDiskMirror(rawKey, fullParsed.mimeType, fullParsed.buffer, thumbParsed.buffer);

    res.setHeader('Content-Type', parsed.mimeType);
    if (wantDownload) {
      const safeName = String(row.file_name || `${rawKey}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    } else {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
    res.send(parsed.buffer);
  } catch (err: unknown) {
    res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to serve bank slip image',
    });
  }
}
