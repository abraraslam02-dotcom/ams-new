import Database from 'better-sqlite3';
import {
  ensureItemCodeSequenceTable,
  parseItemCodePattern,
} from './itemCodeGenerator.ts';

export interface ItemCodeRenameMapping {
  oldCode: string;
  newCode: string;
}

export interface ItemCodeRenameAppliedEntry {
  itemId: number;
  itemName: string;
  oldCode: string;
  newCode: string;
  updatedTableRows: Record<string, number>;
}

export interface ItemCodeRenameConflict {
  oldCode: string;
  newCode: string;
  reason: string;
  conflictingItemId?: number;
  conflictingItemName?: string;
}

export interface ItemCodeRenameResult {
  success: boolean;
  dryRun: boolean;
  applied: ItemCodeRenameAppliedEntry[];
  alreadyRenamed: Array<{ itemId: number; itemCode: string }>;
  missingSources: string[];
  conflicts: ItemCodeRenameConflict[];
  recalculatedSequence?: {
    prefix: string;
    lastNumber: number;
    padLength: number;
  } | null;
}

export const TARGET_RENUMBER_10001_TO_2493_MAPPINGS: ItemCodeRenameMapping[] = [
  { oldCode: 'med-10001', newCode: 'Med-2493' },
  { oldCode: 'med-10002', newCode: 'Med-2494' },
  { oldCode: 'med-10003', newCode: 'Med-2495' },
  { oldCode: 'med-10004', newCode: 'Med-2496' },
  { oldCode: 'med-10005', newCode: 'Med-2497' },
];

const SPECIAL_MULTI_CODE_TABLES: Record<
  string,
  Array<{ codeCol: string; idCol: string }>
> = {
  trade_offers: [
    { codeCol: 'item_code', idCol: 'item_id' },
    { codeCol: 'bonus_item_code', idCol: 'bonus_item_id' },
  ],
  gift_item_records: [
    { codeCol: 'main_item_code', idCol: 'main_item_id' },
    { codeCol: 'gift_item_code', idCol: 'gift_item_id' },
  ],
};

function recalculateDefaultItemCodeSequence(db: Database.Database): {
  prefix: string;
  lastNumber: number;
  padLength: number;
} {
  ensureItemCodeSequenceTable(db);

  const itemsRows = db
    .prepare('SELECT item_code FROM items ORDER BY id ASC')
    .all() as Array<{ item_code: string }>;

  let latestPrefix = '';
  let latestPadLength = 0;
  let hasItems = false;
  const maxByPrefix = new Map<string, number>();
  let globalMaxNumeric = 0;

  for (const row of itemsRows) {
    const parsed = parseItemCodePattern(String(row.item_code || '').trim());
    if (!parsed) continue;
    hasItems = true;
    latestPrefix = parsed.prefix;
    latestPadLength = parsed.padLength;
    const key = parsed.prefix.toUpperCase();
    maxByPrefix.set(key, Math.max(maxByPrefix.get(key) || 0, parsed.num));
    globalMaxNumeric = Math.max(globalMaxNumeric, parsed.num);
  }

  const historyRows = db
    .prepare('SELECT item_code, sequence_number FROM item_code_history')
    .all() as Array<{ item_code: string; sequence_number: number }>;

  for (const h of historyRows) {
    const parsed = parseItemCodePattern(String(h.item_code || '').trim());
    const num = Math.max(Number(h.sequence_number || 0), parsed ? parsed.num : 0);
    if (parsed) {
      const key = parsed.prefix.toUpperCase();
      maxByPrefix.set(key, Math.max(maxByPrefix.get(key) || 0, num));
    }
    globalMaxNumeric = Math.max(globalMaxNumeric, num);
  }

  const existingSeq = db
    .prepare("SELECT prefix, last_number, pad_length FROM item_code_sequences WHERE sequence_key = 'DEFAULT'")
    .get() as { prefix: string; last_number: number; pad_length: number } | undefined;

  const activePrefix = hasItems ? latestPrefix : existingSeq?.prefix ?? '';
  const activePadLength = hasItems ? latestPadLength : existingSeq?.pad_length ?? 0;
  const prefixMax = maxByPrefix.get(activePrefix.toUpperCase()) || 0;
  let highestNumber = activePrefix === '' ? globalMaxNumeric : prefixMax;
  if (highestNumber <= 0) {
    highestNumber = 10000;
  }

  db.prepare(`
    INSERT INTO item_code_sequences (sequence_key, prefix, last_number, pad_length, updated_at)
    VALUES ('DEFAULT', ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(sequence_key) DO UPDATE SET
      prefix = excluded.prefix,
      last_number = excluded.last_number,
      pad_length = excluded.pad_length,
      updated_at = CURRENT_TIMESTAMP
  `).run(activePrefix, highestNumber, activePadLength);

  return {
    prefix: activePrefix,
    lastNumber: highestNumber,
    padLength: activePadLength,
  };
}

/**
 * Safely and atomically renames one or more item codes across `items`, `item_code_history`,
 * and every transactional/stock/reference table storing `item_code`.
 *
 * Guarantees:
 * - Zero overwrites: aborts cleanly with detailed conflicts if any target code belongs to another item.
 * - Preserves `items.id`, `record_uuid`, stock batches, prices, and all financial/ledger calculations.
 * - Recalculates `item_code_sequences` so auto-numbering continues cleanly from the new codes.
 */
export function renameItemCodesSafely(
  db: Database.Database,
  mappings: ItemCodeRenameMapping[],
  options?: {
    dryRun?: boolean;
    recalculateSequence?: boolean;
  }
): ItemCodeRenameResult {
  const dryRun = Boolean(options?.dryRun);
  const recalculateSequence = options?.recalculateSequence !== false;

  const conflicts: ItemCodeRenameConflict[] = [];
  const missingSources: string[] = [];
  const alreadyRenamed: Array<{ itemId: number; itemCode: string }> = [];
  const applied: ItemCodeRenameAppliedEntry[] = [];

  const normalized = mappings
    .map((m) => ({
      oldCode: String(m.oldCode || '').trim(),
      newCode: String(m.newCode || '').trim(),
    }))
    .filter((m) => m.oldCode.length > 0 && m.newCode.length > 0);

  if (normalized.length === 0) {
    return {
      success: true,
      dryRun,
      applied,
      alreadyRenamed,
      missingSources,
      conflicts,
      recalculatedSequence: null,
    };
  }

  // Detect duplicate source or duplicate target codes within the same batch
  const seenOld = new Set<string>();
  const seenNew = new Set<string>();
  for (const m of normalized) {
    const oldLower = m.oldCode.toLowerCase();
    const newLower = m.newCode.toLowerCase();
    if (seenOld.has(oldLower)) {
      conflicts.push({
        oldCode: m.oldCode,
        newCode: m.newCode,
        reason: `Duplicate source item code "${m.oldCode}" in rename request.`,
      });
    }
    seenOld.add(oldLower);
    if (seenNew.has(newLower)) {
      conflicts.push({
        oldCode: m.oldCode,
        newCode: m.newCode,
        reason: `Duplicate target item code "${m.newCode}" in rename request.`,
      });
    }
    seenNew.add(newLower);
  }

  if (conflicts.length > 0) {
    return {
      success: false,
      dryRun,
      applied,
      alreadyRenamed,
      missingSources,
      conflicts,
      recalculatedSequence: null,
    };
  }

  const findItemStmt = db.prepare(
    'SELECT id, item_code, item_name FROM items WHERE LOWER(TRIM(item_code)) = LOWER(TRIM(?)) LIMIT 1'
  );

  interface PlannedRename {
    itemId: number;
    itemName: string;
    currentCode: string;
    oldLookupCode: string;
    newCode: string;
  }

  const planned: PlannedRename[] = [];
  const movingItemIds = new Set<number>();

  for (const m of normalized) {
    const srcRow = findItemStmt.get(m.oldCode) as
      | { id: number; item_code: string; item_name: string }
      | undefined;

    if (!srcRow) {
      // Check if already renamed cleanly to exact target
      const alreadyRow = findItemStmt.get(m.newCode) as
        | { id: number; item_code: string; item_name: string }
        | undefined;
      if (alreadyRow && alreadyRow.item_code === m.newCode) {
        alreadyRenamed.push({ itemId: alreadyRow.id, itemCode: alreadyRow.item_code });
      } else {
        missingSources.push(m.oldCode);
      }
      continue;
    }

    if (srcRow.item_code === m.newCode) {
      alreadyRenamed.push({ itemId: srcRow.id, itemCode: srcRow.item_code });
      continue;
    }

    movingItemIds.add(srcRow.id);
    planned.push({
      itemId: srcRow.id,
      itemName: srcRow.item_name,
      currentCode: srcRow.item_code,
      oldLookupCode: m.oldCode,
      newCode: m.newCode,
    });
  }

  // Verify no target code collides with any non-moving item in `items`
  for (const p of planned) {
    const existingTarget = findItemStmt.get(p.newCode) as
      | { id: number; item_code: string; item_name: string }
      | undefined;

    if (existingTarget && existingTarget.id !== p.itemId && !movingItemIds.has(existingTarget.id)) {
      conflicts.push({
        oldCode: p.currentCode,
        newCode: p.newCode,
        reason: `Target item code "${p.newCode}" is already assigned to existing item "${existingTarget.item_name}" (ID ${existingTarget.id}).`,
        conflictingItemId: existingTarget.id,
        conflictingItemName: existingTarget.item_name,
      });
    }
  }

  if (conflicts.length > 0 || planned.length === 0) {
    return {
      success: conflicts.length === 0,
      dryRun,
      applied,
      alreadyRenamed,
      missingSources,
      conflicts,
      recalculatedSequence: null,
    };
  }

  if (dryRun) {
    return {
      success: true,
      dryRun: true,
      applied: planned.map((p) => ({
        itemId: p.itemId,
        itemName: p.itemName,
        oldCode: p.currentCode,
        newCode: p.newCode,
        updatedTableRows: {},
      })),
      alreadyRenamed,
      missingSources,
      conflicts,
      recalculatedSequence: null,
    };
  }

  // Discover all existing tables carrying any item_code column
  const allTables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC")
    .all() as Array<{ name: string }>;

  const cascadeTargets: Array<{ table: string; codeCol: string; idCol: string | null }> = [];
  for (const t of allTables) {
    if (
      t.name === 'items' ||
      t.name === 'item_code_history' ||
      t.name === 'item_code_sequences'
    ) {
      continue;
    }
    const cols = db.prepare(`PRAGMA table_info("${t.name}")`).all() as Array<{ name: string }>;
    const colSet = new Set(cols.map((c) => c.name));
    const specialCols = SPECIAL_MULTI_CODE_TABLES[t.name];
    if (specialCols) {
      for (const spec of specialCols) {
        if (colSet.has(spec.codeCol)) {
          cascadeTargets.push({
            table: t.name,
            codeCol: spec.codeCol,
            idCol: colSet.has(spec.idCol) ? spec.idCol : null,
          });
        }
      }
      continue;
    }
    if (colSet.has('item_code')) {
      cascadeTargets.push({
        table: t.name,
        codeCol: 'item_code',
        idCol: colSet.has('item_id') ? 'item_id' : null,
      });
    }
  }

  const hasHistoryTable = allTables.some((t) => t.name === 'item_code_history');
  let seqSummary: { prefix: string; lastNumber: number; padLength: number } | null = null;

  const executeTx = db.transaction(() => {
    // Phase 1: Move items (and history rows) to collision-free temporary codes first
    // so swaps / shifts / case-only renames never trip UNIQUE constraints.
    const tmpSalt = Date.now();
    const updateItemCodeStmt = db.prepare(
      'UPDATE items SET item_code = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    );

    if (planned.length > 1) {
      for (const p of planned) {
        const tmpCode = `__TMP_CODE_${p.itemId}_${tmpSalt}__`;
        db.prepare('UPDATE items SET item_code = ? WHERE id = ?').run(tmpCode, p.itemId);
        if (hasHistoryTable) {
          db.prepare(
            'DELETE FROM item_code_history WHERE item_id = ? OR LOWER(TRIM(item_code)) = LOWER(TRIM(?))'
          ).run(p.itemId, p.currentCode);
        }
      }
    }

    for (const p of planned) {
      const updatedTableRows: Record<string, number> = {};

      // Phase 2: Set final item_code on items
      const itemRes = updateItemCodeStmt.run(p.newCode, p.itemId);
      updatedTableRows.items = itemRes.changes;

      // Update item_code_history cleanly without leaving obsolete 10001..10005 reservations behind
      if (hasHistoryTable) {
        const parsed = parseItemCodePattern(p.newCode);
        const seqNum = parsed ? parsed.num : 0;
        let histChanges = 0;

        // Remove any prior history entry for this item or stale unassigned reservation for newCode
        histChanges += db
          .prepare(
            `DELETE FROM item_code_history
             WHERE item_id = ?
                OR LOWER(TRIM(item_code)) = LOWER(TRIM(?))
                OR (LOWER(TRIM(item_code)) = LOWER(TRIM(?)) AND (item_id IS NULL OR item_id = ?))`
          )
          .run(p.itemId, p.currentCode, p.newCode, p.itemId).changes;

        histChanges += db
          .prepare(
            `INSERT INTO item_code_history (item_code, sequence_number, item_id, assigned_at)
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)`
          )
          .run(p.newCode, seqNum, p.itemId).changes;

        updatedTableRows.item_code_history = histChanges;
      }

      // Cascade across all child/transactional/reference tables
      for (const target of cascadeTargets) {
        let changes = 0;
        if (target.idCol) {
          changes = db
            .prepare(
              `UPDATE "${target.table}"
               SET "${target.codeCol}" = ?
               WHERE ("${target.idCol}" = ? OR LOWER(TRIM(COALESCE("${target.codeCol}", ''))) IN (LOWER(TRIM(?)), LOWER(TRIM(?))))
                 AND COALESCE("${target.codeCol}", '') != ?`
            )
            .run(p.newCode, p.itemId, p.currentCode, p.oldLookupCode, p.newCode).changes;
        } else {
          changes = db
            .prepare(
              `UPDATE "${target.table}"
               SET "${target.codeCol}" = ?
               WHERE LOWER(TRIM(COALESCE("${target.codeCol}", ''))) IN (LOWER(TRIM(?)), LOWER(TRIM(?)))
                 AND COALESCE("${target.codeCol}", '') != ?`
            )
            .run(p.newCode, p.currentCode, p.oldLookupCode, p.newCode).changes;
        }
        if (changes > 0) {
          const key = `${target.table}.${target.codeCol}`;
          updatedTableRows[key] = (updatedTableRows[key] || 0) + changes;
        }
      }

      applied.push({
        itemId: p.itemId,
        itemName: p.itemName,
        oldCode: p.currentCode,
        newCode: p.newCode,
        updatedTableRows,
      });
    }

    if (recalculateSequence) {
      seqSummary = recalculateDefaultItemCodeSequence(db);
    }
  });

  executeTx();

  return {
    success: true,
    dryRun: false,
    applied,
    alreadyRenamed,
    missingSources,
    conflicts,
    recalculatedSequence: seqSummary,
  };
}
