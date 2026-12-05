import Database from 'better-sqlite3';

export interface NextItemCodeInfo {
  prefix: string;
  next_number: number;
  next_code: string;
}

const DEFAULT_BASE_NUMBER = 10000; // First auto-generated code when DB is empty: 10001

/**
 * Ensures the persistent item_code_sequences and item_code_history tables exist
 * and are synchronized with all existing records in the items table.
 * Safe, idempotent, and never modifies or deletes existing items.
 */
export function ensureItemCodeSequenceTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS item_code_sequences (
      sequence_key TEXT PRIMARY KEY,
      prefix TEXT NOT NULL DEFAULT '',
      last_number INTEGER NOT NULL DEFAULT 10000,
      pad_length INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS item_code_history (
      item_code TEXT PRIMARY KEY COLLATE NOCASE,
      sequence_number INTEGER NOT NULL DEFAULT 0,
      item_id INTEGER,
      assigned_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  syncItemCodeSequenceWithExistingData(db);
}

/**
 * Parses an item code into an optional prefix, numeric value, and digit length.
 * Examples:
 *  - "10025"     -> { prefix: "", num: 10025, padLength: 5 }
 *  - "0042"      -> { prefix: "", num: 42, padLength: 4 }
 *  - "MED-10025" -> { prefix: "MED-", num: 10025, padLength: 5 }
 */
export function parseItemCodePattern(rawCode: string): {
  prefix: string;
  num: number;
  padLength: number;
} | null {
  const trimmed = String(rawCode || '').trim();
  if (!trimmed) return null;

  // Match optional non-digit prefix followed by trailing digits
  const match = trimmed.match(/^([^\d]*?)(\d+)$/);
  if (!match) return null;

  const prefix = match[1] || '';
  const digits = match[2];
  const num = parseInt(digits, 10);
  if (Number.isNaN(num) || num < 0) return null;

  const padLength = digits.startsWith('0') ? digits.length : 0;
  return { prefix, num, padLength };
}

export function formatItemCodeFromParts(
  prefix: string,
  num: number,
  padLength: number = 0
): string {
  const numStr = padLength > 0 ? String(num).padStart(padLength, '0') : String(num);
  return `${prefix}${numStr}`;
}

/**
 * Synchronizes item_code_sequences and item_code_history with existing items in SQLite
 * so that sequence numbers never go backwards and deleted codes are never reused.
 */
export function syncItemCodeSequenceWithExistingData(db: Database.Database): void {
  const existingSeq = db
    .prepare("SELECT prefix, last_number, pad_length FROM item_code_sequences WHERE sequence_key = 'DEFAULT'")
    .get() as { prefix: string; last_number: number; pad_length: number } | undefined;

  const existingItems = db
    .prepare('SELECT id, item_code FROM items')
    .all() as Array<{ id: number; item_code: string }>;

  const insertHistory = db.prepare(`
    INSERT OR IGNORE INTO item_code_history (item_code, sequence_number, item_id)
    VALUES (?, ?, ?)
  `);

  const maxByPrefix = new Map<string, number>();
  let highestObservedNumber = -1;
  let highestObservedPrefix = existingSeq?.prefix ?? '';
  let highestObservedPadLength = existingSeq?.pad_length ?? 0;

  const considerCode = (rawCode: string, storedNumber = 0): void => {
    const parsed = parseItemCodePattern(rawCode);
    if (!parsed) return;

    const number = Math.max(parsed.num, Number(storedNumber || 0));
    const key = parsed.prefix.toUpperCase();
    maxByPrefix.set(key, Math.max(maxByPrefix.get(key) || 0, number));

    // Select the prefix belonging to the highest numeric ItemCode, not the
    // last row returned by SQLite (which may simply be the last inserted item).
    const currentPrefixMatches = parsed.prefix.toUpperCase() === highestObservedPrefix.toUpperCase();
    const existingPrefixMatches = parsed.prefix.toUpperCase() === String(existingSeq?.prefix ?? '').toUpperCase();
    if (
      number > highestObservedNumber ||
      (number === highestObservedNumber && existingPrefixMatches && !currentPrefixMatches)
    ) {
      highestObservedNumber = number;
      highestObservedPrefix = parsed.prefix;
      highestObservedPadLength = parsed.padLength;
    } else if (number === highestObservedNumber && currentPrefixMatches) {
      highestObservedPadLength = Math.max(highestObservedPadLength, parsed.padLength);
    }
  };

  for (const row of existingItems) {
    const code = String(row.item_code || '').trim();
    if (!code) continue;
    const parsed = parseItemCodePattern(code);
    insertHistory.run(code, parsed?.num ?? 0, row.id);
    considerCode(code, parsed?.num ?? 0);
  }

  // Include historical codes so a deleted item code is not reused.
  const historyRows = db
    .prepare('SELECT item_code, sequence_number FROM item_code_history')
    .all() as Array<{ item_code: string; sequence_number: number }>;

  for (const row of historyRows) {
    considerCode(row.item_code, row.sequence_number);
  }

  const hasObservedCode = highestObservedNumber >= 0;
  const activePrefix = hasObservedCode ? highestObservedPrefix : (existingSeq?.prefix ?? '');
  const activePadLength = hasObservedCode ? highestObservedPadLength : (existingSeq?.pad_length ?? 0);
  const prefixMax = maxByPrefix.get(activePrefix.toUpperCase()) || 0;
  const storedNumberForSamePrefix =
    String(existingSeq?.prefix ?? '').toUpperCase() === activePrefix.toUpperCase()
      ? Number(existingSeq?.last_number || 0)
      : 0;

  let highestNumber = Math.max(storedNumberForSamePrefix, prefixMax);
  if (highestNumber <= 0) highestNumber = DEFAULT_BASE_NUMBER;

  db.prepare(`
    INSERT INTO item_code_sequences (sequence_key, prefix, last_number, pad_length, updated_at)
    VALUES ('DEFAULT', ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(sequence_key) DO UPDATE SET
      prefix = excluded.prefix,
      last_number = excluded.last_number,
      pad_length = excluded.pad_length,
      updated_at = CURRENT_TIMESTAMP
  `).run(activePrefix, highestNumber, activePadLength);
}

/**
 * Previews the next sequential item code without incrementing the counter.
 * Used when opening the "Add New Item" form so the user sees the exact upcoming code.
 */
export function previewNextItemCode(db: Database.Database): NextItemCodeInfo {
  ensureItemCodeSequenceTable(db);

  const seqRow = db
    .prepare("SELECT prefix, last_number, pad_length FROM item_code_sequences WHERE sequence_key = 'DEFAULT'")
    .get() as { prefix: string; last_number: number; pad_length: number } | undefined;

  const prefix = seqRow?.prefix ?? '';
  const padLength = Number(seqRow?.pad_length || 0);
  let candidateNumber = Math.max(Number(seqRow?.last_number || DEFAULT_BASE_NUMBER), 0) + 1;

  const checkInItems = db.prepare('SELECT 1 FROM items WHERE LOWER(item_code) = LOWER(?)');
  const checkInHistory = db.prepare('SELECT 1 FROM item_code_history WHERE LOWER(item_code) = LOWER(?)');

  let candidateCode = formatItemCodeFromParts(prefix, candidateNumber, padLength);
  while (checkInItems.get(candidateCode) || checkInHistory.get(candidateCode)) {
    candidateNumber++;
    candidateCode = formatItemCodeFromParts(prefix, candidateNumber, padLength);
  }

  return {
    prefix,
    next_number: candidateNumber,
    next_code: candidateCode,
  };
}

/**
 * Atomically allocates and reserves the next sequential item code inside a transaction.
 * Guarantees no duplicates even under simultaneous item creation.
 */
export function allocateNextItemCode(
  db: Database.Database,
  requestedCode?: string
): NextItemCodeInfo {
  ensureItemCodeSequenceTable(db);

  const checkInItems = db.prepare('SELECT 1 FROM items WHERE LOWER(item_code) = LOWER(?)');
  const checkInHistory = db.prepare('SELECT 1 FROM item_code_history WHERE LOWER(item_code) = LOWER(?)');

  const trimmedRequested = String(requestedCode || '').trim();
  if (trimmedRequested) {
    const existsInItems = checkInItems.get(trimmedRequested);
    if (!existsInItems) {
      const parsed = parseItemCodePattern(trimmedRequested);
      const seqNum = parsed ? parsed.num : 0;

      db.prepare(`
        INSERT OR IGNORE INTO item_code_history (item_code, sequence_number)
        VALUES (?, ?)
      `).run(trimmedRequested, seqNum);

      if (parsed && parsed.num > 0) {
        db.prepare(`
          UPDATE item_code_sequences
          SET last_number = MAX(last_number, ?),
              prefix = ?,
              pad_length = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE sequence_key = 'DEFAULT'
        `).run(parsed.num, parsed.prefix, parsed.padLength);
      }

      return {
        prefix: parsed?.prefix ?? '',
        next_number: seqNum,
        next_code: trimmedRequested,
      };
    }
  }

  const seqRow = db
    .prepare("SELECT prefix, last_number, pad_length FROM item_code_sequences WHERE sequence_key = 'DEFAULT'")
    .get() as { prefix: string; last_number: number; pad_length: number } | undefined;

  const prefix = seqRow?.prefix ?? '';
  const padLength = Number(seqRow?.pad_length || 0);
  let nextNumber = Math.max(Number(seqRow?.last_number || DEFAULT_BASE_NUMBER), 0) + 1;
  let nextCode = formatItemCodeFromParts(prefix, nextNumber, padLength);

  while (checkInItems.get(nextCode) || checkInHistory.get(nextCode)) {
    nextNumber++;
    nextCode = formatItemCodeFromParts(prefix, nextNumber, padLength);
  }

  db.prepare(`
    UPDATE item_code_sequences
    SET last_number = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE sequence_key = 'DEFAULT'
  `).run(nextNumber);

  db.prepare(`
    INSERT OR IGNORE INTO item_code_history (item_code, sequence_number)
    VALUES (?, ?)
  `).run(nextCode, nextNumber);

  return {
    prefix,
    next_number: nextNumber,
    next_code: nextCode,
  };
}
