import { Router } from 'express';
import type { Request, Response } from 'express';
import { getDatabase } from '../db/connection.ts';
import {
  PurchaseItemMatcher,
  checkDuplicateSupplierInvoice,
  normalizePharmaText,
  saveOrCheckItemAlias,
} from '../services/purchaseImportMatcherService.ts';
import {
  extractInvoiceWithGeminiAI,
  parseRawInvoiceTextToLines,
  type ExtractedInvoiceLine,
} from '../services/purchaseImportExtractionService.ts';

export const purchaseImportRouter = Router();

function getActorName(req: Request): string {
  return String((req as any).user?.username || (req as any).user?.full_name || 'Super Admin');
}

// 1. Capabilities & Summary Status (Offline-first compatible)
purchaseImportRouter.get('/capabilities', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const aliasCount = Number(
      (db.prepare('SELECT COUNT(*) as c FROM item_aliases WHERE active = 1').get() as { c: number })?.c || 0
    );
    const sessionCount = Number(
      (db.prepare('SELECT COUNT(*) as c FROM purchase_import_sessions').get() as { c: number })?.c || 0
    );
    return res.json({
      success: true,
      aiAvailable: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
      offlineOcrAvailable: true,
      aliasCount,
      sessionCount,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 2. Check Duplicate Supplier Invoice Live
purchaseImportRouter.post('/check-duplicate', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { supplierAccountId, supplierInvoiceNumber, billDate } = req.body || {};
    const warning = checkDuplicateSupplierInvoice(
      db,
      supplierAccountId ? Number(supplierAccountId) : null,
      supplierInvoiceNumber,
      billDate
    );
    return res.json({ success: true, duplicateWarning: warning });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 3. Extract & Match Purchase Lines (Supports Offline OCR text, PDF text, Pasted Text, & Optional Gemini AI)
purchaseImportRouter.post('/extract', async (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const actor = getActorName(req);
    const body = req.body || {};

    const supplierAccountId = body.supplierAccountId ? Number(body.supplierAccountId) : null;
    let supplierInvoiceNumber = body.supplierInvoiceNumber ? String(body.supplierInvoiceNumber).trim() : '';
    let supplierInvoiceDate = body.supplierInvoiceDate ? String(body.supplierInvoiceDate).trim() : '';
    const mode = String(body.mode || 'auto'); // 'auto' | 'offline_ocr' | 'ai_vision' | 'manual_text'
    const files = Array.isArray(body.files) ? body.files : [];
    const ocrPages = Array.isArray(body.ocrPages) ? body.ocrPages : [];
    const fileNames: string[] = Array.isArray(body.fileNames)
      ? body.fileNames.map(String)
      : files.map((f: any) => String(f.fileName || 'Document'));

    let extractedItems: ExtractedInvoiceLine[] = [];
    let engineUsed: 'gemini_ai' | 'offline_tesseract' | 'offline_pdf' | 'manual_text' =
      mode === 'manual_text' ? 'manual_text' : 'offline_tesseract';
    const warnings: string[] = [];
    let rawCombinedText = ocrPages
      .map((p: any) => `--- Page ${p.pageNumber || 1} ---\n${String(p.text || '')}`)
      .join('\n\n');

    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
    const shouldTryAI = (mode === 'ai_vision' || mode === 'auto') && files.length > 0 && hasGeminiKey;

    let aiSucceeded = false;
    if (shouldTryAI) {
      try {
        const aiOut = await extractInvoiceWithGeminiAI(files);
        extractedItems = aiOut.items;
        if (!supplierInvoiceNumber && aiOut.supplierInvoiceNumber) {
          supplierInvoiceNumber = aiOut.supplierInvoiceNumber;
        }
        if (!supplierInvoiceDate && aiOut.supplierInvoiceDate) {
          supplierInvoiceDate = aiOut.supplierInvoiceDate;
        }
        engineUsed = 'gemini_ai';
        aiSucceeded = true;
        if (!rawCombinedText) {
          rawCombinedText = extractedItems.map((i) => i.rawLineText).join('\n');
        }
      } catch (aiErr: any) {
        const msg = aiErr instanceof Error ? aiErr.message : String(aiErr);
        warnings.push(`AI extraction unavailable (${msg}); automatically switched to offline OCR parser.`);
      }
    }

    if (!aiSucceeded) {
      if (ocrPages.length > 0) {
        const parsed = parseRawInvoiceTextToLines(
          ocrPages.map((p: any, idx: number) => ({
            pageNumber: Number(p.pageNumber) || idx + 1,
            text: String(p.text || ''),
          }))
        );
        extractedItems = parsed.items;
        if (!supplierInvoiceNumber && parsed.supplierInvoiceNumber) {
          supplierInvoiceNumber = parsed.supplierInvoiceNumber;
        }
        if (!supplierInvoiceDate && parsed.supplierInvoiceDate) {
          supplierInvoiceDate = parsed.supplierInvoiceDate;
        }
        warnings.push(...parsed.warnings);
        engineUsed =
          mode === 'manual_text'
            ? 'manual_text'
            : String(body.sourceType || '').includes('pdf')
            ? 'offline_pdf'
            : 'offline_tesseract';
      } else if (files.length > 0 && !hasGeminiKey) {
        warnings.push(
          'Online AI key is not configured. Please use Offline Local OCR or paste invoice text.'
        );
      }
    }

    // Run 5-Tier Intelligent Matching Engine locally against existing Item Master & Aliases
    const matcher = new PurchaseItemMatcher(db, supplierAccountId);
    const seenNormalized = new Map<string, number>();

    const matchedRows = extractedItems.map((line, index) => {
      const m = matcher.match(line.supplierItemName);
      const normKey = normalizePharmaText(line.supplierItemName);

      // Detect duplicate rows within the same multi-page import session
      let isDuplicateRow = 0;
      let duplicateReason: string | null = null;
      const firstLineNo = seenNormalized.get(normKey);
      if (normKey && firstLineNo !== undefined) {
        isDuplicateRow = 1;
        duplicateReason = `Possible duplicate of Line #${firstLineNo} ("${line.supplierItemName}")`;
      } else if (normKey) {
        seenNormalized.set(normKey, index + 1);
      }

      // If extraction flagged uncertain, downgrade 'matched' to 'confirm' so user verifies it
      let reviewStatus = m.reviewStatus;
      if (line.uncertain && reviewStatus === 'matched') {
        reviewStatus = 'confirm';
      }

      return {
        lineNo: index + 1,
        pageNumber: line.pageNumber,
        supplierItemName: line.supplierItemName,
        normalizedSupplierName: normKey,
        rawLineText: line.rawLineText,
        qty: line.qty,
        bonus: line.bonus,
        discountValue: line.discountValue,
        discountType: line.discountType,
        rate: line.rate,
        uncertain: line.uncertain,
        matchedItemId: m.matchedItemId,
        matchedItemCode: m.matchedItemCode,
        matchedItemName: m.matchedItemName,
        matchedGenericName: m.matchedGenericName,
        matchedCompanyName: m.matchedCompanyName,
        matchedPacking: m.matchedPacking,
        matchedPurchasePrice: m.matchedPurchasePrice,
        confidence: m.confidence,
        matchTier: m.matchTier,
        matchReason: line.uncertain ? `${m.matchReason} (Qty/OCR uncertain — verify)` : m.matchReason,
        reviewStatus,
        isDuplicateRow,
        duplicateReason,
        saveAliasApproved: false,
        aliasScope: supplierAccountId ? ('supplier' as const) : ('global' as const),
        topAlternatives: m.topAlternatives,
      };
    });

    const duplicateWarning = checkDuplicateSupplierInvoice(
      db,
      supplierAccountId,
      supplierInvoiceNumber,
      supplierInvoiceDate
    );

    const matchedCount = matchedRows.filter((r) => r.reviewStatus === 'matched').length;
    const reviewCount = matchedRows.filter((r) => r.reviewStatus === 'confirm').length;
    const unmatchedCount = matchedRows.filter((r) => r.reviewStatus === 'review').length;

    const sessionUuid = `IMP-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const sourceType =
      files.length > 1
        ? 'multi_page'
        : String(body.sourceType || (mode === 'manual_text' ? 'text' : 'image'));

    const savedSession = db.transaction(() => {
      const sRes = db
        .prepare(
          `INSERT INTO purchase_import_sessions (
            session_uuid, supplier_account_id, supplier_invoice_number, supplier_invoice_date,
            source_type, extraction_engine, file_names_json, page_count, raw_ocr_text,
            duplicate_warning, matched_count, review_count, unmatched_count, status, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'extracted', ?)`
        )
        .run(
          sessionUuid,
          supplierAccountId,
          supplierInvoiceNumber || null,
          supplierInvoiceDate || null,
          sourceType,
          engineUsed,
          JSON.stringify(fileNames),
          Math.max(1, files.length || ocrPages.length || 1),
          rawCombinedText || null,
          duplicateWarning,
          matchedCount,
          reviewCount,
          unmatchedCount,
          actor
        );

      const sessionId = Number(sRes.lastInsertRowid);
      const insertRow = db.prepare(
        `INSERT INTO purchase_import_rows (
          session_id, line_no, page_number, supplier_item_name, normalized_supplier_name,
          raw_line_text, extracted_qty, extracted_bonus, extracted_discount_value,
          extracted_discount_type, extracted_rate, matched_item_id, matched_item_name,
          confidence, match_tier, match_reason, review_status, is_duplicate_row, duplicate_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const r of matchedRows) {
        insertRow.run(
          sessionId,
          r.lineNo,
          r.pageNumber,
          r.supplierItemName,
          r.normalizedSupplierName,
          r.rawLineText,
          r.qty,
          r.bonus,
          r.discountValue,
          r.discountType,
          r.rate,
          r.matchedItemId,
          r.matchedItemName,
          r.confidence,
          r.matchTier,
          r.matchReason,
          r.reviewStatus,
          r.isDuplicateRow,
          r.duplicateReason
        );
      }

      return sessionId;
    })();

    return res.json({
      success: true,
      sessionId: savedSession,
      sessionUuid,
      supplierInvoiceNumber,
      supplierInvoiceDate,
      engineUsed,
      duplicateWarning,
      warnings,
      rows: matchedRows,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Re-match Rows Offline (when supplier changes or user edits a supplier item name)
purchaseImportRouter.post('/rematch', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const { supplierAccountId, rows } = req.body || {};
    const matcher = new PurchaseItemMatcher(db, supplierAccountId ? Number(supplierAccountId) : null);

    const seen = new Map<string, number>();
    const updated = (Array.isArray(rows) ? rows : []).map((row: any, idx: number) => {
      const m = matcher.match(String(row.supplierItemName || ''));
      const normKey = normalizePharmaText(String(row.supplierItemName || ''));
      let isDuplicateRow = 0;
      let duplicateReason: string | null = null;
      const prevLine = seen.get(normKey);
      if (normKey && prevLine !== undefined) {
        isDuplicateRow = 1;
        duplicateReason = `Possible duplicate of Line #${prevLine}`;
      } else if (normKey) {
        seen.set(normKey, idx + 1);
      }

      return {
        ...row,
        normalizedSupplierName: normKey,
        matchedItemId: m.matchedItemId,
        matchedItemCode: m.matchedItemCode,
        matchedItemName: m.matchedItemName,
        matchedGenericName: m.matchedGenericName,
        matchedCompanyName: m.matchedCompanyName,
        matchedPacking: m.matchedPacking,
        matchedPurchasePrice: m.matchedPurchasePrice,
        confidence: m.confidence,
        matchTier: m.matchTier,
        matchReason: m.matchReason,
        reviewStatus: m.reviewStatus,
        isDuplicateRow,
        duplicateReason,
        topAlternatives: m.topAlternatives,
      };
    });

    return res.json({ success: true, rows: updated });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 5. Save or Check Item Alias (Supports Global & Supplier-Specific, Non-Overwrite Check)
purchaseImportRouter.post('/aliases/save', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const actor = getActorName(req);
    const { itemId, supplierId, supplierItemName, confirmOverwrite } = req.body || {};
    const result = saveOrCheckItemAlias(db, {
      itemId: Number(itemId),
      supplierId: supplierId ? Number(supplierId) : null,
      supplierItemName: String(supplierItemName || ''),
      createdBy: actor,
      confirmOverwrite: Boolean(confirmOverwrite),
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// 6. List Saved Aliases
purchaseImportRouter.get('/aliases', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const search = String(req.query.q || '').trim().toLowerCase();
    const supplierId = req.query.supplierId ? Number(req.query.supplierId) : null;

    let sql = `
      SELECT a.*, i.item_code, i.item_name, i.company_name, i.packing,
             acc.account_name as supplier_name
      FROM item_aliases a
      JOIN items i ON i.id = a.item_id
      LEFT JOIN accounts acc ON acc.id = a.supplier_id
      WHERE a.active = 1
    `;
    const params: any[] = [];
    if (supplierId) {
      sql += ` AND (a.supplier_id = ? OR a.supplier_id IS NULL)`;
      params.push(supplierId);
    }
    if (search) {
      sql += ` AND (LOWER(a.supplier_item_name) LIKE ? OR LOWER(i.item_name) LIKE ? OR LOWER(i.item_code) LIKE ?)`;
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    sql += ` ORDER BY a.usage_count DESC, a.id DESC LIMIT 500`;

    const aliases = db.prepare(sql).all(...params);
    return res.json({ success: true, aliases });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 7. Deactivate Alias
purchaseImportRouter.delete('/aliases/:id', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const id = Number(req.params.id);
    db.prepare(`UPDATE item_aliases SET active = 0, updated_at = datetime('now', 'localtime') WHERE id = ?`).run(
      id
    );
    return res.json({ success: true, message: 'Alias deactivated.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 8. Complete Import Session -> Save Approved Aliases & History (Never posts stock/accounts!)
purchaseImportRouter.post('/sessions/:id/complete', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const sessionId = Number(req.params.id);
    const actor = getActorName(req);
    const {
      supplierAccountId,
      supplierInvoiceNumber,
      supplierInvoiceDate,
      rows,
      confirmOverwriteAliases,
    } = req.body || {};

    const cleanRows = Array.isArray(rows) ? rows : [];
    const conflicts: Array<{
      lineNo: number;
      supplierItemName: string;
      existingItemName: string;
      requestedItemId: number;
    }> = [];

    // Pre-check alias conflicts unless confirmOverwriteAliases is true
    if (!confirmOverwriteAliases) {
      for (const r of cleanRows) {
        if (r.saveAliasApproved && r.matchedItemId && r.supplierItemName) {
          const scopeSupId = r.aliasScope === 'supplier' && supplierAccountId ? Number(supplierAccountId) : null;
          const norm = normalizePharmaText(r.supplierItemName);
          const existing = (
            scopeSupId
              ? db
                  .prepare(
                    `SELECT a.item_id, i.item_name FROM item_aliases a JOIN items i ON i.id = a.item_id WHERE a.normalized_item_name = ? AND a.supplier_id = ? AND a.active = 1 LIMIT 1`
                  )
                  .get(norm, scopeSupId)
              : db
                  .prepare(
                    `SELECT a.item_id, i.item_name FROM item_aliases a JOIN items i ON i.id = a.item_id WHERE a.normalized_item_name = ? AND a.supplier_id IS NULL AND a.active = 1 LIMIT 1`
                  )
                  .get(norm)
          ) as { item_id: number; item_name: string } | undefined;

          if (existing && Number(existing.item_id) !== Number(r.matchedItemId)) {
            conflicts.push({
              lineNo: Number(r.lineNo || 0),
              supplierItemName: String(r.supplierItemName),
              existingItemName: existing.item_name,
              requestedItemId: Number(r.matchedItemId),
            });
          }
        }
      }

      if (conflicts.length > 0) {
        return res.json({
          success: false,
          needsAliasOverwriteConfirmation: true,
          conflicts,
          message: 'One or more aliases already map to a different Item Master entry. Confirm to overwrite.',
        });
      }
    }

    let aliasesSavedCount = 0;

    db.transaction(() => {
      db.prepare(
        `UPDATE purchase_import_sessions
         SET supplier_account_id = ?, supplier_invoice_number = ?, supplier_invoice_date = ?,
             status = 'imported_to_entry', updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(
        supplierAccountId ? Number(supplierAccountId) : null,
        supplierInvoiceNumber ? String(supplierInvoiceNumber).trim() : null,
        supplierInvoiceDate ? String(supplierInvoiceDate).trim() : null,
        sessionId
      );

      const insHist = db.prepare(
        `INSERT INTO item_matching_history (
          session_id, supplier_id, supplier_item_name, normalized_name,
          suggested_item_id, chosen_item_id, confidence, match_tier, was_overridden, alias_saved, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const r of cleanRows) {
        const norm = normalizePharmaText(String(r.supplierItemName || ''));
        const chosenId = r.matchedItemId ? Number(r.matchedItemId) : null;
        const suggestedId = r.originalSuggestedItemId ? Number(r.originalSuggestedItemId) : chosenId;
        const wasOverridden = suggestedId && chosenId && suggestedId !== chosenId ? 1 : 0;
        let aliasSaved = 0;

        if (r.saveAliasApproved && chosenId && r.supplierItemName) {
          const scopeSupId = r.aliasScope === 'supplier' && supplierAccountId ? Number(supplierAccountId) : null;
          const resAlias = saveOrCheckItemAlias(db, {
            itemId: chosenId,
            supplierId: scopeSupId,
            supplierItemName: String(r.supplierItemName),
            createdBy: actor,
            confirmOverwrite: Boolean(confirmOverwriteAliases),
          });
          if (resAlias.action === 'created' || resAlias.action === 'overwritten' || resAlias.action === 'incremented') {
            aliasSaved = 1;
            aliasesSavedCount += 1;
          }
        }

        // Record supplier mapping for future convenience if supplier + matchedItemId exist
        if (supplierAccountId && chosenId && norm) {
          const existingMap = db
            .prepare(
              `SELECT id FROM supplier_item_mappings WHERE supplier_id = ? AND normalized_name = ? AND active = 1 LIMIT 1`
            )
            .get(Number(supplierAccountId), norm) as { id: number } | undefined;
          const discPct = r.discountType === 'percent' ? Number(r.discountValue || 0) : null;
          if (existingMap) {
            db.prepare(
              `UPDATE supplier_item_mappings
               SET item_id = ?, last_rate = COALESCE(?, last_rate), last_discount_percent = COALESCE(?, last_discount_percent),
                   last_used_at = datetime('now', 'localtime')
               WHERE id = ?`
            ).run(chosenId, r.rate || null, discPct, existingMap.id);
          } else if (aliasSaved || r.matchTier === 'exact' || r.matchTier === 'alias_supplier' || r.matchTier === 'alias_global') {
            db.prepare(
              `INSERT INTO supplier_item_mappings (
                supplier_id, item_id, supplier_item_name, normalized_name, last_rate, last_discount_percent
              ) VALUES (?, ?, ?, ?, ?, ?)`
            ).run(
              Number(supplierAccountId),
              chosenId,
              String(r.supplierItemName).trim(),
              norm,
              r.rate || null,
              discPct
            );
          }
        }

        insHist.run(
          sessionId,
          supplierAccountId ? Number(supplierAccountId) : null,
          String(r.supplierItemName || ''),
          norm,
          suggestedId,
          chosenId,
          Number(r.confidence || 0),
          String(r.matchTier || 'manual'),
          wasOverridden,
          aliasSaved,
          actor
        );
      }
    })();

    return res.json({
      success: true,
      aliasesSavedCount,
      message: `Prepared ${cleanRows.length} item(s) for Purchase Entry${
        aliasesSavedCount > 0 ? ` and saved ${aliasesSavedCount} alias mapping(s)` : ''
      }.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 9. List Recent Import Sessions
purchaseImportRouter.get('/sessions', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const sessions = db
      .prepare(
        `SELECT s.*, acc.account_name as supplier_name
         FROM purchase_import_sessions s
         LEFT JOIN accounts acc ON acc.id = s.supplier_account_id
         ORDER BY s.id DESC LIMIT 50`
      )
      .all();
    return res.json({ success: true, sessions });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});
