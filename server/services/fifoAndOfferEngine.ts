import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import { getDatabase } from '../db/connection.ts';

export function round2(val: unknown): number {
  const n = typeof val === 'number' ? val : parseFloat(String(val || 0));
  return isNaN(n) ? 0 : Math.round(n * 100) / 100;
}

export function parsePacking(packingStr: string): {
  stripsPerBox: number;
  unitsPerStrip: number;
  unitsPerPack: number;
  packing: string;
} {
  const clean = String(packingStr || '1x1').trim();
  const matrixMatch = clean.match(/^(\d+)\s*[xX*]\s*(\d+)/);
  if (matrixMatch) {
    const strips = Math.max(1, parseInt(matrixMatch[1], 10) || 1);
    const units = Math.max(1, parseInt(matrixMatch[2], 10) || 1);
    return {
      stripsPerBox: strips,
      unitsPerStrip: units,
      unitsPerPack: strips * units,
      packing: `${strips}x${units}`,
    };
  }
  const singleMatch = clean.match(/^(\d+)\s*(tab|cap|sachet|amp|vial|strip|pack|unit)s?$/i);
  if (singleMatch) {
    const units = Math.max(1, parseInt(singleMatch[1], 10) || 1);
    return {
      stripsPerBox: 1,
      unitsPerStrip: units,
      unitsPerPack: units,
      packing: `${units}`,
    };
  }
  return { stripsPerBox: 1, unitsPerStrip: 1, unitsPerPack: 1, packing: clean || '1x1' };
}

export interface ProtectedAuditParams {
  userId?: number | null;
  username?: string;
  userRole?: string;
  action: string;
  module: string;
  recordReference?: string;
  oldValue?: unknown;
  newValue?: unknown;
  result?: 'SUCCESS' | 'WARNING' | 'FAILED';
  ipAddress?: string;
  details?: string;
}

/**
 * Writes an immutable audit log entry into protected_audit_logs AND auth_audit_logs.
 * Master Reset never deletes protected_audit_logs.
 */
export function writeProtectedAuditLog(params: ProtectedAuditParams): void {
  try {
    const db = getDatabase();
    const oldJson =
      params.oldValue !== undefined && params.oldValue !== null
        ? typeof params.oldValue === 'string'
          ? params.oldValue
          : JSON.stringify(params.oldValue)
        : '';
    const newJson =
      params.newValue !== undefined && params.newValue !== null
        ? typeof params.newValue === 'string'
          ? params.newValue
          : JSON.stringify(params.newValue)
        : '';

    db.prepare(`
      INSERT INTO protected_audit_logs (
        user_id, username, user_role, action, module,
        record_reference, old_value_json, new_value_json,
        result, ip_address, details
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.userId ?? null,
      params.username || 'Super Admin',
      params.userRole || 'Super Admin',
      params.action,
      params.module,
      params.recordReference || '',
      oldJson,
      newJson,
      params.result || 'SUCCESS',
      params.ipAddress || '',
      params.details || ''
    );

    db.prepare(`
      INSERT INTO auth_audit_logs (user_id, username, action, status, ip_address, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      params.userId ?? null,
      params.username || 'Super Admin',
      params.action,
      params.result || 'SUCCESS',
      params.ipAddress || '',
      params.details || `${params.module}: ${params.recordReference || ''}`
    );
  } catch (err) {
    console.warn('[AMS Protected Audit] Failed to write audit log:', err);
  }
}

export interface FIFOBatchRecord {
  id: number;
  item_id: number;
  variant_id: number | null;
  variant_code: string;
  variant_name: string;
  item_code: string;
  item_name: string;
  company_name: string;
  packing: string;
  units_per_pack: number;
  batch_number: string;
  expiry_date: string;
  purchase_date: string;
  purchase_invoice_number: string;
  supplier_name: string;
  purchase_rate: number;
  trade_price: number;
  retail_price: number;
  current_pack_qty: number;
  reserved_pack_qty: number;
  dispatched_pack_qty: number;
  damaged_pack_qty: number;
  available_pack_qty: number;
  is_blocked: boolean;
  blocked_reason: string;
  is_expired: boolean;
  is_near_expiry: boolean;
  days_to_expiry: number;
  batch_status: 'Active' | 'Near Expiry' | 'Expired' | 'Blocked' | 'Out of Stock';
}

export interface FIFOAllocationSlice {
  inventory_id: number;
  batch_number: string;
  expiry_date: string;
  purchase_date: string;
  purchase_invoice_number: string;
  supplier_name: string;
  allocated_sale_qty: number;
  allocated_bonus_qty: number;
  allocated_total_qty: number;
  allocated_units: number;
  available_before: number;
  remaining_after: number;
  purchase_rate: number;
  trade_price: number;
}

export interface FIFOAllocationPreviewResult {
  item_id: number;
  item_code: string;
  item_name: string;
  company_name: string;
  packing: string;
  requested_sale_qty: number;
  requested_bonus_qty: number;
  requested_total_qty: number;
  total_eligible_available_qty: number;
  can_fulfill: boolean;
  shortfall_qty: number;
  primary_batch_number: string;
  primary_expiry_date: string;
  primary_inventory_id: number | null;
  allocations: FIFOAllocationSlice[];
  blocked_or_expired_batches_skipped: Array<{
    inventory_id: number;
    batch_number: string;
    expiry_date: string;
    reason: string;
    qty: number;
  }>;
  error?: string;
}

/**
 * Inspects all batches for an item (or item+variant) and computes their FIFO eligibility & status.
 */
export function getItemBatchesWithFIFOStatus(itemId?: number, variantId?: number | null): FIFOBatchRecord[] {
  const db = getDatabase();
  const settings = db
    .prepare('SELECT near_expiry_days FROM company_settings LIMIT 1')
    .get() as { near_expiry_days?: number } | undefined;
  const nearExpiryDays = Number(settings?.near_expiry_days || 90);
  const todayStr = getPakistanDateISO();
  const todayDate = new Date(`${todayStr}T00:00:00`);

  const conds: string[] = [];
  const params: Array<number> = [];
  if (itemId) {
    conds.push('inv.item_id = ?');
    params.push(itemId);
  }
  if (variantId !== undefined && variantId !== null && Number(variantId) > 0) {
    conds.push('inv.variant_id = ?');
    params.push(Number(variantId));
  } else if (variantId === 0) {
    conds.push('COALESCE(inv.variant_key, 0) = 0');
  }
  const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';

  const rows = db
    .prepare(`
      SELECT
        inv.*,
        i.item_code,
        i.item_name,
        i.company_name,
        i.packing as item_packing,
        i.purchase_price as item_purchase_price,
        i.trade_price as item_trade_price,
        i.wholesale_price as item_wholesale_price,
        i.retail_price as item_retail_price,
        iv.variant_code as v_code,
        iv.variant_name as v_name,
        p.bill_date as linked_bill_date,
        p.bill_number as linked_bill_number,
        a.account_name as linked_supplier_name
      FROM inventory inv
      INNER JOIN items i ON i.id = inv.item_id
      LEFT JOIN item_variants iv ON iv.id = inv.variant_id
      LEFT JOIN purchases p ON p.id = inv.last_purchase_id
      LEFT JOIN accounts a ON a.id = inv.last_supplier_id
      ${whereClause}
      ORDER BY
        COALESCE(NULLIF(inv.purchase_date, ''), p.bill_date, DATE(inv.created_at)) ASC,
        CASE WHEN inv.expiry_date IS NULL OR inv.expiry_date = '' THEN '9999-12-31' ELSE inv.expiry_date END ASC,
        inv.id ASC
    `)
    .all(...params) as Array<Record<string, any>>;

  return rows.map((r) => {
    const parsed = parsePacking(String(r.packing || r.item_packing || '1x1'));
    const currentPackQty = round2(
      Number(r.current_pack_qty || Number(r.total_stock_units || 0) / parsed.unitsPerPack)
    );
    const reservedPackQty = round2(Math.max(0, Number(r.reserved_pack_qty || 0)));
    const dispatchedPackQty = round2(Math.max(0, Number(r.dispatched_pack_qty || r.sold_qty || 0)));
    const damagedPackQty = round2(Math.max(0, Number(r.damaged_pack_qty || 0)));
    const availablePackQty = round2(Math.max(0, currentPackQty - reservedPackQty));

    const expiryDate = String(r.expiry_date || '').trim();
    let daysToExpiry = 9999;
    let isExpired = false;
    let isNearExpiry = false;

    if (expiryDate && /^\d{4}-\d{2}-\d{2}/.test(expiryDate)) {
      const expD = new Date(`${expiryDate.slice(0, 10)}T00:00:00`);
      daysToExpiry = Math.ceil((expD.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));
      if (daysToExpiry < 0) {
        isExpired = true;
      } else if (daysToExpiry <= nearExpiryDays) {
        isNearExpiry = true;
      }
    }

    const isBlocked = Number(r.is_blocked || 0) === 1;
    let batchStatus: FIFOBatchRecord['batch_status'] = 'Active';
    if (isBlocked) batchStatus = 'Blocked';
    else if (isExpired) batchStatus = 'Expired';
    else if (availablePackQty <= 0 && currentPackQty <= 0) batchStatus = 'Out of Stock';
    else if (isNearExpiry) batchStatus = 'Near Expiry';

    const purchaseDate = String(
      r.purchase_date || r.linked_bill_date || String(r.created_at || '').slice(0, 10) || todayStr
    );
    const purchaseInvoiceNumber = String(r.purchase_invoice_number || r.linked_bill_number || '');
    const supplierName = String(r.supplier_name || r.linked_supplier_name || '');
    const purchaseRate = round2(Number(r.pack_cost || r.cost_price || r.item_purchase_price || 0));
    const tradePrice = round2(
      Number(r.trade_price || r.wholesale_price || r.item_trade_price || r.item_wholesale_price || r.retail_price || r.item_retail_price || 0)
    );
    const retailPrice = round2(Number(r.pack_retail || r.retail_price || r.item_retail_price || tradePrice));

    return {
      id: Number(r.id),
      item_id: Number(r.item_id),
      variant_id: r.variant_id ? Number(r.variant_id) : null,
      variant_code: String(r.v_code || ''),
      variant_name: String(r.v_name || ''),
      item_code: String(r.item_code || ''),
      item_name: String(r.item_name || ''),
      company_name: String(r.company_name || ''),
      packing: parsed.packing,
      units_per_pack: parsed.unitsPerPack,
      batch_number: String(r.batch_number || 'DEFAULT'),
      expiry_date: expiryDate,
      purchase_date: purchaseDate,
      purchase_invoice_number: purchaseInvoiceNumber,
      supplier_name: supplierName,
      purchase_rate: purchaseRate,
      trade_price: tradePrice,
      retail_price: retailPrice,
      current_pack_qty: currentPackQty,
      reserved_pack_qty: reservedPackQty,
      dispatched_pack_qty: dispatchedPackQty,
      damaged_pack_qty: damagedPackQty,
      available_pack_qty: availablePackQty,
      is_blocked: isBlocked,
      blocked_reason: String(r.blocked_reason || ''),
      is_expired: isExpired,
      is_near_expiry: isNearExpiry,
      days_to_expiry: daysToExpiry,
      batch_status: batchStatus,
    };
  });
}

/**
 * Computes strict FIFO batch allocation for an item across oldest eligible batches.
 * - Never allocates from expired, blocked, or 0-available batches.
 * - Splits saleQty + bonusQty across multiple batches in FIFO order when required.
 * - If preferredInventoryId is supplied (authorized batch override), allocates from that batch first (if eligible) before falling back to FIFO.
 */
export function previewFIFOAllocation(params: {
  itemId: number;
  variantId?: number | null;
  saleQtyPacks: number;
  bonusQtyPacks?: number;
  preferredInventoryId?: number | null;
  preferredBatchNumber?: string | null;
  ignoreReservedForSelfPackQty?: number;
}): FIFOAllocationPreviewResult {
  const db = getDatabase();
  const itemRow = db
    .prepare('SELECT id, item_code, item_name, company_name, packing FROM items WHERE id = ?')
    .get(params.itemId) as Record<string, any> | undefined;

  if (!itemRow) {
    throw new Error(`Item #${params.itemId} not found.`);
  }

  const parsed = parsePacking(String(itemRow.packing || '1x1'));
  const reqSale = round2(Math.max(0, Number(params.saleQtyPacks || 0)));
  const reqBonus = round2(Math.max(0, Number(params.bonusQtyPacks || 0)));
  const reqTotal = round2(reqSale + reqBonus);

  const allBatches = getItemBatchesWithFIFOStatus(params.itemId, params.variantId);
  const skipped: FIFOAllocationPreviewResult['blocked_or_expired_batches_skipped'] = [];
  const eligible: FIFOBatchRecord[] = [];

  for (const b of allBatches) {
    if (b.is_blocked) {
      if (b.current_pack_qty > 0) {
        skipped.push({
          inventory_id: b.id,
          batch_number: b.batch_number,
          expiry_date: b.expiry_date,
          reason: `Blocked (${b.blocked_reason || 'Authorized Hold'})`,
          qty: b.current_pack_qty,
        });
      }
      continue;
    }
    if (b.is_expired) {
      if (b.current_pack_qty > 0) {
        skipped.push({
          inventory_id: b.id,
          batch_number: b.batch_number,
          expiry_date: b.expiry_date,
          reason: 'Expired Batch (Issuance Blocked)',
          qty: b.current_pack_qty,
        });
      }
      continue;
    }

    // If we are dispatching a supply that already reserved stock on this batch, include its reserved qty
    const effectiveAvail = round2(
      b.available_pack_qty +
        (params.ignoreReservedForSelfPackQty ? Math.min(b.reserved_pack_qty, params.ignoreReservedForSelfPackQty) : 0)
    );
    if (effectiveAvail > 0) {
      eligible.push({ ...b, available_pack_qty: effectiveAvail });
    }
  }

  // If an authorized user selected a specific preferred batch, place it first ONLY if it is eligible (not expired/blocked)
  if (params.preferredInventoryId || params.preferredBatchNumber) {
    eligible.sort((a, b) => {
      const aMatch =
        (params.preferredInventoryId && a.id === Number(params.preferredInventoryId)) ||
        (params.preferredBatchNumber &&
          a.batch_number.toLowerCase() === String(params.preferredBatchNumber).trim().toLowerCase());
      const bMatch =
        (params.preferredInventoryId && b.id === Number(params.preferredInventoryId)) ||
        (params.preferredBatchNumber &&
          b.batch_number.toLowerCase() === String(params.preferredBatchNumber).trim().toLowerCase());
      if (aMatch && !bMatch) return -1;
      if (!aMatch && bMatch) return 1;
      return 0;
    });
  }

  const totalEligibleAvailable = round2(eligible.reduce((s, b) => s + b.available_pack_qty, 0));

  let remSale = reqSale;
  let remBonus = reqBonus;
  const allocations: FIFOAllocationSlice[] = [];

  for (const b of eligible) {
    if (remSale <= 0 && remBonus <= 0) break;
    let availInBatch = b.available_pack_qty;
    if (availInBatch <= 0) continue;

    const allocSale = round2(Math.min(remSale, availInBatch));
    remSale = round2(remSale - allocSale);
    availInBatch = round2(availInBatch - allocSale);

    const allocBonus = round2(Math.min(remBonus, availInBatch));
    remBonus = round2(remBonus - allocBonus);
    availInBatch = round2(availInBatch - allocBonus);

    const allocTotal = round2(allocSale + allocBonus);
    if (allocTotal > 0) {
      allocations.push({
        inventory_id: b.id,
        batch_number: b.batch_number,
        expiry_date: b.expiry_date,
        purchase_date: b.purchase_date,
        purchase_invoice_number: b.purchase_invoice_number,
        supplier_name: b.supplier_name,
        allocated_sale_qty: allocSale,
        allocated_bonus_qty: allocBonus,
        allocated_total_qty: allocTotal,
        allocated_units: round2(allocTotal * parsed.unitsPerPack),
        available_before: b.available_pack_qty,
        remaining_after: availInBatch,
        purchase_rate: b.purchase_rate,
        trade_price: b.trade_price,
      });
    }
  }

  const shortfall = round2(remSale + remBonus);
  const canFulfill = shortfall <= 0.0001;
  const primary = allocations[0] || eligible[0] || null;

  return {
    item_id: Number(itemRow.id),
    item_code: String(itemRow.item_code || ''),
    item_name: String(itemRow.item_name || ''),
    company_name: String(itemRow.company_name || ''),
    packing: parsed.packing,
    requested_sale_qty: reqSale,
    requested_bonus_qty: reqBonus,
    requested_total_qty: reqTotal,
    total_eligible_available_qty: totalEligibleAvailable,
    can_fulfill: canFulfill,
    shortfall_qty: shortfall,
    primary_batch_number: primary ? primary.batch_number : '',
    primary_expiry_date: primary ? primary.expiry_date : '',
    primary_inventory_id: primary ? Number((primary as Record<string, any>).inventory_id || (primary as Record<string, any>).id || 0) || null : null,
    allocations,
    blocked_or_expired_batches_skipped: skipped,
    error: canFulfill
      ? undefined
      : `Insufficient eligible FIFO stock for "${String(itemRow.item_name)}". Requested: ${reqTotal} Packs (Sale: ${reqSale}, Bonus: ${reqBonus}), Available Eligible Stock: ${totalEligibleAvailable} Packs.`,
  };
}

/**
 * Records a batch stock movement row in batch_stock_movements.
 * Supports both camelCase and snake_case parameter keys.
 */
export function recordBatchStockMovement(params: {
  movementDate?: string;
  movement_date?: string;
  itemId?: number;
  item_id?: number;
  variantId?: number | null;
  variant_id?: number | null;
  variantCode?: string | null;
  variant_code?: string | null;
  variantName?: string | null;
  variant_name?: string | null;
  itemCode?: string;
  item_code?: string;
  itemName?: string;
  item_name?: string;
  companyName?: string;
  company_name?: string;
  inventoryId?: number;
  inventory_id?: number;
  batchNumber?: string;
  batch_number?: string;
  expiryDate?: string;
  expiry_date?: string;
  purchaseDate?: string;
  purchase_date?: string;
  movementType?:
    | 'PURCHASE_IN'
    | 'RESERVE_PACKING'
    | 'UNRESERVE_PACKING'
    | 'DISPATCH_OUT'
    | 'COUNTER_SALE_OUT'
    | 'BONUS_OUT'
    | 'RETURN_IN_SALEABLE'
    | 'RETURN_DAMAGED'
    | 'BATCH_ADJUSTMENT'
    | 'BATCH_BLOCK'
    | 'BATCH_UNBLOCK';
  movement_type?:
    | 'PURCHASE_IN'
    | 'RESERVE_PACKING'
    | 'UNRESERVE_PACKING'
    | 'DISPATCH_OUT'
    | 'COUNTER_SALE_OUT'
    | 'BONUS_OUT'
    | 'RETURN_IN_SALEABLE'
    | 'RETURN_DAMAGED'
    | 'BATCH_ADJUSTMENT'
    | 'BATCH_BLOCK'
    | 'BATCH_UNBLOCK';
  referenceType?: string;
  reference_type?: string;
  referenceId?: number | null;
  reference_id?: number | null;
  referenceNumber?: string;
  reference_number?: string;
  partyAccountId?: number | null;
  party_account_id?: number | null;
  partyName?: string;
  party_name?: string;
  salesmanId?: number | null;
  salesman_id?: number | null;
  salesmanName?: string;
  salesman_name?: string;
  townName?: string;
  town_name?: string;
  quantityPacks?: number;
  quantity_packs?: number;
  bonusPacks?: number;
  bonus_packs?: number;
  totalUnits?: number;
  total_units?: number;
  purchaseRate?: number;
  purchase_rate?: number;
  tradePrice?: number;
  trade_price?: number;
  balanceAfterPacks?: number;
  balance_after_packs?: number;
  remarks?: string;
  performedBy?: string;
  performed_by?: string;
}): void {
  const db = getDatabase();
  const qtyPacks = Number(params.quantityPacks ?? params.quantity_packs ?? 0);
  const resolvedVariantId = params.variantId ?? params.variant_id ?? null;
  const resolvedVariantCode = resolvedVariantId ? (String(params.variantCode || params.variant_code || '').trim() || null) : null;
  const resolvedVariantName = resolvedVariantId ? (String(params.variantName || params.variant_name || '').trim() || null) : null;
  db.prepare(`
    INSERT INTO batch_stock_movements (
      movement_date, item_id, variant_id, variant_code, variant_name, item_code, item_name, company_name,
      inventory_id, batch_number, expiry_date, purchase_date,
      movement_type, reference_type, reference_id, reference_number,
      party_account_id, party_name, salesman_id, salesman_name, town_name,
      quantity_packs, bonus_packs, total_units, purchase_rate, trade_price,
      balance_after_packs, remarks, performed_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.movementDate || params.movement_date || getPakistanDateISO(),
    Number(params.itemId ?? params.item_id ?? 0),
    resolvedVariantId,
    resolvedVariantCode,
    resolvedVariantName,
    params.itemCode || params.item_code || '',
    params.itemName || params.item_name || '',
    params.companyName || params.company_name || '',
    Number(params.inventoryId ?? params.inventory_id ?? 0),
    params.batchNumber || params.batch_number || '',
    params.expiryDate || params.expiry_date || '',
    params.purchaseDate || params.purchase_date || '',
    params.movementType || params.movement_type || 'BATCH_ADJUSTMENT',
    params.referenceType || params.reference_type || '',
    params.referenceId ?? params.reference_id ?? null,
    params.referenceNumber || params.reference_number || '',
    params.partyAccountId ?? params.party_account_id ?? null,
    params.partyName || params.party_name || '',
    params.salesmanId ?? params.salesman_id ?? null,
    params.salesmanName || params.salesman_name || '',
    params.townName || params.town_name || '',
    round2(qtyPacks),
    round2(Number(params.bonusPacks ?? params.bonus_packs ?? 0)),
    round2(Number(params.totalUnits ?? params.total_units ?? qtyPacks)),
    round2(Number(params.purchaseRate ?? params.purchase_rate ?? 0)),
    round2(Number(params.tradePrice ?? params.trade_price ?? 0)),
    round2(Number(params.balanceAfterPacks ?? params.balance_after_packs ?? 0)),
    params.remarks || '',
    params.performedBy || params.performed_by || 'Super Admin'
  );
}

// ============================================================================
// PART 4, 5, 6: TRADE DEALS, PARTY DISCOUNTS & OFFER CALCULATION ENGINE
// ============================================================================

export interface OfferSlab {
  min_qty: number;
  max_qty?: number | null;
  discount_percent?: number;
  fixed_discount_amount?: number;
  fixed_discount?: number;
  fixed_discount_mode?: 'per_transaction' | 'per_item';
  bonus_quantity?: number;
  bonus_qty?: number;
  bonus_item_id?: number | null;
  bonus_item_code?: string;
  bonus_item_name?: string;
}

export function normalizeOfferSlabs(rawSlabs: unknown): OfferSlab[] {
  let list: Array<Record<string, unknown>> = [];
  if (Array.isArray(rawSlabs)) {
    list = rawSlabs as Array<Record<string, unknown>>;
  } else if (typeof rawSlabs === 'string' && rawSlabs.trim()) {
    try {
      const parsed = JSON.parse(rawSlabs);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const normalized: OfferSlab[] = [];
  for (const s of list) {
    const minQ = round2(Number(s.min_qty ?? s.min_quantity ?? 0));
    if (!Number.isFinite(minQ) || minQ <= 0) continue;
    const rawMax = s.max_qty ?? s.max_quantity;
    const maxQNum = rawMax !== undefined && rawMax !== null && rawMax !== '' ? round2(Number(rawMax)) : null;
    const maxQ = maxQNum !== null && maxQNum > 0 ? maxQNum : null;
    const discPct = round2(Math.max(0, Math.min(100, Number(s.discount_percent ?? 0))));
    const fixedAmt = round2(Math.max(0, Number(s.fixed_discount_amount ?? s.fixed_discount ?? 0)));
    const fixedMode = String(s.fixed_discount_mode || 'per_transaction') === 'per_item' ? 'per_item' : 'per_transaction';
    const bonusQ = round2(Math.max(0, Number(s.bonus_quantity ?? s.bonus_qty ?? 0)));
    const bonusItemId = s.bonus_item_id ? Number(s.bonus_item_id) : null;
    normalized.push({
      min_qty: minQ,
      max_qty: maxQ,
      discount_percent: discPct,
      fixed_discount_amount: fixedAmt,
      fixed_discount_mode: fixedMode,
      bonus_quantity: bonusQ,
      bonus_item_id: bonusItemId,
      bonus_item_code: String(s.bonus_item_code || '').trim(),
      bonus_item_name: String(s.bonus_item_name || '').trim(),
    });
  }
  return normalized.sort((a, b) => a.min_qty - b.min_qty);
}

export function validateOfferSlabs(slabs: OfferSlab[]): string | null {
  if (slabs.length === 0) {
    return 'At least one valid slab with Min Qty > 0 is required for Multi-Slab offers.';
  }
  const sorted = [...slabs].sort((a, b) => a.min_qty - b.min_qty);
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur.min_qty <= 0) {
      return `Slab #${i + 1}: Minimum Quantity must be greater than 0.`;
    }
    if (cur.max_qty !== null && cur.max_qty !== undefined && cur.max_qty < cur.min_qty) {
      return `Slab #${i + 1}: Maximum Quantity (${cur.max_qty}) cannot be less than Minimum Quantity (${cur.min_qty}).`;
    }
    const curHasReward =
      Number(cur.discount_percent || 0) > 0 ||
      Number(cur.fixed_discount_amount || 0) > 0 ||
      Number(cur.bonus_quantity || 0) > 0;
    if (!curHasReward) {
      return `Slab #${i + 1} (Qty ${cur.min_qty}${cur.max_qty ? `–${cur.max_qty}` : '+'}): Please enter at least one reward (Bonus Qty, Discount %, or Fixed Discount).`;
    }
    if (i < sorted.length - 1) {
      const next = sorted[i + 1];
      const curEnd = cur.max_qty !== null && cur.max_qty !== undefined ? cur.max_qty : Infinity;
      if (next.min_qty <= curEnd) {
        return `Conflicting slabs: Slab ${cur.min_qty}–${cur.max_qty ?? '∞'} overlaps with Slab ${next.min_qty}–${next.max_qty ?? '∞'}.`;
      }
    }
  }
  return null;
}

export interface LineOfferEvaluationInput {
  itemId: number;
  variantId?: number | null;
  variantCode?: string;
  variantName?: string;
  itemCode?: string;
  itemName?: string;
  companyName?: string;
  categoryName?: string;
  quantity: number;
  tradePrice: number;
  partyAccountId?: number | null;
  townId?: number | null;
  townName?: string;
  salesmanId?: number | null;
  invoiceDate?: string;
  offerRemoved?: boolean;
  manualDiscountPercent?: number | null;
  manualBonusQuantity?: number | null;
  manualOverrideReason?: string;
  preferredInventoryId?: number | null;
}

export interface LineOfferEvaluationResult {
  item_id: number;
  item_code: string;
  item_name: string;
  company_name: string;
  category_name: string;
  sale_quantity: number;
  trade_price: number;
  gross_amount: number;
  // Trade Offer evaluation
  offer_id: number | null;
  offer_code: string;
  offer_name: string;
  offer_type: string;
  applied_slab_label: string;
  offer_discount_percent: number;
  offer_fixed_discount: number;
  offer_fixed_discount_mode: string;
  offer_discount_amount: number;
  bonus_quantity: number;
  bonus_item_id: number | null;
  bonus_item_code: string;
  bonus_item_name: string;
  is_free_other_item: boolean;
  // Party Discount evaluation
  party_discount_id: number | null;
  party_discount_code: string;
  party_discount_percent: number;
  party_fixed_discount: number;
  party_discount_amount: number;
  // Stacking & Final Applied Discount
  stacking_rule_applied: string;
  applied_discount_source: 'NONE' | 'TRADE_OFFER' | 'PARTY_DISCOUNT' | 'COMBINED' | 'MANUAL_OVERRIDE';
  effective_discount_percent: number;
  total_discount_amount: number;
  net_amount: number;
  // FIFO Batch Preview
  fifo_allocation: FIFOAllocationPreviewResult;
  bonus_item_fifo_allocation?: FIFOAllocationPreviewResult | null;
}

/**
 * Evaluates applicable Trade Offers, Party-Wise Special Discounts, and FIFO Batch Allocation
 * for a single line item entry across Counter Sales, Sales Invoices, Supply Management, Final Billing, and Salesman Booking.
 */
export function evaluateLineOfferAndPartyDiscount(
  input: LineOfferEvaluationInput
): LineOfferEvaluationResult {
  const db = getDatabase();
  const itemRow = db
    .prepare(
      'SELECT id, item_code, item_name, company_name, category, packing, trade_price, wholesale_price, retail_price FROM items WHERE id = ?'
    )
    .get(input.itemId) as Record<string, any> | undefined;

  const itemId = Number(input.itemId);
  const itemCode = String(input.itemCode || itemRow?.item_code || '');
  const itemName = String(input.itemName || itemRow?.item_name || '');
  const companyName = String(input.companyName || itemRow?.company_name || '');
  const categoryName = String(input.categoryName || itemRow?.category || '');
  const saleQty = round2(Math.max(0, Number(input.quantity || 0)));
  const tradePrice = round2(
    Math.max(
      0,
      Number(
        input.tradePrice ??
          itemRow?.trade_price ??
          itemRow?.wholesale_price ??
          itemRow?.retail_price ??
          0
      )
    )
  );
  const grossAmount = round2(saleQty * tradePrice);
  const invoiceDate = String(input.invoiceDate || getPakistanDateISO()).slice(0, 10);

  let resolvedTownId = input.townId ? Number(input.townId) : null;
  let resolvedTownName = String(input.townName || '').trim();
  if (input.partyAccountId && (!resolvedTownId || !resolvedTownName)) {
    const partyLoc = db
      .prepare('SELECT town_id, town_name, city FROM accounts WHERE id = ?')
      .get(Number(input.partyAccountId)) as
      | { town_id?: number | null; town_name?: string; city?: string }
      | undefined;
    if (partyLoc) {
      if (!resolvedTownId && partyLoc.town_id) resolvedTownId = Number(partyLoc.town_id);
      if (!resolvedTownName) resolvedTownName = String(partyLoc.town_name || partyLoc.city || '').trim();
    }
  }

  const settings = db
    .prepare('SELECT discount_stacking_rule FROM company_settings LIMIT 1')
    .get() as { discount_stacking_rule?: string } | undefined;
  const stackingRule = String(settings?.discount_stacking_rule || 'higher_only');

  // 1. Evaluate Active Trade Offers matching Date, Variant/Item/Category/Company/All, Town, Party, Salesman, and Quantity
  const variantId = input.variantId ? Number(input.variantId) : 0;
  const activeOffers = db
    .prepare(`
      SELECT *
      FROM trade_offers
      WHERE LOWER(COALESCE(status, '')) = 'active'
        AND date(start_date) <= date(?)
        AND date(end_date) >= date(?)
      ORDER BY
        CASE
          WHEN scope_type = 'item' AND item_id = ? AND variant_id IS NOT NULL AND variant_id = ? THEN 0
          WHEN scope_type = 'item' AND item_id = ? AND (variant_id IS NULL OR variant_id = 0) THEN 1
          WHEN scope_type = 'category' AND LOWER(TRIM(COALESCE(category_name, ''))) = LOWER(TRIM(?)) AND TRIM(?) != '' THEN 2
          WHEN scope_type = 'company' AND LOWER(TRIM(COALESCE(company_name, ''))) = LOWER(TRIM(?)) AND TRIM(?) != '' THEN 3
          WHEN scope_type = 'all_items' THEN 4
          ELSE 5
        END ASC,
        min_quantity DESC,
        id DESC
    `)
    .all(
      invoiceDate,
      invoiceDate,
      itemId,
      variantId,
      itemId,
      categoryName,
      categoryName,
      companyName,
      companyName
    ) as Array<Record<string, any>>;

  let matchedOffer: Record<string, any> | null = null;
  let appliedSlabLabel = '';
  let offerDiscPct = 0;
  let offerFixedDisc = 0;
  let offerFixedMode: 'per_transaction' | 'per_item' = 'per_transaction';
  let offerDiscAmt = 0;
  let bonusQty = 0;
  let bonusItemId: number | null = null;
  let bonusItemCode = '';
  let bonusItemName = '';

  if (saleQty > 0 && !input.offerRemoved) {
    for (const offer of activeOffers) {
      // Skip purchase-only supplier schemes during Sales evaluation
      const schemeScope = String(offer.scheme_scope || '').trim().toLowerCase();
      if (schemeScope === 'purchase') {
        continue;
      }

      // Scope check
      const scope = String(offer.scope_type || 'item').toLowerCase();
      if (
        scope === 'item' &&
        Number(offer.item_id) !== itemId &&
        String(offer.item_code || '').toLowerCase() !== itemCode.toLowerCase()
      ) {
        continue;
      }
      if (scope === 'item' && offer.variant_id && Number(offer.variant_id) > 0 && Number(offer.variant_id) !== variantId) {
        continue;
      }
      if (
        scope === 'category' &&
        (!categoryName ||
          String(offer.category_name || '').trim().toLowerCase() !== categoryName.trim().toLowerCase())
      ) {
        continue;
      }
      if (
        scope === 'company' &&
        (!companyName ||
          String(offer.company_name || '').trim().toLowerCase() !== companyName.trim().toLowerCase())
      ) {
        continue;
      }

      // Optional Territory / Party / Salesman filters (strict: if offer specifies restriction, customer must match)
      if (offer.town_id && Number(offer.town_id) > 0) {
        if (!resolvedTownId || Number(offer.town_id) !== Number(resolvedTownId)) continue;
      }
      if (offer.town_name && String(offer.town_name).trim() !== '') {
        if (
          !resolvedTownName ||
          String(offer.town_name).trim().toLowerCase() !== resolvedTownName.toLowerCase()
        ) {
          continue;
        }
      }
      if (offer.party_account_id && Number(offer.party_account_id) > 0) {
        if (Number(offer.party_account_id) !== Number(input.partyAccountId || 0)) continue;
      }
      if (offer.salesman_id && Number(offer.salesman_id) > 0) {
        if (Number(offer.salesman_id) !== Number(input.salesmanId || 0)) continue;
      }

      const offerType = String(offer.offer_type || 'percentage_discount').toLowerCase();
      const allowCombined = Number(offer.allow_combined_rewards || 0) === 1 || offerType === 'combined';

      if (offerType === 'slab_based' || offerType === 'slab_offer') {
        const slabs = normalizeOfferSlabs(offer.slabs_json);
        // Sort slabs by min_qty descending so highest qualifying slab matches cleanly
        const sortedSlabs = [...slabs].sort((a, b) => Number(b.min_qty || 0) - Number(a.min_qty || 0));
        const matchingSlab = sortedSlabs.find((sl) => {
          const minQ = Number(sl.min_qty || 0);
          const maxQ =
            sl.max_qty !== undefined && sl.max_qty !== null && Number(sl.max_qty) > 0
              ? Number(sl.max_qty)
              : null;
          return saleQty >= minQ && (maxQ === null || saleQty <= maxQ);
        });

        if (matchingSlab) {
          matchedOffer = offer;
          offerDiscPct = round2(Number(matchingSlab.discount_percent || 0));
          const rawSlabFixed = round2(Number(matchingSlab.fixed_discount_amount || 0));
          offerFixedMode =
            matchingSlab.fixed_discount_mode === 'per_item' ||
            String(offer.fixed_discount_mode || '') === 'per_item'
              ? 'per_item'
              : 'per_transaction';
          offerFixedDisc =
            offerFixedMode === 'per_item' ? round2(rawSlabFixed * saleQty) : rawSlabFixed;
          offerDiscAmt = round2(
            Math.min(grossAmount, (grossAmount * offerDiscPct) / 100 + offerFixedDisc)
          );
          bonusQty = round2(Number(matchingSlab.bonus_quantity || 0));
          bonusItemId = matchingSlab.bonus_item_id
            ? Number(matchingSlab.bonus_item_id)
            : offer.bonus_item_id
            ? Number(offer.bonus_item_id)
            : itemId;
          bonusItemCode = String(matchingSlab.bonus_item_code || '');
          bonusItemName = String(matchingSlab.bonus_item_name || '');

          const parts: string[] = [];
          if (bonusQty > 0) parts.push(`+${bonusQty} Bonus`);
          if (offerDiscPct > 0) parts.push(`${offerDiscPct}% Disc`);
          if (offerFixedDisc > 0) parts.push(`Rs.${offerFixedDisc} Off`);
          const rangeText = `${matchingSlab.min_qty}${matchingSlab.max_qty ? `–${matchingSlab.max_qty}` : '+'}`;
          appliedSlabLabel = `Slab ${rangeText}${parts.length > 0 ? `: ${parts.join(' + ')}` : ''}`;
          break;
        }
      } else {
        const minQ = Math.max(1, Number(offer.min_quantity || 1));
        const maxQ =
          offer.max_quantity !== undefined && offer.max_quantity !== null && Number(offer.max_quantity) > 0
            ? Number(offer.max_quantity)
            : null;
        if (saleQty < minQ) continue;
        if (maxQ !== null && saleQty > maxQ) continue;

        matchedOffer = offer;
        if (offerType === 'percentage_discount') {
          offerDiscPct = round2(Number(offer.discount_percent || 0));
          offerDiscAmt = round2(Math.min(grossAmount, (grossAmount * offerDiscPct) / 100));
          appliedSlabLabel = `Qty ${minQ}+: ${offerDiscPct}% Off`;
        } else if (offerType === 'fixed_discount') {
          const rawFixed = round2(Number(offer.fixed_discount_amount || 0));
          offerFixedMode =
            String(offer.fixed_discount_mode || 'per_transaction') === 'per_item'
              ? 'per_item'
              : 'per_transaction';
          offerFixedDisc = offerFixedMode === 'per_item' ? round2(rawFixed * saleQty) : rawFixed;
          offerDiscAmt = round2(Math.min(grossAmount, offerFixedDisc));
          offerDiscPct = 0; // Keep % at 0 so fixed discount is not double-counted or rounded inaccurately
          appliedSlabLabel =
            offerFixedMode === 'per_item'
              ? `Rs.${rawFixed}/unit Off (Total Rs.${offerDiscAmt})`
              : `Rs.${offerDiscAmt} Fixed Off`;
        } else if (
          offerType === 'bonus_quantity' ||
          offerType === 'free_item' ||
          offerType === 'gift_offer' ||
          offerType === 'combined'
        ) {
          let baseBonus = Number(offer.bonus_quantity || 0);
          let fallbackGiftItemId: number | null = null;
          let fallbackGiftItemCode = '';
          let fallbackGiftItemName = '';
          if (baseBonus <= 0 || !offer.bonus_item_id) {
            try {
              const gifts = JSON.parse(String(offer.gift_items_json || '[]'));
              if (Array.isArray(gifts) && gifts.length > 0) {
                const g0 = gifts[0];
                if (baseBonus <= 0) baseBonus = Number(g0.gift_quantity || 0);
                if (g0.gift_item_id) fallbackGiftItemId = Number(g0.gift_item_id);
                if (g0.gift_item_code) fallbackGiftItemCode = String(g0.gift_item_code);
                if (g0.gift_item_name) fallbackGiftItemName = String(g0.gift_item_name);
              }
            } catch {
              // ignore parse failure
            }
          }
          const multiplier = maxQ === null && minQ > 0 ? Math.floor(saleQty / minQ) : 1;
          bonusQty = round2(baseBonus * Math.max(1, multiplier));
          bonusItemId = offer.bonus_item_id
            ? Number(offer.bonus_item_id)
            : fallbackGiftItemId || itemId;
          bonusItemCode = String(offer.bonus_item_code || fallbackGiftItemCode || '');
          bonusItemName = String(offer.bonus_item_name || fallbackGiftItemName || '');

          if (allowCombined) {
            offerDiscPct = round2(Number(offer.discount_percent || 0));
            const rawFixed = round2(Number(offer.fixed_discount_amount || 0));
            offerFixedMode =
              String(offer.fixed_discount_mode || 'per_transaction') === 'per_item'
                ? 'per_item'
                : 'per_transaction';
            offerFixedDisc = offerFixedMode === 'per_item' ? round2(rawFixed * saleQty) : rawFixed;
            offerDiscAmt = round2(
              Math.min(grossAmount, (grossAmount * offerDiscPct) / 100 + offerFixedDisc)
            );
          }

          const parts: string[] = [];
          if (bonusQty > 0) {
            parts.push(
              bonusItemId && bonusItemId !== itemId
                ? `+${bonusQty} Free ${bonusItemName || 'Gift Item'}`
                : `${minQ}+${baseBonus} (+${bonusQty} Bonus)`
            );
          }
          if (offerDiscPct > 0) parts.push(`${offerDiscPct}% Off`);
          if (offerFixedDisc > 0) parts.push(`Rs.${offerFixedDisc} Off`);
          appliedSlabLabel = parts.join(' + ');
        }
        break;
      }
    }
  }

  // Resolve full bonus item details if bonusItemId differs from main itemId
  if (bonusQty > 0) {
    if (!bonusItemId) bonusItemId = itemId;
    if (bonusItemId === itemId) {
      bonusItemCode = bonusItemCode || itemCode;
      bonusItemName = bonusItemName || itemName;
    } else if (!bonusItemName || !bonusItemCode) {
      const bRow = db
        .prepare('SELECT item_code, item_name FROM items WHERE id = ?')
        .get(bonusItemId) as { item_code?: string; item_name?: string } | undefined;
      if (bRow) {
        bonusItemCode = bonusItemCode || String(bRow.item_code || '');
        bonusItemName = bonusItemName || String(bRow.item_name || '');
      }
    }
  }

  // 2. Evaluate Active Party-Wise Special Discounts for partyAccountId
  let matchedPartyDiscount: Record<string, any> | null = null;
  let partyDiscPct = 0;
  let partyFixedDisc = 0;
  let partyDiscAmt = 0;

  if (saleQty > 0 && input.partyAccountId) {
    const partyDiscounts = db
      .prepare(`
        SELECT *
        FROM party_discounts
        WHERE party_account_id = ?
          AND LOWER(COALESCE(status, '')) = 'active'
          AND (start_date IS NULL OR start_date = '' OR date(start_date) <= date(?))
          AND (end_date IS NULL OR end_date = '' OR date(end_date) >= date(?))
        ORDER BY
          CASE
            WHEN scope_type = 'item' AND item_id = ? AND variant_id IS NOT NULL AND variant_id = ? THEN 0
            WHEN scope_type = 'item' AND item_id = ? AND (variant_id IS NULL OR variant_id = 0) THEN 1
            WHEN scope_type = 'company' AND LOWER(company_name) = LOWER(?) THEN 2
            WHEN scope_type = 'all_items' THEN 3
            ELSE 4
          END ASC,
          id DESC
      `)
      .all(
        Number(input.partyAccountId),
        invoiceDate,
        invoiceDate,
        itemId,
        variantId,
        itemId,
        companyName
      ) as Array<Record<string, any>>;

    for (const pd of partyDiscounts) {
      const scope = String(pd.scope_type || 'item');
      if (
        scope === 'item' &&
        Number(pd.item_id) !== itemId &&
        String(pd.item_code || '').toLowerCase() !== itemCode.toLowerCase()
      ) {
        continue;
      }
      if (scope === 'item' && pd.variant_id && Number(pd.variant_id) > 0 && Number(pd.variant_id) !== variantId) {
        continue;
      }
      if (scope === 'company' && String(pd.company_name || '').toLowerCase() !== companyName.toLowerCase()) {
        continue;
      }
      matchedPartyDiscount = pd;
      partyDiscPct = round2(Number(pd.discount_percent || 0));
      partyFixedDisc = round2(Number(pd.fixed_discount_amount || 0));
      partyDiscAmt = round2(Math.min(grossAmount, (grossAmount * partyDiscPct) / 100 + partyFixedDisc));
      break;
    }
  }

  // 3. Apply Discount Calculation & Stacking Rules (Never silently combine unless 'combine_both' is configured)
  let appliedSource: LineOfferEvaluationResult['applied_discount_source'] = 'NONE';
  let effectiveDiscPct = 0;
  let totalDiscountAmt = 0;
  let finalOfferDiscPct = 0;
  let finalOfferFixedDisc = 0;
  let finalOfferDiscAmt = 0;
  let finalPartyDiscPct = 0;
  let finalPartyDiscAmt = 0;

  if (
    input.manualDiscountPercent !== undefined &&
    input.manualDiscountPercent !== null &&
    input.manualOverrideReason &&
    String(input.manualOverrideReason).trim() !== ''
  ) {
    appliedSource = 'MANUAL_OVERRIDE';
    effectiveDiscPct = round2(Math.max(0, Math.min(100, Number(input.manualDiscountPercent))));
    totalDiscountAmt = round2((grossAmount * effectiveDiscPct) / 100);
  } else if (offerDiscAmt > 0 && partyDiscAmt > 0) {
    if (stackingRule === 'combine_both') {
      appliedSource = 'COMBINED';
      finalOfferDiscPct = offerDiscPct;
      finalOfferFixedDisc = offerFixedDisc;
      finalOfferDiscAmt = offerDiscAmt;
      finalPartyDiscPct = partyDiscPct;
      finalPartyDiscAmt = partyDiscAmt;
      totalDiscountAmt = round2(Math.min(grossAmount, offerDiscAmt + partyDiscAmt));
      effectiveDiscPct = grossAmount > 0 ? round2((totalDiscountAmt / grossAmount) * 100) : 0;
    } else if (stackingRule === 'offer_priority') {
      appliedSource = 'TRADE_OFFER';
      finalOfferDiscPct = offerDiscPct;
      finalOfferFixedDisc = offerFixedDisc;
      finalOfferDiscAmt = offerDiscAmt;
      totalDiscountAmt = offerDiscAmt;
      effectiveDiscPct =
        offerDiscPct > 0 ? offerDiscPct : grossAmount > 0 ? round2((offerDiscAmt / grossAmount) * 100) : 0;
    } else if (stackingRule === 'party_priority') {
      appliedSource = 'PARTY_DISCOUNT';
      finalPartyDiscPct = partyDiscPct;
      finalPartyDiscAmt = partyDiscAmt;
      totalDiscountAmt = partyDiscAmt;
      effectiveDiscPct =
        partyDiscPct > 0 ? partyDiscPct : grossAmount > 0 ? round2((partyDiscAmt / grossAmount) * 100) : 0;
    } else {
      // Default: 'higher_only' — apply whichever gives the higher discount
      if (partyDiscAmt > offerDiscAmt) {
        appliedSource = 'PARTY_DISCOUNT';
        finalPartyDiscPct = partyDiscPct;
        finalPartyDiscAmt = partyDiscAmt;
        totalDiscountAmt = partyDiscAmt;
        effectiveDiscPct =
          partyDiscPct > 0 ? partyDiscPct : grossAmount > 0 ? round2((partyDiscAmt / grossAmount) * 100) : 0;
      } else {
        appliedSource = 'TRADE_OFFER';
        finalOfferDiscPct = offerDiscPct;
        finalOfferFixedDisc = offerFixedDisc;
        finalOfferDiscAmt = offerDiscAmt;
        totalDiscountAmt = offerDiscAmt;
        effectiveDiscPct =
          offerDiscPct > 0 ? offerDiscPct : grossAmount > 0 ? round2((offerDiscAmt / grossAmount) * 100) : 0;
      }
    }
  } else if (offerDiscAmt > 0) {
    appliedSource = 'TRADE_OFFER';
    finalOfferDiscPct = offerDiscPct;
    finalOfferFixedDisc = offerFixedDisc;
    finalOfferDiscAmt = offerDiscAmt;
    totalDiscountAmt = offerDiscAmt;
    effectiveDiscPct =
      offerDiscPct > 0 ? offerDiscPct : grossAmount > 0 ? round2((offerDiscAmt / grossAmount) * 100) : 0;
  } else if (partyDiscAmt > 0) {
    appliedSource = 'PARTY_DISCOUNT';
    finalPartyDiscPct = partyDiscPct;
    finalPartyDiscAmt = partyDiscAmt;
    totalDiscountAmt = partyDiscAmt;
    effectiveDiscPct =
      partyDiscPct > 0 ? partyDiscPct : grossAmount > 0 ? round2((partyDiscAmt / grossAmount) * 100) : 0;
  } else if (bonusQty > 0) {
    appliedSource = 'TRADE_OFFER';
  }

  if (input.manualBonusQuantity !== undefined && input.manualBonusQuantity !== null) {
    bonusQty = round2(Math.max(0, Number(input.manualBonusQuantity)));
  }

  const netAmount = round2(Math.max(0, grossAmount - totalDiscountAmt));

  // 4. Preview FIFO batch allocation for saleQty + bonusQty (if bonus is same item), and separate preview if bonus is Item B
  const isFreeOtherItem = Boolean(bonusQty > 0 && bonusItemId && bonusItemId !== itemId);
  const sameItemBonus = !isFreeOtherItem ? bonusQty : 0;
  const fifoAllocation = previewFIFOAllocation({
    itemId,
    variantId: input.variantId,
    saleQtyPacks: saleQty,
    bonusQtyPacks: sameItemBonus,
    preferredInventoryId: input.preferredInventoryId,
  });

  const bonusItemFifoAllocation =
    isFreeOtherItem && bonusItemId
      ? previewFIFOAllocation({
          itemId: bonusItemId,
          saleQtyPacks: 0,
          bonusQtyPacks: bonusQty,
        })
      : null;

  return {
    item_id: itemId,
    item_code: itemCode,
    item_name: itemName,
    company_name: companyName,
    category_name: categoryName,
    sale_quantity: saleQty,
    trade_price: tradePrice,
    gross_amount: grossAmount,
    offer_id: matchedOffer ? Number(matchedOffer.id) : null,
    offer_code: matchedOffer ? String(matchedOffer.offer_code || '') : '',
    offer_name: matchedOffer ? String(matchedOffer.offer_name || '') : '',
    offer_type: matchedOffer ? String(matchedOffer.offer_type || '') : '',
    applied_slab_label: appliedSlabLabel,
    offer_discount_percent: finalOfferDiscPct,
    offer_fixed_discount: finalOfferFixedDisc,
    offer_fixed_discount_mode: offerFixedMode,
    offer_discount_amount: finalOfferDiscAmt,
    bonus_quantity: bonusQty,
    bonus_item_id: bonusQty > 0 ? bonusItemId || itemId : null,
    bonus_item_code: bonusQty > 0 ? bonusItemCode || itemCode : '',
    bonus_item_name: bonusQty > 0 ? bonusItemName || itemName : '',
    is_free_other_item: isFreeOtherItem,
    party_discount_id: matchedPartyDiscount ? Number(matchedPartyDiscount.id) : null,
    party_discount_code: matchedPartyDiscount ? String(matchedPartyDiscount.discount_code || '') : '',
    party_discount_percent: finalPartyDiscPct,
    party_fixed_discount: partyFixedDisc,
    party_discount_amount: finalPartyDiscAmt,
    stacking_rule_applied: stackingRule,
    applied_discount_source: appliedSource,
    effective_discount_percent: effectiveDiscPct,
    total_discount_amount: totalDiscountAmt,
    net_amount: netAmount,
    fifo_allocation: fifoAllocation,
    bonus_item_fifo_allocation: bonusItemFifoAllocation,
  };
}
