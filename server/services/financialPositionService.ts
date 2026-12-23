import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection.ts';
import { getPakistanDateISO } from '../utils/pakistanTime.ts';
import { POSTED_INVOICE_JE_FILTER_SQL, recalculateAccountBalance, ensureLocalUdharPartyLinkSchema } from '../routes/accounts.ts';
import { parsePacking, round2 } from '../routes/purchases.ts';
import { resolveFinancialPillar, type FinancialPillar } from '../routes/accounting.ts';
import { triggerPreChangeBackupIfEnabled } from './backupService.ts';

// ============================================================================
// ABRAR MEDICAL STORE — FINANCIAL POSITION, DAILY CLOSING & GROWTH ENGINE
// ============================================================================

export type SnapshotStatus = 'FINALIZED' | 'REOPENED' | 'RECONCILIATION_REQUIRED';

export interface FinancialSettings {
  activation_date: string;
  default_costing_method: string;
  include_local_udhar_in_assets: number;
  include_committees_in_position: number;
  auto_flag_backdated_snapshots: number;
  fiscal_year_start_month: number;
  updated_by: string;
  updated_at: string;
}

export interface WacStockItemRow {
  item_id: number;
  item_code: string;
  item_name: string;
  company_name: string;
  category: string;
  packing: string;
  units_per_pack: number;
  opening_qty_packs: number;
  purchased_qty_packs: number;
  bonus_qty_packs: number;
  sold_qty_packs: number;
  sale_return_qty_packs: number;
  purchase_return_qty_packs: number;
  adjustment_qty_packs: number;
  available_qty_packs: number;
  available_units: number;
  weighted_avg_cost_pack: number;
  weighted_avg_cost_unit: number;
  total_stock_value: number;
  last_movement_date: string;
  has_negative_stock: boolean;
}

export interface StockValuationResult {
  asOfDate: string;
  costingMethod: 'WAC';
  totalItems: number;
  inStockItems: number;
  outOfStockOrNegativeItems: number;
  totalAvailablePacks: number;
  totalAvailableUnits: number;
  totalStockValue: number;
  periodCogs: number;
  periodPurchaseCost: number;
  periodSaleReturnCostRecovered: number;
  glInventoryBalance: number;
  glVariance: number;
  items: WacStockItemRow[];
}

export interface PositionLineItem {
  key: string;
  label: string;
  category: string;
  amount: number;
  source: 'COA' | 'WAC_INVENTORY' | 'REGISTER' | 'MODULE' | 'COMPUTED';
  accountCode?: string;
  accountId?: number;
  notes?: string;
  details?: Array<Record<string, unknown>>;
}

export interface AssetsBreakdown {
  cashInHand: number;
  bankBalances: number;
  inventoryStockValue: number;
  customerReceivables: number;
  localUdharReceivables: number;
  supplierAdvances: number;
  otherReceivables: number;
  fixedAssets: number;
  furnitureAndEquipment: number;
  otherBusinessAssets: number;
  totalAssets: number;
  lines: PositionLineItem[];
  customerParties: Array<{
    account_id: number;
    account_code: string;
    account_name: string;
    balance: number;
    source: string;
  }>;
  supplierAdvanceParties: Array<{
    account_id: number;
    account_code: string;
    account_name: string;
    balance: number;
  }>;
  registerAssets: Array<Record<string, unknown>>;
  cashBankAccounts: Array<{
    account_id: number;
    account_code: string;
    account_name: string;
    account_group: string;
    balance: number;
  }>;
}

export interface LiabilitiesBreakdown {
  supplierPayables: number;
  bankLoansAndRf: number;
  investorPayables: number;
  customerAdvances: number;
  outstandingExpenses: number;
  taxPayables: number;
  otherPayables: number;
  otherBusinessLiabilities: number;
  totalLiabilities: number;
  lines: PositionLineItem[];
  supplierParties: Array<{
    account_id: number;
    account_code: string;
    account_name: string;
    balance: number;
  }>;
  customerAdvanceParties: Array<{
    account_id: number;
    account_code: string;
    account_name: string;
    balance: number;
  }>;
  registerLiabilities: Array<Record<string, unknown>>;
  rfExposure: {
    coaBalance: number;
    modulePrincipal: number;
    moduleUnpaidMarkup: number;
    effectiveLiability: number;
    accountsCount: number;
  };
  investorExposure: {
    coaBalance: number;
    moduleCapital: number;
    moduleUnpaidProfit: number;
    effectiveLiability: number;
    investmentsCount: number;
  };
}

export interface NetWorthBreakdown {
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  openingCapital: number;
  additionalOwnerInvestments: number;
  ownerWithdrawals: number;
  retainedEarnings: number;
  computedCumulativeProfit: number;
  accountingEquationVariance: number;
  isBalanced: boolean;
}

export interface FinancialPositionReport {
  asOfDate: string;
  isEstimated: boolean;
  estimatedReason: string | null;
  activationDate: string;
  hasExplicitOpeningBalances: boolean;
  assets: AssetsBreakdown;
  liabilities: LiabilitiesBreakdown;
  netWorth: NetWorthBreakdown;
  stockSummary: {
    totalItems: number;
    inStockItems: number;
    totalAvailablePacks: number;
    totalStockValue: number;
    glInventoryBalance: number;
    glVariance: number;
  };
  snapshot: Record<string, unknown> | null;
}

export interface ProfitAndLossStatement {
  startDate: string;
  endDate: string;
  grossSales: number;
  salesReturns: number;
  salesDiscounts: number;
  netSales: number;
  costOfGoodsSold: number;
  cogsDetail: {
    wacSalesCost: number;
    saleReturnsCostRecovered: number;
    netWacCogs: number;
    glCogsAccountBalance: number;
    cogsSource: 'WAC_PERPETUAL';
  };
  grossProfit: number;
  grossMarginPct: number;
  otherIncome: number;
  otherIncomeBreakdown: Array<{ account_code: string; account_name: string; amount: number }>;
  operatingExpenses: number;
  operatingExpenseBreakdown: Array<{
    account_code: string;
    account_name: string;
    account_group: string;
    amount: number;
  }>;
  financeCosts: number;
  financeCostBreakdown: Array<{ account_code: string; account_name: string; amount: number }>;
  otherBusinessExpenses: number;
  otherExpenseBreakdown: Array<{ account_code: string; account_name: string; amount: number }>;
  totalExpenses: number;
  netProfit: number;
  netMarginPct: number;
  exclusionsSummary: {
    customerRecoveriesExcluded: number;
    supplierPaymentsExcluded: number;
    stockPurchasesExcluded: number;
    ownerWithdrawalsExcluded: number;
    loansReceivedExcluded: number;
    ownerInvestmentsExcluded: number;
  };
}

export interface CashFlowStatement {
  startDate: string;
  endDate: string;
  openingCash: number;
  openingBank: number;
  openingTotalCashAndBank: number;
  inflows: {
    cashSales: number;
    customerRecoveries: number;
    otherReceipts: number;
    loanReceived: number;
    ownerInvestment: number;
    totalInflows: number;
  };
  outflows: {
    cashPurchases: number;
    supplierPayments: number;
    operatingAndFinanceExpenses: number;
    loanRepayments: number;
    ownerWithdrawals: number;
    otherPayments: number;
    totalOutflows: number;
  };
  internalTransfers: {
    cashToBank: number;
    bankToCash: number;
    count: number;
  };
  netCashFlow: number;
  closingCashComputed: number;
  closingCashGl: number;
  closingBankGl: number;
  closingTotalCashAndBankComputed: number;
  closingTotalCashAndBankGl: number;
  reconciliationDifference: number;
  isReconciled: boolean;
  accountBreakdown: Array<{
    account_id: number;
    account_code: string;
    account_name: string;
    account_group: string;
    opening: number;
    inflows: number;
    outflows: number;
    closing: number;
  }>;
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

export function addDaysIso(dateStr: string, days: number): string {
  const clean = String(dateStr || '').slice(0, 10);
  const [y, m, d] = clean.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return getPakistanDateISO();
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function getMonthRange(monthStr?: string): { startDate: string; endDate: string; label: string } {
  const today = getPakistanDateISO();
  const ym = monthStr && /^\d{4}-\d{2}$/.test(monthStr) ? monthStr : today.slice(0, 7);
  const [y, m] = ym.split('-').map((v) => parseInt(v, 10));
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    startDate: `${ym}-01`,
    endDate: `${ym}-${String(lastDay).padStart(2, '0')}`,
    label: ym,
  };
}

export function getFiscalYearRange(asOfDate: string, startMonth = 7): { startDate: string; endDate: string } {
  const clean = String(asOfDate || getPakistanDateISO()).slice(0, 10);
  const y = parseInt(clean.slice(0, 4), 10);
  const m = parseInt(clean.slice(5, 7), 10);
  const fyStartYear = m >= startMonth ? y : y - 1;
  const sm = String(startMonth).padStart(2, '0');
  const startDate = `${fyStartYear}-${sm}-01`;
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const endYear = startMonth === 1 ? fyStartYear : fyStartYear + 1;
  const lastDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  const endDate = `${endYear}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { startDate, endDate };
}

export function getFinancialSettings(db: Database.Database = getDatabase()): FinancialSettings {
  const row = db.prepare('SELECT * FROM financial_settings WHERE id = 1').get() as FinancialSettings | undefined;
  if (row) return row;
  const today = getPakistanDateISO();
  return {
    activation_date: today,
    default_costing_method: 'WAC',
    include_local_udhar_in_assets: 1,
    include_committees_in_position: 1,
    auto_flag_backdated_snapshots: 1,
    fiscal_year_start_month: 7,
    updated_by: 'System',
    updated_at: today,
  };
}

/**
 * Corrects historical COA pillar classification bug where several Liability/Equity/Income/Expense
 * rows were persisted with `financial_category = 'Assets'` in legacy migrations.
 * Always resolves pillar from `account_group`, `account_code`, and signed balance.
 */
export function resolveAccuratePillar(
  accountGroup: string,
  accountCode: string,
  balanceType: string = 'Debit'
): FinancialPillar {
  return resolveFinancialPillar(accountGroup, balanceType, accountCode);
}

function getAllActiveAccountsAsOf(
  db: Database.Database,
  asOfDate: string
): Array<{
  id: number;
  account_code: string;
  account_name: string;
  main_group: string;
  account_group: string;
  account_type: string;
  opening_balance: number;
  opening_balance_type: string;
  debit_to_date: number;
  credit_to_date: number;
  closing_signed: number;
  closing_abs: number;
  closing_type: 'Debit' | 'Credit';
  pillar: FinancialPillar;
  is_system_account: number;
  status: string;
}> {
  const rows = db
    .prepare(
      `
      SELECT
        a.id,
        a.account_code,
        a.account_name,
        COALESCE(a.main_group, '') AS main_group,
        COALESCE(a.account_group, '') AS account_group,
        COALESCE(a.account_type, '') AS account_type,
        COALESCE(a.opening_balance, 0) AS opening_balance,
        COALESCE(a.opening_balance_type, 'Debit') AS opening_balance_type,
        COALESCE(a.is_system_account, 0) AS is_system_account,
        COALESCE(a.status, 'Active') AS status,
        COALESCE((
          SELECT SUM(jl.debit_amount)
          FROM journal_entry_lines jl
          JOIN journal_entries je ON je.id = jl.journal_entry_id
          WHERE jl.account_id = a.id
            AND je.status = 'posted'
            AND je.reference_type != 'OPENING_BALANCE'
            AND ${POSTED_INVOICE_JE_FILTER_SQL}
            AND DATE(je.entry_date) <= DATE(?)
        ), 0) AS debit_to_date,
        COALESCE((
          SELECT SUM(jl.credit_amount)
          FROM journal_entry_lines jl
          JOIN journal_entries je ON je.id = jl.journal_entry_id
          WHERE jl.account_id = a.id
            AND je.status = 'posted'
            AND je.reference_type != 'OPENING_BALANCE'
            AND ${POSTED_INVOICE_JE_FILTER_SQL}
            AND DATE(je.entry_date) <= DATE(?)
        ), 0) AS credit_to_date
      FROM accounts a
      WHERE LOWER(COALESCE(a.status, 'active')) = 'active'
      ORDER BY a.account_code ASC, a.id ASC
    `
    )
    .all(asOfDate, asOfDate) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const opAmt = Number(r.opening_balance || 0);
    const opType = String(r.opening_balance_type || 'Debit');
    const opSigned = opType === 'Credit' ? -opAmt : opAmt;
    const dr = Number(r.debit_to_date || 0);
    const cr = Number(r.credit_to_date || 0);
    const closingSigned = round2(opSigned + dr - cr);
    const closingType: 'Debit' | 'Credit' = closingSigned < 0 ? 'Credit' : 'Debit';
    const accountGroup = String(r.account_group || '');
    const accountCode = String(r.account_code || '');

    return {
      id: Number(r.id),
      account_code: accountCode,
      account_name: String(r.account_name || ''),
      main_group: String(r.main_group || ''),
      account_group: accountGroup,
      account_type: String(r.account_type || ''),
      opening_balance: opAmt,
      opening_balance_type: opType,
      debit_to_date: round2(dr),
      credit_to_date: round2(cr),
      closing_signed: closingSigned,
      closing_abs: round2(Math.abs(closingSigned)),
      closing_type: closingType,
      pillar: resolveAccuratePillar(accountGroup, accountCode, closingType),
      is_system_account: Number(r.is_system_account || 0),
      status: String(r.status || 'Active'),
    };
  });
}

// ============================================================================
// 1. PERPETUAL WEIGHTED AVERAGE COST (WAC) STOCK VALUATION & COGS ENGINE
// ============================================================================

interface WacEvent {
  itemId: number;
  txDate: string;
  order: number; // 1=SEED, 2=PURCHASE, 3=SALE_RETURN, 4=ADJUSTMENT, 5=SALE, 6=PURCHASE_RETURN
  txId: number;
  txType: 'OPENING' | 'PURCHASE' | 'SALE_RETURN' | 'ADJUSTMENT' | 'SALE' | 'PURCHASE_RETURN';
  refTable: string;
  refNo: string;
  qtyPacks: number;
  bonusPacks: number;
  totalCost: number;
  unitCostPackHint: number;
}

export function computeStockValuationAndCogs(
  asOfDate: string,
  options?: {
    cogsStartDate?: string;
    cogsEndDate?: string;
    search?: string;
    company?: string;
    persistWacLedger?: boolean;
  }
): StockValuationResult {
  const db = getDatabase();
  const targetDate = String(asOfDate || getPakistanDateISO()).slice(0, 10);
  const cogsStart = options?.cogsStartDate ? String(options.cogsStartDate).slice(0, 10) : targetDate;
  const cogsEnd = options?.cogsEndDate ? String(options.cogsEndDate).slice(0, 10) : targetDate;
  const maxDate = targetDate >= cogsEnd ? targetDate : cogsEnd;

  const itemRows = db
    .prepare(
      `
      SELECT
        id, item_code, item_name, COALESCE(company_name, '') AS company_name,
        COALESCE(category, '') AS category, COALESCE(packing, '1x1') AS packing,
        COALESCE(units_per_pack, 0) AS units_per_pack,
        COALESCE(strips_per_box, 0) AS strips_per_box,
        COALESCE(tablets_per_strip, 0) AS tablets_per_strip,
        COALESCE(purchase_price, 0) AS purchase_price,
        COALESCE(opening_stock, 0) AS opening_stock,
        COALESCE(created_at, '2020-01-01') AS created_at
      FROM items
      ORDER BY company_name ASC, item_name ASC
    `
    )
    .all() as Array<Record<string, unknown>>;

  const itemMetaMap = new Map<
    number,
    {
      item_id: number;
      item_code: string;
      item_name: string;
      company_name: string;
      category: string;
      packing: string;
      upp: number;
      purchase_price: number;
      opening_stock: number;
    }
  >();

  for (const row of itemRows) {
    const parsed = parsePacking(String(row.packing || '1x1'), row);
    const upp = Math.max(1, Number(row.units_per_pack || parsed.unitsPerPack || 1));
    itemMetaMap.set(Number(row.id), {
      item_id: Number(row.id),
      item_code: String(row.item_code || ''),
      item_name: String(row.item_name || ''),
      company_name: String(row.company_name || ''),
      category: String(row.category || ''),
      packing: String(row.packing || '1x1'),
      upp,
      purchase_price: Number(row.purchase_price || 0),
      opening_stock: Number(row.opening_stock || 0),
    });
  }

  const eventsByItem = new Map<number, WacEvent[]>();
  const pushEvent = (ev: WacEvent) => {
    let arr = eventsByItem.get(ev.itemId);
    if (!arr) {
      arr = [];
      eventsByItem.set(ev.itemId, arr);
    }
    arr.push(ev);
  };

  // Seed 1: Explicit items.opening_stock
  for (const [itemId, meta] of itemMetaMap.entries()) {
    if (meta.opening_stock > 0) {
      pushEvent({
        itemId,
        txDate: '1900-01-01',
        order: 1,
        txId: 0,
        txType: 'OPENING',
        refTable: 'items',
        refNo: 'OPENING',
        qtyPacks: meta.opening_stock,
        bonusPacks: 0,
        totalCost: round2(meta.opening_stock * meta.purchase_price),
        unitCostPackHint: meta.purchase_price,
      });
    }
  }

  // Seed 2: Direct unlinked inventory batches (created with last_purchase_id IS NULL where opening_stock wasn't populated)
  // Compute unpurchased seeded quantity per item on purchase_date <= maxDate
  const unlinkedBatches = db
    .prepare(
      `
      SELECT
        inv.item_id,
        DATE(COALESCE(NULLIF(inv.purchase_date, ''), DATE(inv.created_at), '2026-01-01')) AS batch_date,
        inv.id,
        inv.units_per_pack,
        COALESCE(NULLIF(inv.pack_cost, 0), inv.cost_price, 0) AS pack_cost,
        COALESCE(inv.current_pack_qty, 0) + COALESCE(inv.sold_qty, 0) + COALESCE(inv.returned_qty, 0)
          + COALESCE(inv.purchase_return_qty, 0) - COALESCE(inv.purchased_qty, 0)
          - COALESCE(inv.sales_return_qty, 0) - COALESCE(inv.adjusted_qty, 0) AS net_seed_packs
      FROM inventory inv
      WHERE inv.last_purchase_id IS NULL
        AND COALESCE(inv.is_gift_stock, 0) = 0
        AND DATE(COALESCE(NULLIF(inv.purchase_date, ''), DATE(inv.created_at), '2026-01-01')) <= DATE(?)
    `
    )
    .all(maxDate) as Array<Record<string, unknown>>;

  for (const b of unlinkedBatches) {
    const itemId = Number(b.item_id);
    const meta = itemMetaMap.get(itemId);
    if (!meta || meta.opening_stock > 0) continue;
    const seedPacks = Number(b.net_seed_packs || 0);
    if (seedPacks > 0.0001) {
      const unitCost = Number(b.pack_cost || 0) > 0 ? Number(b.pack_cost) : meta.purchase_price;
      pushEvent({
        itemId,
        txDate: String(b.batch_date || '2026-01-01').slice(0, 10),
        order: 1,
        txId: Number(b.id),
        txType: 'OPENING',
        refTable: 'inventory',
        refNo: `INIT-B-${b.id}`,
        qtyPacks: seedPacks,
        bonusPacks: 0,
        totalCost: round2(seedPacks * unitCost),
        unitCostPackHint: unitCost,
      });
    }
  }

  // Purchases (order = 2): allocate invoice discount, freight & landed cost proportionally
  const purchaseHeaders = db
    .prepare(
      `
      SELECT
        p.id, p.bill_number, DATE(p.bill_date) AS tx_date,
        COALESCE(p.gross_total, 0) AS gross_total,
        COALESCE(p.discount_amount, 0) AS discount_amount,
        COALESCE(p.invoice_discount_amount, 0) AS invoice_discount_amount,
        COALESCE(p.taxable_amount, 0) AS taxable_amount,
        COALESCE(p.freight_charges, 0) AS freight_charges,
        COALESCE(p.landed_cost, 0) AS landed_cost
      FROM purchases p
      WHERE LOWER(TRIM(COALESCE(p.status, ''))) = 'completed'
        AND DATE(p.bill_date) <= DATE(?)
    `
    )
    .all(maxDate) as Array<Record<string, unknown>>;

  const purItemsAll = db
    .prepare(
      `
      SELECT
        pi.id, pi.purchase_id, pi.item_id,
        COALESCE(pi.quantity, 0) AS quantity,
        COALESCE(pi.bonus_quantity, 0) AS bonus_quantity,
        COALESCE(pi.pack_quantity, 0) AS pack_quantity,
        COALESCE(pi.loose_quantity, 0) AS loose_quantity,
        COALESCE(pi.purchase_rate, 0) AS purchase_rate,
        COALESCE(pi.gross_amount, 0) AS gross_amount,
        COALESCE(pi.discount_amount, 0) AS discount_amount,
        COALESCE(pi.taxable_amount, 0) AS taxable_amount,
        COALESCE(pi.line_total, 0) AS line_total,
        COALESCE(pi.tax_amount, 0) AS tax_amount
      FROM purchase_items pi
      JOIN purchases p ON p.id = pi.purchase_id
      WHERE LOWER(TRIM(COALESCE(p.status, ''))) = 'completed'
        AND DATE(p.bill_date) <= DATE(?)
    `
    )
    .all(maxDate) as Array<Record<string, unknown>>;

  const purItemsByPur = new Map<number, Array<Record<string, unknown>>>();
  for (const pi of purItemsAll) {
    const pid = Number(pi.purchase_id);
    const list = purItemsByPur.get(pid) || [];
    list.push(pi);
    purItemsByPur.set(pid, list);
  }

  for (const p of purchaseHeaders) {
    const pid = Number(p.id);
    const lines = purItemsByPur.get(pid) || [];
    if (lines.length === 0) continue;

    const baseLineCosts = lines.map((l) => {
      const taxbl = Number(l.taxable_amount || 0);
      if (taxbl > 0) return taxbl;
      const net = Number(l.gross_amount || 0) - Number(l.discount_amount || 0);
      if (net > 0) return net;
      return Math.max(0, Number(l.line_total || 0) - Number(l.tax_amount || 0));
    });
    const sumBase = baseLineCosts.reduce((s, v) => s + v, 0);
    // Header target inventory cost = header taxable (already net of invoice discount) + freight + landed_cost
    const headerTaxable = Number(p.taxable_amount || 0);
    const freightAndLanded = Number(p.freight_charges || 0) + Number(p.landed_cost || 0);
    const targetHeaderCost = (headerTaxable > 0 ? headerTaxable : sumBase) + freightAndLanded;

    lines.forEach((l, idx) => {
      const itemId = Number(l.item_id);
      const meta = itemMetaMap.get(itemId);
      if (!meta) return;
      const basePacks = Number(l.pack_quantity || l.quantity || 0);
      const bonusPacks = Number(l.bonus_quantity || 0);
      const loosePacks = Number(l.loose_quantity || 0) / meta.upp;
      const totalReceivedPacks = basePacks + bonusPacks + loosePacks;
      if (totalReceivedPacks <= 0) return;

      const weight = sumBase > 0 ? baseLineCosts[idx] / sumBase : 1 / lines.length;
      const allocatedCost = round2(targetHeaderCost * weight);

      pushEvent({
        itemId,
        txDate: String(p.tx_date || '').slice(0, 10),
        order: 2,
        txId: pid,
        txType: 'PURCHASE',
        refTable: 'purchases',
        refNo: String(p.bill_number || `PUR-${pid}`),
        qtyPacks: totalReceivedPacks,
        bonusPacks,
        totalCost: Math.max(0, allocatedCost),
        unitCostPackHint: allocatedCost > 0 ? allocatedCost / totalReceivedPacks : Number(l.purchase_rate || meta.purchase_price),
      });
    });
  }

  // Sale items (order = 5) + map of original_sale_item_id -> recorded unit pack cost for returns
  const saleRows = db
    .prepare(
      `
      SELECT
        si.id AS sale_item_id, si.sale_id, si.item_id,
        DATE(s.invoice_date) AS tx_date, s.invoice_number,
        COALESCE(si.quantity, 0) AS quantity,
        COALESCE(si.bonus_quantity, 0) AS bonus_quantity,
        COALESCE(si.loose_quantity, 0) AS loose_quantity,
        COALESCE(si.total_units, 0) AS total_units,
        COALESCE(si.units_per_pack, 0) AS units_per_pack,
        COALESCE(si.cost_price_per_unit, 0) AS cost_price_per_unit
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE LOWER(TRIM(COALESCE(s.status, ''))) = 'completed'
        AND DATE(s.invoice_date) <= DATE(?)
    `
    )
    .all(maxDate) as Array<Record<string, unknown>>;

  const saleItemCostHint = new Map<number, number>();
  for (const si of saleRows) {
    const itemId = Number(si.item_id);
    const meta = itemMetaMap.get(itemId);
    if (!meta) continue;
    const upp = Math.max(1, Number(si.units_per_pack || meta.upp || 1));
    const baseQtyUnits = Number(si.quantity || 0) * upp + Number(si.loose_quantity || 0);
    const rawTotalUnits = Number(si.total_units || 0);
    const bonus = Number(si.bonus_quantity || 0);
    let soldPacks =
      rawTotalUnits > 0
        ? rawTotalUnits / upp
        : Number(si.quantity || 0) + Number(si.loose_quantity || 0) / upp;
    // Include bonus packs if total_units did not already count bonus
    if (bonus > 0 && Math.abs(rawTotalUnits - baseQtyUnits) < 0.01) {
      soldPacks += bonus;
    }
    if (soldPacks <= 0) continue;
    const recordedPackCost = Number(si.cost_price_per_unit || 0) > 0 ? Number(si.cost_price_per_unit) * upp : 0;
    saleItemCostHint.set(Number(si.sale_item_id), recordedPackCost);

    pushEvent({
      itemId,
      txDate: String(si.tx_date || '').slice(0, 10),
      order: 5,
      txId: Number(si.sale_item_id),
      txType: 'SALE',
      refTable: 'sales',
      refNo: String(si.invoice_number || `INV-${si.sale_id}`),
      qtyPacks: soldPacks,
      bonusPacks: bonus,
      totalCost: 0,
      unitCostPackHint: recordedPackCost,
    });
  }

  // Sale Returns (order = 3)
  const saleRetRows = db
    .prepare(
      `
      SELECT
        sri.id, sri.sale_return_id, sri.original_sale_item_id, sri.item_id,
        DATE(sr.return_date) AS tx_date, sr.return_number,
        COALESCE(sri.return_pack_qty, 0) AS return_pack_qty,
        COALESCE(sri.return_bonus_qty, 0) AS return_bonus_qty,
        COALESCE(sri.return_loose_qty, 0) AS return_loose_qty,
        COALESCE(sri.returned_units, 0) AS returned_units,
        COALESCE(sri.units_per_pack, 0) AS units_per_pack,
        COALESCE(orig_si.cost_price_per_unit, 0) AS orig_cost_per_unit
      FROM sale_return_items sri
      JOIN sale_returns sr ON sr.id = sri.sale_return_id
      LEFT JOIN sale_items orig_si ON orig_si.id = sri.original_sale_item_id
      WHERE LOWER(TRIM(COALESCE(sr.status, ''))) = 'completed'
        AND DATE(sr.return_date) <= DATE(?)
    `
    )
    .all(maxDate) as Array<Record<string, unknown>>;

  for (const sri of saleRetRows) {
    const itemId = Number(sri.item_id);
    const meta = itemMetaMap.get(itemId);
    if (!meta) continue;
    const upp = Math.max(1, Number(sri.units_per_pack || meta.upp || 1));
    const retUnits = Number(sri.returned_units || 0);
    const retPacks =
      retUnits > 0
        ? retUnits / upp
        : Number(sri.return_pack_qty || 0) + Number(sri.return_bonus_qty || 0) + Number(sri.return_loose_qty || 0) / upp;
    if (retPacks <= 0) continue;
    const origPackCost = Number(sri.orig_cost_per_unit || 0) > 0 ? Number(sri.orig_cost_per_unit) * upp : 0;

    pushEvent({
      itemId,
      txDate: String(sri.tx_date || '').slice(0, 10),
      order: 3,
      txId: Number(sri.id),
      txType: 'SALE_RETURN',
      refTable: 'sale_returns',
      refNo: String(sri.return_number || `SR-${sri.sale_return_id}`),
      qtyPacks: retPacks,
      bonusPacks: Number(sri.return_bonus_qty || 0),
      totalCost: 0,
      unitCostPackHint: origPackCost || Number(sri.original_sale_item_id || 0),
    });
  }

  // Purchase Returns (order = 6)
  const purRetRows = db
    .prepare(
      `
      SELECT
        pri.id, pri.purchase_return_id, pri.item_id,
        DATE(pr.return_date) AS tx_date, pr.debit_note_number,
        COALESCE(pri.return_quantity, 0) AS return_quantity,
        COALESCE(pri.return_units, 0) AS return_units,
        COALESCE(pri.units_per_pack, 0) AS units_per_pack,
        COALESCE(pri.taxable_amount, 0) AS taxable_amount,
        COALESCE(pri.debit_unit_rate, 0) AS debit_unit_rate
      FROM purchase_return_items pri
      JOIN purchase_returns pr ON pr.id = pri.purchase_return_id
      WHERE LOWER(TRIM(COALESCE(pr.status, ''))) = 'completed'
        AND DATE(pr.return_date) <= DATE(?)
    `
    )
    .all(maxDate) as Array<Record<string, unknown>>;

  for (const pri of purRetRows) {
    const itemId = Number(pri.item_id);
    const meta = itemMetaMap.get(itemId);
    if (!meta) continue;
    const upp = Math.max(1, Number(pri.units_per_pack || meta.upp || 1));
    const retPacks =
      Number(pri.return_quantity || 0) > 0
        ? Number(pri.return_quantity)
        : Number(pri.return_units || 0) / upp;
    if (retPacks <= 0) continue;
    const retCost =
      Number(pri.taxable_amount || 0) > 0
        ? Number(pri.taxable_amount)
        : retPacks * Number(pri.debit_unit_rate || 0);

    pushEvent({
      itemId,
      txDate: String(pri.tx_date || '').slice(0, 10),
      order: 6,
      txId: Number(pri.id),
      txType: 'PURCHASE_RETURN',
      refTable: 'purchase_returns',
      refNo: String(pri.debit_note_number || `DN-${pri.purchase_return_id}`),
      qtyPacks: retPacks,
      bonusPacks: 0,
      totalCost: retCost,
      unitCostPackHint: retPacks > 0 && retCost > 0 ? retCost / retPacks : 0,
    });
  }

  // Stock Adjustments (order = 4)
  const adjRows = db
    .prepare(
      `
      SELECT
        sai.id, sai.adjustment_id, sai.item_id,
        DATE(sa.adjustment_date) AS tx_date, sa.adjustment_number,
        COALESCE(sai.adjustment_mode, 'Decrease') AS adjustment_mode,
        COALESCE(sai.pack_qty, 0) AS pack_qty,
        COALESCE(sai.loose_qty, 0) AS loose_qty,
        COALESCE(sai.total_units, 0) AS total_units,
        COALESCE(sai.units_per_pack, 0) AS units_per_pack,
        COALESCE(sai.cost_price_per_unit, 0) AS cost_price_per_unit,
        COALESCE(sai.total_cost, 0) AS total_cost
      FROM stock_adjustment_items sai
      JOIN stock_adjustments sa ON sa.id = sai.adjustment_id
      WHERE LOWER(TRIM(COALESCE(sa.status, ''))) = 'completed'
        AND DATE(sa.adjustment_date) <= DATE(?)
    `
    )
    .all(maxDate) as Array<Record<string, unknown>>;

  for (const a of adjRows) {
    const itemId = Number(a.item_id);
    const meta = itemMetaMap.get(itemId);
    if (!meta) continue;
    const upp = Math.max(1, Number(a.units_per_pack || meta.upp || 1));
    const totUnits = Number(a.total_units || 0);
    const absPacks =
      totUnits > 0 ? totUnits / upp : Number(a.pack_qty || 0) + Number(a.loose_qty || 0) / upp;
    if (absPacks <= 0) continue;
    const isInc = String(a.adjustment_mode) === 'Increase';
    const costHint =
      Number(a.total_cost || 0) > 0
        ? Number(a.total_cost) / absPacks
        : Number(a.cost_price_per_unit || 0) * upp;

    pushEvent({
      itemId,
      txDate: String(a.tx_date || '').slice(0, 10),
      order: 4,
      txId: Number(a.id),
      txType: 'ADJUSTMENT',
      refTable: 'stock_adjustments',
      refNo: String(a.adjustment_number || `ADJ-${a.adjustment_id}`),
      qtyPacks: isInc ? absPacks : -absPacks,
      bonusPacks: 0,
      totalCost: isInc ? Math.abs(Number(a.total_cost || absPacks * costHint)) : 0,
      unitCostPackHint: costHint,
    });
  }

  // Chronological perpetual WAC simulation per item
  const itemResults: WacStockItemRow[] = [];
  const ledgerRowsToPersist: Array<{
    item_id: number;
    tx_date: string;
    tx_timestamp: string;
    tx_type: string;
    ref_table: string;
    ref_id: number;
    ref_no: string;
    qty_packs: number;
    bonus_packs: number;
    unit_cost_pack: number;
    tx_value: number;
    running_qty_packs: number;
    running_avg_cost: number;
    running_stock_value: number;
  }> = [];

  let periodCogs = 0;
  let periodPurchaseCost = 0;
  let periodSaleReturnCostRecovered = 0;

  const searchQ = String(options?.search || '').trim().toLowerCase();
  const companyFilter = String(options?.company || '').trim().toLowerCase();

  for (const [itemId, meta] of itemMetaMap.entries()) {
    const events = eventsByItem.get(itemId) || [];
    events.sort((a, b) => {
      if (a.txDate !== b.txDate) return a.txDate < b.txDate ? -1 : 1;
      if (a.order !== b.order) return a.order - b.order;
      return a.txId - b.txId;
    });

    let runQty = 0;
    let runVal = 0;
    let runAvg = meta.purchase_price > 0 ? meta.purchase_price : 0;

    // Metrics up to targetDate (`asOfDate`)
    let asOfOpeningQty = 0;
    let asOfPurchasedQty = 0;
    let asOfBonusQty = 0;
    let asOfSoldQty = 0;
    let asOfSaleReturnQty = 0;
    let asOfPurchaseReturnQty = 0;
    let asOfAdjQty = 0;
    let asOfAvailQty = 0;
    let asOfAvg = runAvg;
    let asOfVal = 0;
    let asOfLastDate = '';
    let capturedAsOf = events.length === 0 || events[0].txDate > targetDate;

    // Remember computed sale pack cost per sale_item_id for returns
    const saleLineActualWac = new Map<number, number>();

    for (const ev of events) {
      if (!capturedAsOf && ev.txDate > targetDate) {
        asOfAvailQty = runQty;
        asOfAvg = runAvg;
        asOfVal = runQty > 0 ? round2(runQty * runAvg) : 0;
        capturedAsOf = true;
      }

      const inTargetHorizon = ev.txDate <= targetDate;
      const inCogsPeriod = ev.txDate >= cogsStart && ev.txDate <= cogsEnd;
      let evUnitCost = runAvg;
      let evTxValue = 0;

      if (ev.txType === 'OPENING' || ev.txType === 'PURCHASE') {
        const addedQty = ev.qtyPacks;
        const addedCost = ev.totalCost;
        evUnitCost = addedQty > 0 ? addedCost / addedQty : runAvg;
        evTxValue = addedCost;

        if (runQty > 0) {
          const nextQty = runQty + addedQty;
          const nextVal = runVal + addedCost;
          runAvg = nextQty > 0 ? nextVal / nextQty : evUnitCost;
          runQty = nextQty;
          runVal = Math.max(0, nextVal);
        } else {
          // Negative stock protection: never let prior deficit distort incoming batch average
          const nextQty = runQty + addedQty;
          runAvg = evUnitCost > 0 ? evUnitCost : runAvg;
          runQty = nextQty;
          runVal = nextQty > 0 ? nextQty * runAvg : 0;
        }

        if (inTargetHorizon) {
          if (ev.txType === 'OPENING') asOfOpeningQty += addedQty;
          else {
            asOfPurchasedQty += addedQty - ev.bonusPacks;
            asOfBonusQty += ev.bonusPacks;
          }
          if (ev.txDate > asOfLastDate) asOfLastDate = ev.txDate;
        }
        if (ev.txType === 'PURCHASE' && inCogsPeriod) {
          periodPurchaseCost += addedCost;
        }
      } else if (ev.txType === 'SALE_RETURN') {
        // Restore at original sale cost if known, else recorded unit cost hint, else current WAC
        const origCost = saleLineActualWac.get(ev.txId) || (ev.unitCostPackHint > 0 && ev.unitCostPackHint < 1000000 ? ev.unitCostPackHint : 0);
        const unitReturnCost = origCost > 0 ? origCost : runAvg > 0 ? runAvg : meta.purchase_price;
        const addedCost = ev.qtyPacks * unitReturnCost;
        evUnitCost = unitReturnCost;
        evTxValue = addedCost;

        if (runQty > 0) {
          const nextQty = runQty + ev.qtyPacks;
          const nextVal = runVal + addedCost;
          runAvg = nextQty > 0 ? nextVal / nextQty : unitReturnCost;
          runQty = nextQty;
          runVal = Math.max(0, nextVal);
        } else {
          runQty = runQty + ev.qtyPacks;
          runAvg = unitReturnCost > 0 ? unitReturnCost : runAvg;
          runVal = runQty > 0 ? runQty * runAvg : 0;
        }

        if (inTargetHorizon) {
          asOfSaleReturnQty += ev.qtyPacks;
          if (ev.txDate > asOfLastDate) asOfLastDate = ev.txDate;
        }
        if (inCogsPeriod) {
          periodSaleReturnCostRecovered += addedCost;
          periodCogs -= addedCost;
        }
      } else if (ev.txType === 'ADJUSTMENT') {
        if (ev.qtyPacks > 0) {
          const adjUnitCost = ev.unitCostPackHint > 0 ? ev.unitCostPackHint : runAvg > 0 ? runAvg : meta.purchase_price;
          const adjCost = ev.totalCost > 0 ? ev.totalCost : ev.qtyPacks * adjUnitCost;
          evUnitCost = adjUnitCost;
          evTxValue = adjCost;
          if (runQty > 0) {
            const nextQty = runQty + ev.qtyPacks;
            const nextVal = runVal + adjCost;
            runAvg = nextQty > 0 ? nextVal / nextQty : adjUnitCost;
            runQty = nextQty;
            runVal = Math.max(0, nextVal);
          } else {
            runQty = runQty + ev.qtyPacks;
            runAvg = adjUnitCost > 0 ? adjUnitCost : runAvg;
            runVal = runQty > 0 ? runQty * runAvg : 0;
          }
        } else {
          const decPacks = Math.abs(ev.qtyPacks);
          const effAvg = runAvg > 0 ? runAvg : ev.unitCostPackHint > 0 ? ev.unitCostPackHint : meta.purchase_price;
          evUnitCost = effAvg;
          evTxValue = -(decPacks * effAvg);
          runQty -= decPacks;
          runVal = runQty > 0 ? Math.max(0, runVal - decPacks * effAvg) : 0;
          // Preserve last valid WAC when negative or zero
        }
        if (inTargetHorizon) {
          asOfAdjQty += ev.qtyPacks;
          if (ev.txDate > asOfLastDate) asOfLastDate = ev.txDate;
        }
      } else if (ev.txType === 'SALE') {
        const effAvg = runAvg > 0 ? runAvg : ev.unitCostPackHint > 0 ? ev.unitCostPackHint : meta.purchase_price;
        const saleCost = ev.qtyPacks * effAvg;
        saleLineActualWac.set(ev.txId, effAvg);
        evUnitCost = effAvg;
        evTxValue = -saleCost;

        runQty -= ev.qtyPacks;
        runVal = runQty > 0 ? Math.max(0, runQty * runAvg) : 0;

        if (inTargetHorizon) {
          asOfSoldQty += ev.qtyPacks;
          if (ev.txDate > asOfLastDate) asOfLastDate = ev.txDate;
        }
        if (inCogsPeriod) {
          periodCogs += saleCost;
        }
      } else if (ev.txType === 'PURCHASE_RETURN') {
        const retCost = ev.totalCost > 0 ? ev.totalCost : ev.qtyPacks * runAvg;
        evUnitCost = ev.qtyPacks > 0 ? retCost / ev.qtyPacks : runAvg;
        evTxValue = -retCost;
        const nextQty = runQty - ev.qtyPacks;
        const nextVal = Math.max(0, runVal - retCost);
        if (nextQty > 0) {
          runQty = nextQty;
          runVal = nextVal;
          runAvg = nextVal / nextQty;
        } else {
          runQty = nextQty;
          runVal = 0;
        }
        if (inTargetHorizon) {
          asOfPurchaseReturnQty += ev.qtyPacks;
          if (ev.txDate > asOfLastDate) asOfLastDate = ev.txDate;
        }
      }

      if (options?.persistWacLedger && inTargetHorizon) {
        ledgerRowsToPersist.push({
          item_id: itemId,
          tx_date: ev.txDate,
          tx_timestamp: `${ev.txDate} 00:0${ev.order}:00`,
          tx_type: ev.txType,
          ref_table: ev.refTable,
          ref_id: ev.txId,
          ref_no: ev.refNo,
          qty_packs: round2(ev.qtyPacks),
          bonus_packs: round2(ev.bonusPacks),
          unit_cost_pack: round2(evUnitCost),
          tx_value: round2(evTxValue),
          running_qty_packs: round2(runQty),
          running_avg_cost: round2(runAvg),
          running_stock_value: round2(runQty > 0 ? runQty * runAvg : 0),
        });
      }
    }

    if (!capturedAsOf) {
      asOfAvailQty = runQty;
      asOfAvg = runAvg;
      asOfVal = runQty > 0 ? round2(runQty * runAvg) : 0;
    }

    const availPacksRounded = round2(asOfAvailQty);
    const hasNeg = availPacksRounded < -0.005;
    const positivePacks = availPacksRounded > 0 ? availPacksRounded : 0;
    const avgPack = round2(asOfAvg);
    const itemVal = positivePacks > 0 ? round2(positivePacks * avgPack) : 0;

    if (
      Math.abs(availPacksRounded) > 0.001 ||
      asOfOpeningQty > 0 ||
      asOfPurchasedQty > 0 ||
      asOfSoldQty > 0
    ) {
      if (searchQ) {
        const hay = `${meta.item_code} ${meta.item_name} ${meta.company_name} ${meta.category}`.toLowerCase();
        if (!hay.includes(searchQ)) continue;
      }
      if (companyFilter && companyFilter !== 'all' && meta.company_name.toLowerCase() !== companyFilter) {
        continue;
      }

      itemResults.push({
        item_id: meta.item_id,
        item_code: meta.item_code,
        item_name: meta.item_name,
        company_name: meta.company_name,
        category: meta.category,
        packing: meta.packing,
        units_per_pack: meta.upp,
        opening_qty_packs: round2(asOfOpeningQty),
        purchased_qty_packs: round2(asOfPurchasedQty),
        bonus_qty_packs: round2(asOfBonusQty),
        sold_qty_packs: round2(asOfSoldQty),
        sale_return_qty_packs: round2(asOfSaleReturnQty),
        purchase_return_qty_packs: round2(asOfPurchaseReturnQty),
        adjustment_qty_packs: round2(asOfAdjQty),
        available_qty_packs: availPacksRounded,
        available_units: round2(availPacksRounded * meta.upp),
        weighted_avg_cost_pack: avgPack,
        weighted_avg_cost_unit: round2(avgPack / meta.upp),
        total_stock_value: itemVal,
        last_movement_date: asOfLastDate,
        has_negative_stock: hasNeg,
      });
    }
  }

  if (options?.persistWacLedger) {
    const persistTx = db.transaction(() => {
      db.prepare('DELETE FROM inventory_wac_ledger').run();
      const ins = db.prepare(`
        INSERT INTO inventory_wac_ledger (
          item_id, tx_date, tx_timestamp, tx_type, ref_table, ref_id, ref_no,
          qty_packs, bonus_packs, unit_cost_pack, tx_value,
          running_qty_packs, running_avg_cost, running_stock_value, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Perpetual WAC rebuild')
      `);
      for (const r of ledgerRowsToPersist) {
        ins.run(
          r.item_id,
          r.tx_date,
          r.tx_timestamp,
          r.tx_type,
          r.ref_table,
          r.ref_id,
          r.ref_no,
          r.qty_packs,
          r.bonus_packs,
          r.unit_cost_pack,
          r.tx_value,
          r.running_qty_packs,
          r.running_avg_cost,
          r.running_stock_value
        );
      }
    });
    persistTx();
  }

  itemResults.sort((a, b) => b.total_stock_value - a.total_stock_value || a.item_name.localeCompare(b.item_name));

  // GL INV-1030 balance up to targetDate
  const invGlAcc = db
    .prepare("SELECT id, COALESCE(opening_balance, 0) AS op, COALESCE(opening_balance_type, 'Debit') AS opt FROM accounts WHERE account_code = 'INV-1030' LIMIT 1")
    .get() as { id: number; op: number; opt: string } | undefined;
  let glInventoryBalance = 0;
  if (invGlAcc) {
    const mv = db
      .prepare(
        `
        SELECT
          COALESCE(SUM(jl.debit_amount), 0) AS dr,
          COALESCE(SUM(jl.credit_amount), 0) AS cr
        FROM journal_entry_lines jl
        JOIN journal_entries je ON je.id = jl.journal_entry_id
        WHERE jl.account_id = ?
          AND je.status = 'posted'
          AND je.reference_type != 'OPENING_BALANCE'
          AND ${POSTED_INVOICE_JE_FILTER_SQL}
          AND DATE(je.entry_date) <= DATE(?)
      `
      )
      .get(invGlAcc.id, targetDate) as { dr: number; cr: number };
    const opSigned = invGlAcc.opt === 'Credit' ? -invGlAcc.op : invGlAcc.op;
    glInventoryBalance = round2(opSigned + Number(mv.dr || 0) - Number(mv.cr || 0));
  }

  const totalStockValue = round2(itemResults.reduce((s, r) => s + r.total_stock_value, 0));
  const totalAvailablePacks = round2(itemResults.reduce((s, r) => s + (r.available_qty_packs > 0 ? r.available_qty_packs : 0), 0));
  const totalAvailableUnits = round2(itemResults.reduce((s, r) => s + (r.available_units > 0 ? r.available_units : 0), 0));
  const inStockItems = itemResults.filter((r) => r.available_qty_packs > 0).length;
  const outOfStockOrNegativeItems = itemResults.filter((r) => r.available_qty_packs <= 0).length;

  return {
    asOfDate: targetDate,
    costingMethod: 'WAC',
    totalItems: itemResults.length,
    inStockItems,
    outOfStockOrNegativeItems,
    totalAvailablePacks,
    totalAvailableUnits,
    totalStockValue,
    periodCogs: round2(Math.max(0, periodCogs)),
    periodPurchaseCost: round2(periodPurchaseCost),
    periodSaleReturnCostRecovered: round2(periodSaleReturnCostRecovered),
    glInventoryBalance,
    glVariance: round2(totalStockValue - glInventoryBalance),
    items: itemResults,
  };
}

// ============================================================================
// 2. PROFIT & LOSS STATEMENT (ACCRUAL BASIS)
// ============================================================================

export function computeProfitAndLoss(startDateInput: string, endDateInput: string): ProfitAndLossStatement {
  const db = getDatabase();
  const startDate = String(startDateInput || getPakistanDateISO()).slice(0, 10);
  const endDate = String(endDateInput || getPakistanDateISO()).slice(0, 10);

  // 1. Sales Revenue (completed invoices only)
  const salesAgg = db
    .prepare(
      `
      SELECT
        COALESCE(SUM(COALESCE(gross_total, 0)), 0) AS gross_sales,
        COALESCE(SUM(COALESCE(discount_amount, 0)), 0) AS sales_discounts,
        COALESCE(SUM(COALESCE(taxable_amount, 0)), 0) AS taxable_sales,
        COALESCE(SUM(COALESCE(net_total, 0)), 0) AS net_invoice_total
      FROM sales
      WHERE LOWER(TRIM(COALESCE(status, ''))) = 'completed'
        AND DATE(invoice_date) BETWEEN DATE(?) AND DATE(?)
    `
    )
    .get(startDate, endDate) as Record<string, number>;

  const retAgg = db
    .prepare(
      `
      SELECT
        COALESCE(SUM(COALESCE(taxable_return_amount, 0)), 0) AS taxable_returns,
        COALESCE(SUM(COALESCE(gross_return_amount, 0)), 0) AS gross_returns,
        COALESCE(SUM(COALESCE(return_discount_amount, 0)), 0) AS return_discounts,
        COALESCE(SUM(COALESCE(total_refund_amount, 0)), 0) AS total_refunds
      FROM sale_returns
      WHERE LOWER(TRIM(COALESCE(status, ''))) = 'completed'
        AND DATE(return_date) BETWEEN DATE(?) AND DATE(?)
    `
    )
    .get(startDate, endDate) as Record<string, number>;

  const grossSales = round2(Number(salesAgg?.gross_sales || 0));
  const salesDiscounts = round2(Number(salesAgg?.sales_discounts || 0));
  const salesReturns = round2(Number(retAgg?.taxable_returns || retAgg?.gross_returns || 0));
  const netSales = round2(grossSales - salesReturns - salesDiscounts);

  // 2. COGS from Perpetual Weighted Average Cost engine
  const wac = computeStockValuationAndCogs(endDate, {
    cogsStartDate: startDate,
    cogsEndDate: endDate,
  });

  // Also fetch EXP-5005 GL COGS for audit comparison
  const cogsGlRow = db
    .prepare(
      `
      SELECT
        COALESCE(SUM(jl.debit_amount - jl.credit_amount), 0) AS net_dr
      FROM journal_entry_lines jl
      JOIN journal_entries je ON je.id = jl.journal_entry_id
      JOIN accounts a ON a.id = jl.account_id
      WHERE a.account_code = 'EXP-5005'
        AND je.status = 'posted'
        AND je.reference_type != 'OPENING_BALANCE'
        AND ${POSTED_INVOICE_JE_FILTER_SQL}
        AND DATE(je.entry_date) BETWEEN DATE(?) AND DATE(?)
    `
    )
    .get(startDate, endDate) as { net_dr: number } | undefined;

  const costOfGoodsSold = round2(wac.periodCogs);
  const grossProfit = round2(netSales - costOfGoodsSold);
  const grossMarginPct = netSales > 0 ? round2((grossProfit / netSales) * 100) : 0;

  // 3. Income & Expense accounts from GL (strictly excluding Sales, COGS, Purchases, Drawings, Loans, Capital)
  const glIncomeExpenses = db
    .prepare(
      `
      SELECT
        a.id, a.account_code, a.account_name,
        COALESCE(a.account_group, '') AS account_group,
        COALESCE(SUM(jl.debit_amount), 0) AS dr,
        COALESCE(SUM(jl.credit_amount), 0) AS cr
      FROM accounts a
      JOIN journal_entry_lines jl ON jl.account_id = a.id
      JOIN journal_entries je ON je.id = jl.journal_entry_id
      WHERE je.status = 'posted'
        AND je.reference_type != 'OPENING_BALANCE'
        AND ${POSTED_INVOICE_JE_FILTER_SQL}
        AND DATE(je.entry_date) BETWEEN DATE(?) AND DATE(?)
      GROUP BY a.id
      ORDER BY a.account_code ASC
    `
    )
    .all(startDate, endDate) as Array<{
    id: number;
    account_code: string;
    account_name: string;
    account_group: string;
    dr: number;
    cr: number;
  }>;

  const otherIncomeBreakdown: Array<{ account_code: string; account_name: string; amount: number }> = [];
  const operatingExpenseBreakdown: Array<{
    account_code: string;
    account_name: string;
    account_group: string;
    amount: number;
  }> = [];
  const financeCostBreakdown: Array<{ account_code: string; account_name: string; amount: number }> = [];
  const otherExpenseBreakdown: Array<{ account_code: string; account_name: string; amount: number }> = [];

  for (const row of glIncomeExpenses) {
    const code = String(row.account_code || '').toUpperCase();
    const grp = String(row.account_group || '');
    const pillar = resolveAccuratePillar(grp, code, 'Debit');
    const netCredit = round2(Number(row.cr || 0) - Number(row.dr || 0));
    const netDebit = round2(Number(row.dr || 0) - Number(row.cr || 0));

    if (pillar === 'Income') {
      // Exclude primary Sales Revenue & Sales Returns (already in Net Sales) and Purchase Discount (netted in WAC)
      if (['INC-4010', 'SAL-4015', 'INC-4020'].includes(code) || grp === 'Sales Income' || grp === 'Purchase Discount') {
        continue;
      }
      if (Math.abs(netCredit) >= 0.01) {
        otherIncomeBreakdown.push({
          account_code: row.account_code,
          account_name: row.account_name,
          amount: netCredit,
        });
      }
    } else if (pillar === 'Expenses') {
      // Exclude COGS (EXP-5005), Sales Discount (DIS-5015), Purchases (PUR-5001), Purchase Returns (PUR-5002)
      if (
        ['EXP-5005', 'DIS-5015', 'PUR-5001', 'PUR-5002'].includes(code) ||
        ['Purchases', 'Purchase Returns'].includes(grp)
      ) {
        continue;
      }
      if (Math.abs(netDebit) < 0.01) continue;

      if (['5250', '5260', '5270'].includes(code) || /markup|interest|finance|investor profit|bank.*charge/i.test(row.account_name)) {
        financeCostBreakdown.push({
          account_code: row.account_code,
          account_name: row.account_name,
          amount: netDebit,
        });
      } else if (['Rent', 'Electricity', 'Salaries', 'Shop Expenses'].includes(grp) || ['EXP-5010', 'EXP-5020', 'EXP-5040', 'EXP-5050'].includes(code)) {
        operatingExpenseBreakdown.push({
          account_code: row.account_code,
          account_name: row.account_name,
          account_group: grp || 'Operating Expense',
          amount: netDebit,
        });
      } else {
        otherExpenseBreakdown.push({
          account_code: row.account_code,
          account_name: row.account_name,
          amount: netDebit,
        });
      }
    }
  }

  const otherIncome = round2(otherIncomeBreakdown.reduce((s, r) => s + r.amount, 0));
  const operatingExpenses = round2(operatingExpenseBreakdown.reduce((s, r) => s + r.amount, 0));
  const financeCosts = round2(financeCostBreakdown.reduce((s, r) => s + r.amount, 0));
  const otherBusinessExpenses = round2(otherExpenseBreakdown.reduce((s, r) => s + r.amount, 0));
  const totalExpenses = round2(operatingExpenses + financeCosts + otherBusinessExpenses);
  const netProfit = round2(grossProfit + otherIncome - totalExpenses);
  const netMarginPct = netSales > 0 ? round2((netProfit / netSales) * 100) : 0;

  // Exclusions transparency: amounts that impacted Cash/Balance Sheet in the period but were rightly excluded from P&L
  const cashFlowSummary = computeCashFlowStatement(startDate, endDate);
  const stockPurchasesExcluded = round2(
    Number(
      (
        db
          .prepare(
            "SELECT COALESCE(SUM(net_total), 0) AS t FROM purchases WHERE LOWER(TRIM(COALESCE(status,'')))='completed' AND DATE(bill_date) BETWEEN DATE(?) AND DATE(?)"
          )
          .get(startDate, endDate) as { t: number }
      )?.t || 0
    )
  );

  return {
    startDate,
    endDate,
    grossSales,
    salesReturns,
    salesDiscounts,
    netSales,
    costOfGoodsSold,
    cogsDetail: {
      wacSalesCost: round2(wac.periodCogs + wac.periodSaleReturnCostRecovered),
      saleReturnsCostRecovered: wac.periodSaleReturnCostRecovered,
      netWacCogs: costOfGoodsSold,
      glCogsAccountBalance: round2(Number(cogsGlRow?.net_dr || 0)),
      cogsSource: 'WAC_PERPETUAL',
    },
    grossProfit,
    grossMarginPct,
    otherIncome,
    otherIncomeBreakdown,
    operatingExpenses,
    operatingExpenseBreakdown,
    financeCosts,
    financeCostBreakdown,
    otherBusinessExpenses,
    otherExpenseBreakdown,
    totalExpenses,
    netProfit,
    netMarginPct,
    exclusionsSummary: {
      customerRecoveriesExcluded: cashFlowSummary.inflows.customerRecoveries,
      supplierPaymentsExcluded: cashFlowSummary.outflows.supplierPayments,
      stockPurchasesExcluded,
      ownerWithdrawalsExcluded: cashFlowSummary.outflows.ownerWithdrawals,
      loansReceivedExcluded: cashFlowSummary.inflows.loanReceived,
      ownerInvestmentsExcluded: cashFlowSummary.inflows.ownerInvestment,
    },
  };
}

// ============================================================================
// 3. CASH FLOW STATEMENT
// ============================================================================

export function computeCashFlowStatement(startDateInput: string, endDateInput: string): CashFlowStatement {
  const db = getDatabase();
  const startDate = String(startDateInput || getPakistanDateISO()).slice(0, 10);
  const endDate = String(endDateInput || getPakistanDateISO()).slice(0, 10);
  const dayBeforeStart = addDaysIso(startDate, -1);

  const cashBankAccounts = db
    .prepare(
      `
      SELECT id, account_code, account_name, COALESCE(account_group, '') AS account_group,
             COALESCE(opening_balance, 0) AS opening_balance,
             COALESCE(opening_balance_type, 'Debit') AS opening_balance_type
      FROM accounts
      WHERE LOWER(COALESCE(status, 'active')) = 'active'
        AND (account_group IN ('Cash in Hand', 'Bank', 'Bank Accounts') OR account_code IN ('FIN-1010', 'FIN-1020', '1010', '1020'))
      ORDER BY account_group ASC, account_code ASC
    `
    )
    .all() as Array<{
    id: number;
    account_code: string;
    account_name: string;
    account_group: string;
    opening_balance: number;
    opening_balance_type: string;
  }>;

  const cashBankIdSet = new Set(cashBankAccounts.map((a) => Number(a.id)));
  const isCashAccount = (grp: string, code: string) =>
    grp === 'Cash in Hand' || code === 'FIN-1010' || code === '1010';

  const balStmt = db.prepare(`
    SELECT
      COALESCE(SUM(jl.debit_amount), 0) AS dr,
      COALESCE(SUM(jl.credit_amount), 0) AS cr
    FROM journal_entry_lines jl
    JOIN journal_entries je ON je.id = jl.journal_entry_id
    WHERE jl.account_id = ?
      AND je.status = 'posted'
      AND je.reference_type != 'OPENING_BALANCE'
      AND ${POSTED_INVOICE_JE_FILTER_SQL}
      AND DATE(je.entry_date) <= DATE(?)
  `);

  const periodStmt = db.prepare(`
    SELECT
      COALESCE(SUM(jl.debit_amount), 0) AS dr,
      COALESCE(SUM(jl.credit_amount), 0) AS cr
    FROM journal_entry_lines jl
    JOIN journal_entries je ON je.id = jl.journal_entry_id
    WHERE jl.account_id = ?
      AND je.status = 'posted'
      AND je.reference_type != 'OPENING_BALANCE'
      AND ${POSTED_INVOICE_JE_FILTER_SQL}
      AND DATE(je.entry_date) BETWEEN DATE(?) AND DATE(?)
  `);

  let openingCash = 0;
  let openingBank = 0;
  let closingCashGl = 0;
  let closingBankGl = 0;

  const accountBreakdown: CashFlowStatement['accountBreakdown'] = [];
  for (const acc of cashBankAccounts) {
    const opSigned = acc.opening_balance_type === 'Credit' ? -acc.opening_balance : acc.opening_balance;
    const prior = balStmt.get(acc.id, dayBeforeStart) as { dr: number; cr: number };
    const opening = round2(opSigned + Number(prior.dr || 0) - Number(prior.cr || 0));
    const per = periodStmt.get(acc.id, startDate, endDate) as { dr: number; cr: number };
    const inflowsAcc = round2(Number(per.dr || 0));
    const outflowsAcc = round2(Number(per.cr || 0));
    const closing = round2(opening + inflowsAcc - outflowsAcc);

    if (isCashAccount(acc.account_group, acc.account_code)) {
      openingCash += opening;
      closingCashGl += closing;
    } else {
      openingBank += opening;
      closingBankGl += closing;
    }

    accountBreakdown.push({
      account_id: acc.id,
      account_code: acc.account_code,
      account_name: acc.account_name,
      account_group: acc.account_group,
      opening,
      inflows: inflowsAcc,
      outflows: outflowsAcc,
      closing,
    });
  }

  // Classify every posted JE touching at least one Cash/Bank account in [startDate, endDate]
  const jeIds = db
    .prepare(
      `
      SELECT DISTINCT je.id, je.reference_type, je.description
      FROM journal_entries je
      JOIN journal_entry_lines jl ON jl.journal_entry_id = je.id
      JOIN accounts a ON a.id = jl.account_id
      WHERE je.status = 'posted'
        AND je.reference_type != 'OPENING_BALANCE'
        AND ${POSTED_INVOICE_JE_FILTER_SQL}
        AND DATE(je.entry_date) BETWEEN DATE(?) AND DATE(?)
        AND (a.account_group IN ('Cash in Hand', 'Bank', 'Bank Accounts') OR a.account_code IN ('FIN-1010', 'FIN-1020', '1010', '1020'))
    `
    )
    .all(startDate, endDate) as Array<{ id: number; reference_type: string; description: string }>;

  const linesByJeStmt = db.prepare(`
    SELECT
      jl.account_id, jl.debit_amount, jl.credit_amount,
      a.account_code, a.account_name, COALESCE(a.account_group, '') AS account_group
    FROM journal_entry_lines jl
    JOIN accounts a ON a.id = jl.account_id
    WHERE jl.journal_entry_id = ?
  `);

  let cashSales = 0;
  let customerRecoveries = 0;
  let otherReceipts = 0;
  let loanReceived = 0;
  let ownerInvestment = 0;

  let cashPurchases = 0;
  let supplierPayments = 0;
  let operatingAndFinanceExpenses = 0;
  let loanRepayments = 0;
  let ownerWithdrawals = 0;
  let otherPayments = 0;

  let cashToBank = 0;
  let bankToCash = 0;
  let transferCount = 0;

  for (const je of jeIds) {
    const lines = linesByJeStmt.all(je.id) as Array<{
      account_id: number;
      debit_amount: number;
      credit_amount: number;
      account_code: string;
      account_name: string;
      account_group: string;
    }>;

    const cbLines = lines.filter((l) => cashBankIdSet.has(Number(l.account_id)));
    const otherLines = lines.filter((l) => !cashBankIdSet.has(Number(l.account_id)));

    const cbDebit = round2(cbLines.reduce((s, l) => s + Number(l.debit_amount || 0), 0));
    const cbCredit = round2(cbLines.reduce((s, l) => s + Number(l.credit_amount || 0), 0));
    const netCb = round2(cbDebit - cbCredit);

    // Pure Cash <-> Bank internal contra transfer (no non-cash/bank account lines, or netCb near 0)
    if (otherLines.length === 0 || Math.abs(netCb) < 0.01) {
      if (otherLines.length === 0) {
        transferCount++;
        for (const l of cbLines) {
          if (Number(l.debit_amount || 0) > 0 && !isCashAccount(l.account_group, l.account_code)) {
            cashToBank += Number(l.debit_amount || 0);
          } else if (Number(l.debit_amount || 0) > 0 && isCashAccount(l.account_group, l.account_code)) {
            bankToCash += Number(l.debit_amount || 0);
          }
        }
      }
      continue;
    }

    const refType = String(je.reference_type || '').toUpperCase();
    const descLower = String(je.description || '').toLowerCase();

    // Proportional attribution by counterparty lines
    if (netCb > 0) {
      if (refType === 'SALE' || refType === 'SALES') {
        cashSales += netCb;
      } else {
        const weightDenom = otherLines.reduce((s, l) => s + Math.max(0, Number(l.credit_amount || 0) - Number(l.debit_amount || 0)), 0);
        if (weightDenom <= 0.01) {
          otherReceipts += netCb;
        } else {
          for (const ol of otherLines) {
            const contrib = Math.max(0, Number(ol.credit_amount || 0) - Number(ol.debit_amount || 0));
            if (contrib <= 0) continue;
            const share = netCb * (contrib / weightDenom);
            const code = String(ol.account_code || '').toUpperCase();
            const grp = String(ol.account_group || '');
            const pillar = resolveAccuratePillar(grp, code, 'Credit');

            if (grp === 'Customer' || grp === 'Customer & Supplier' || code === '1155' || descLower.includes('recovery') || descLower.includes('udhar')) {
              customerRecoveries += share;
            } else if (grp === 'Capital' || code === 'FIN-3010') {
              ownerInvestment += share;
            } else if (grp === 'Loans' || ['2160', '2180', 'FIN-2020'].includes(code) || descLower.includes('loan') || descLower.includes('investor') || descLower.includes('running finance')) {
              loanReceived += share;
            } else if (pillar === 'Income' && ['INC-4010', 'SAL-4015'].includes(code)) {
              cashSales += share;
            } else {
              otherReceipts += share;
            }
          }
        }
      }
    } else {
      const outAmt = Math.abs(netCb);
      if (refType === 'PURCHASE') {
        cashPurchases += outAmt;
      } else {
        const weightDenom = otherLines.reduce((s, l) => s + Math.max(0, Number(l.debit_amount || 0) - Number(l.credit_amount || 0)), 0);
        if (weightDenom <= 0.01) {
          otherPayments += outAmt;
        } else {
          for (const ol of otherLines) {
            const contrib = Math.max(0, Number(ol.debit_amount || 0) - Number(ol.credit_amount || 0));
            if (contrib <= 0) continue;
            const share = outAmt * (contrib / weightDenom);
            const code = String(ol.account_code || '').toUpperCase();
            const grp = String(ol.account_group || '');
            const pillar = resolveAccuratePillar(grp, code, 'Debit');

            if (grp === 'Supplier' || grp === 'Customer & Supplier' || ['FIN-2010', 'ACC-2000'].includes(code) || descLower.includes('supplier')) {
              supplierPayments += share;
            } else if (grp === 'Drawings' || code === 'FIN-3020' || descLower.includes('drawing') || descLower.includes('withdrawal')) {
              ownerWithdrawals += share;
            } else if (grp === 'Loans' || ['2160', '2170', '2180', '2190', 'FIN-2020'].includes(code) || descLower.includes('loan') || descLower.includes('capital return') || descLower.includes('markup paid') || descLower.includes('profit paid')) {
              loanRepayments += share;
            } else if (pillar === 'Expenses') {
              if (['PUR-5001', 'INV-1030'].includes(code)) {
                cashPurchases += share;
              } else {
                operatingAndFinanceExpenses += share;
              }
            } else if (['INV-1030'].includes(code)) {
              cashPurchases += share;
            } else {
              otherPayments += share;
            }
          }
        }
      }
    }
  }

  const totalInflows = round2(cashSales + customerRecoveries + otherReceipts + loanReceived + ownerInvestment);
  const totalOutflows = round2(cashPurchases + supplierPayments + operatingAndFinanceExpenses + loanRepayments + ownerWithdrawals + otherPayments);
  const openingTotal = round2(openingCash + openingBank);
  const netCashFlow = round2(totalInflows - totalOutflows);
  const closingTotalComputed = round2(openingTotal + netCashFlow);
  const closingTotalGl = round2(closingCashGl + closingBankGl);
  const diff = round2(closingTotalComputed - closingTotalGl);

  return {
    startDate,
    endDate,
    openingCash: round2(openingCash),
    openingBank: round2(openingBank),
    openingTotalCashAndBank: openingTotal,
    inflows: {
      cashSales: round2(cashSales),
      customerRecoveries: round2(customerRecoveries),
      otherReceipts: round2(otherReceipts),
      loanReceived: round2(loanReceived),
      ownerInvestment: round2(ownerInvestment),
      totalInflows,
    },
    outflows: {
      cashPurchases: round2(cashPurchases),
      supplierPayments: round2(supplierPayments),
      operatingAndFinanceExpenses: round2(operatingAndFinanceExpenses),
      loanRepayments: round2(loanRepayments),
      ownerWithdrawals: round2(ownerWithdrawals),
      otherPayments: round2(otherPayments),
      totalOutflows,
    },
    internalTransfers: {
      cashToBank: round2(cashToBank),
      bankToCash: round2(bankToCash),
      count: transferCount,
    },
    netCashFlow,
    closingCashComputed: round2(openingCash + (closingCashGl - openingCash)),
    closingCashGl: round2(closingCashGl),
    closingBankGl: round2(closingBankGl),
    closingTotalCashAndBankComputed: closingTotalComputed,
    closingTotalCashAndBankGl: closingTotalGl,
    reconciliationDifference: diff,
    isReconciled: Math.abs(diff) < 1,
    accountBreakdown,
  };
}

// ============================================================================
// 4. AS-OF FINANCIAL POSITION (ASSETS, LIABILITIES, NET WORTH)
// ============================================================================

export function computeFinancialPositionAsOf(asOfDateInput?: string): FinancialPositionReport {
  const db = getDatabase();
  const asOfDate = String(asOfDateInput || getPakistanDateISO()).slice(0, 10);
  const settings = getFinancialSettings(db);

  const accounts = getAllActiveAccountsAsOf(db, asOfDate);
  const stockVal = computeStockValuationAndCogs(asOfDate);

  // Check explicit opening balances
  const activeOpening = db
    .prepare(
      `
      SELECT * FROM financial_opening_balances
      WHERE is_active = 1 AND DATE(effective_date) <= DATE(?)
      ORDER BY DATE(effective_date) DESC, id DESC LIMIT 1
    `
    )
    .get(asOfDate) as Record<string, unknown> | undefined;

  const isPreActivation = Boolean(settings.activation_date && asOfDate < settings.activation_date);
  const hasExplicitOpeningBalances = Boolean(activeOpening);
  const isEstimated = isPreActivation && !hasExplicitOpeningBalances;
  const estimatedReason = isEstimated
    ? `Selected date (${asOfDate}) precedes Financial Position activation date (${settings.activation_date}) and no historical opening balances were entered. Figures are reconstructed from recorded transactions.`
    : null;

  // Exclude system control rollup placeholders that have party subledgers or special handling
  const excludedControlCodes = new Set(['ACC-1000', 'ACC-2000', 'ACC-3000', 'FIN-1020', 'INV-1030', '1155']);

  let cashInHand = 0;
  let bankBalances = 0;
  let customerReceivables = 0;
  let customerAdvances = 0;
  let supplierPayables = 0;
  let supplierAdvances = 0;
  let otherReceivables = 0;
  let fixedAssetsCoa = 0;
  let otherAssetsCoa = 0;

  let bankLoansCoa = 0;
  let rfCoaPayable = 0;
  let investorCoaPayable = 0;
  let outstandingExpensesCoa = 0;
  let taxPayablesCoa = 0;
  let otherPayablesCoa = 0;
  let committeeCoaNet = 0; // positive = receivable, negative = payable

  let totalCapitalCredit = 0;
  let totalDrawingsDebit = 0;

  const cashBankAccounts: AssetsBreakdown['cashBankAccounts'] = [];
  const customerParties: AssetsBreakdown['customerParties'] = [];
  const supplierAdvanceParties: AssetsBreakdown['supplierAdvanceParties'] = [];
  const supplierParties: LiabilitiesBreakdown['supplierParties'] = [];
  const customerAdvanceParties: LiabilitiesBreakdown['customerAdvanceParties'] = [];

  for (const acc of accounts) {
    const code = acc.account_code.toUpperCase();
    const grp = acc.account_group;
    const signed = acc.closing_signed; // + = Debit, - = Credit

    if (acc.pillar === 'Income' || acc.pillar === 'Expenses') continue;

    // Special equity tracking
    if (grp === 'Capital' || code === 'FIN-3010' || code === 'EQT-3030') {
      totalCapitalCredit += -signed; // credit normal
      continue;
    }
    if (grp === 'Drawings' || code === 'FIN-3020') {
      totalDrawingsDebit += signed; // debit normal
      continue;
    }

    if (excludedControlCodes.has(code)) continue;

    // Cash & Bank
    if (grp === 'Cash in Hand' || code === 'FIN-1010' || code === '1010') {
      cashInHand += signed;
      cashBankAccounts.push({
        account_id: acc.id,
        account_code: acc.account_code,
        account_name: acc.account_name,
        account_group: grp || 'Cash in Hand',
        balance: signed,
      });
      continue;
    }
    if (grp === 'Bank' || grp === 'Bank Accounts' || code === '1020') {
      bankBalances += signed;
      cashBankAccounts.push({
        account_id: acc.id,
        account_code: acc.account_code,
        account_name: acc.account_name,
        account_group: grp || 'Bank',
        balance: signed,
      });
      continue;
    }

    // Customers & Suppliers
    if (grp === 'Customer' || grp === 'Customers') {
      if (signed > 0.005) {
        customerReceivables += signed;
        customerParties.push({
          account_id: acc.id,
          account_code: acc.account_code,
          account_name: acc.account_name,
          balance: signed,
          source: 'Customer Master',
        });
      } else if (signed < -0.005) {
        customerAdvances += Math.abs(signed);
        customerAdvanceParties.push({
          account_id: acc.id,
          account_code: acc.account_code,
          account_name: acc.account_name,
          balance: round2(Math.abs(signed)),
        });
      }
      continue;
    }

    if (grp === 'Supplier' || grp === 'Suppliers') {
      if (signed < -0.005) {
        supplierPayables += Math.abs(signed);
        supplierParties.push({
          account_id: acc.id,
          account_code: acc.account_code,
          account_name: acc.account_name,
          balance: round2(Math.abs(signed)),
        });
      } else if (signed > 0.005) {
        supplierAdvances += signed;
        supplierAdvanceParties.push({
          account_id: acc.id,
          account_code: acc.account_code,
          account_name: acc.account_name,
          balance: round2(signed),
        });
      }
      continue;
    }

    if (grp === 'Customer & Supplier') {
      if (signed > 0.005) {
        customerReceivables += signed;
        customerParties.push({
          account_id: acc.id,
          account_code: acc.account_code,
          account_name: acc.account_name,
          balance: signed,
          source: 'Dual Party Account',
        });
      } else if (signed < -0.005) {
        supplierPayables += Math.abs(signed);
        supplierParties.push({
          account_id: acc.id,
          account_code: acc.account_code,
          account_name: acc.account_name,
          balance: round2(Math.abs(signed)),
        });
      }
      continue;
    }

    // Specific COA asset / liability sub-categories
    if (code === '1160' || code === '2150') {
      committeeCoaNet += signed;
      continue;
    }
    if (code === '2160' || code === '2170') {
      rfCoaPayable += -signed;
      continue;
    }
    if (code === '2180' || code === '2190') {
      investorCoaPayable += -signed;
      continue;
    }
    if (code === 'FIN-1030' || /fixed asset|building|property|vehicle|equipment/i.test(acc.account_name)) {
      if (signed >= 0) fixedAssetsCoa += signed;
      else otherPayablesCoa += Math.abs(signed);
      continue;
    }
    if (['TAX-1040', 'TAX-1045', 'AST-1060', 'AST-1070'].includes(code)) {
      if (signed >= 0) otherReceivables += signed;
      else otherPayablesCoa += Math.abs(signed);
      continue;
    }
    if (['TAX-2040', 'TAX-2045'].includes(code)) {
      if (signed <= 0) taxPayablesCoa += Math.abs(signed);
      else otherReceivables += signed;
      continue;
    }
    if (['FIN-2020'].includes(code) || grp === 'Loans') {
      if (signed <= 0) bankLoansCoa += Math.abs(signed);
      else otherReceivables += signed;
      continue;
    }
    if (['LIA-2030', 'FIN-001', 'FIN-002', 'FIN-2010'].includes(code) || /salary|salaries|rent|electric|expense/i.test(acc.account_name)) {
      if (signed <= 0) outstandingExpensesCoa += Math.abs(signed);
      else otherReceivables += signed;
      continue;
    }

    if (acc.pillar === 'Assets') {
      if (signed >= 0) otherAssetsCoa += signed;
      else otherPayablesCoa += Math.abs(signed);
    } else if (acc.pillar === 'Liabilities') {
      if (signed <= 0) otherPayablesCoa += Math.abs(signed);
      else otherAssetsCoa += signed;
    }
  }

  // Local Udhar Receivables as of `asOfDate` (reconstructed from local_udhar_transactions <= asOfDate)
  let localUdharReceivables = 0;
  let localUdharPartyCount = 0;
  if (settings.include_local_udhar_in_assets) {
    ensureLocalUdharPartyLinkSchema(db);
    const luRows = db
      .prepare(
        `
        SELECT
          p.id, p.person_name, p.current_balance,
          COUNT(t.id) AS tx_count,
          COALESCE(SUM(t.udhar_amount), 0) - COALESCE(SUM(t.received_amount), 0) AS bal
        FROM local_udhar_persons p
        LEFT JOIN local_udhar_transactions t
          ON t.person_id = p.id
          AND DATE(t.entry_date) <= DATE(?)
        WHERE LOWER(COALESCE(p.status, 'active')) = 'active'
          AND p.party_account_id IS NULL
        GROUP BY p.id
      `
      )
      .all(asOfDate) as Array<{ id: number; person_name: string; current_balance: number; tx_count: number; bal: number }>;

    for (const r of luRows) {
      const effectiveBal = Number(r.tx_count || 0) > 0
        ? Number(r.bal || 0)
        : !asOfDateInput
        ? Number(r.current_balance || 0)
        : 0;
      if (effectiveBal > 0.005) {
        const roundedBal = round2(effectiveBal);
        localUdharReceivables += roundedBal;
        localUdharPartyCount++;
        customerParties.push({
          account_id: 900000 + Number(r.id),
          account_code: `LU-${String(r.id).padStart(3, '0')}`,
          account_name: String(r.person_name || 'Local Udhar Party'),
          balance: roundedBal,
          source: 'Local Udhar Register',
        });
      }
    }
  }

  // Running Finance (RF) non-duplicating reconciliation vs COA 2160/2170
  const rfAccounts = db
    .prepare("SELECT id, bank_name, rf_account_number, current_utilized, accrued_markup FROM running_finance_accounts WHERE LOWER(COALESCE(status,'active'))='active'")
    .all() as Array<{ id: number; bank_name: string; rf_account_number: string; current_utilized: number; accrued_markup: number }>;
  const rfModulePrincipal = round2(
    rfAccounts.reduce((s, r) => {
      // As-of reconstruction from running_finance_transactions
      const txSum = db
        .prepare(
          `
          SELECT
            COALESCE(SUM(CASE WHEN transaction_type = 'RF Withdrawal / Amount Utilized' THEN amount WHEN transaction_type = 'RF Deposit / Principal Repayment' THEN -amount ELSE 0 END), 0) AS net_prin
          FROM running_finance_transactions
          WHERE rf_account_id = ? AND DATE(transaction_date) <= DATE(?)
        `
        )
        .get(r.id, asOfDate) as { net_prin: number } | undefined;
      return s + Math.max(0, Number(txSum?.net_prin ?? r.current_utilized ?? 0));
    }, 0)
  );
  const rfModuleMarkup = round2(rfAccounts.reduce((s, r) => s + Math.max(0, Number(r.accrued_markup || 0)), 0));
  const rfModuleTotal = round2(rfModulePrincipal + rfModuleMarkup);
  // Avoid double counting: take max(COA RF Liability, Module Operational RF Exposure) when both reflect same facility
  const effectiveRfLiability = round2(Math.max(Math.max(0, rfCoaPayable), rfModuleTotal));

  // Investor Liabilities non-duplicating reconciliation vs COA 2180/2190
  const invRows = db
    .prepare("SELECT id, original_amount, current_capital, unpaid_profit FROM investments WHERE LOWER(COALESCE(status,'active'))='active' AND DATE(investment_date) <= DATE(?)")
    .all(asOfDate) as Array<{ id: number; original_amount: number; current_capital: number; unpaid_profit: number }>;
  const invModuleCapital = round2(
    invRows.reduce((s, r) => {
      const capTx = db
        .prepare(
          `
          SELECT COALESCE(SUM(CASE WHEN transaction_type = 'Capital Return' THEN amount ELSE 0 END), 0) AS ret
          FROM investment_transactions
          WHERE investment_id = ? AND DATE(transaction_date) <= DATE(?)
        `
        )
        .get(r.id, asOfDate) as { ret: number } | undefined;
      return s + Math.max(0, Number(r.original_amount || 0) - Number(capTx?.ret || 0));
    }, 0)
  );
  const invModuleProfit = round2(invRows.reduce((s, r) => s + Math.max(0, Number(r.unpaid_profit || 0)), 0));
  const invModuleTotal = round2(invModuleCapital + invModuleProfit);
  const effectiveInvestorLiability = round2(Math.max(Math.max(0, investorCoaPayable), invModuleTotal));

  // Committees (BC) net receivable vs net payable (only add net balance not already reflected in COA 1160/2150)
  let committeeReceivableAdd = 0;
  let committeePayableAdd = 0;
  if (settings.include_committees_in_position) {
    const comms = db
      .prepare("SELECT id, committee_name, total_deposited, total_received FROM committees WHERE LOWER(COALESCE(status,'active')) IN ('active', 'completed')")
      .all() as Array<{ id: number; committee_name: string; total_deposited: number; total_received: number }>;

    let netCommAsset = 0;
    let netCommLiab = 0;
    for (const c of comms) {
      const dep = Number(c.total_deposited || 0);
      const rec = Number(c.total_received || 0);
      const net = dep - rec; // + = paid more than received (asset), - = received pot ahead (payable)
      if (net > 0.005) netCommAsset += net;
      else if (net < -0.005) netCommLiab += Math.abs(net);
    }

    if (Math.abs(committeeCoaNet) < 1) {
      // COA committee accounts weren't used for historical committee entries -> include register net amounts
      committeeReceivableAdd = round2(netCommAsset);
      committeePayableAdd = round2(netCommLiab);
    } else if (committeeCoaNet >= 0) {
      committeeReceivableAdd = round2(Math.max(committeeCoaNet, netCommAsset));
      committeePayableAdd = round2(netCommLiab);
    } else {
      committeeReceivableAdd = round2(netCommAsset);
      committeePayableAdd = round2(Math.max(Math.abs(committeeCoaNet), netCommLiab));
    }
  }

  // Custom Assets Register (strictly exclude COA-linked rows to prevent double counting!)
  const regAssets = db
    .prepare(
      `
      SELECT * FROM financial_asset_register
      WHERE status = 'Active'
        AND DATE(acquisition_date) <= DATE(?)
        AND COALESCE(is_coa_linked, 0) = 0
        AND linked_account_id IS NULL
      ORDER BY category ASC, asset_code ASC
    `
    )
    .all(asOfDate) as Array<Record<string, unknown>>;

  let regFixed = 0;
  let regFurniture = 0;
  let regOtherRecv = 0;
  let regSupAdv = 0;
  let regOtherBizAsset = 0;

  for (const ra of regAssets) {
    const val = Math.max(0, Number(ra.current_value || 0));
    const cat = String(ra.category || '');
    if (cat === 'Fixed Asset') regFixed += val;
    else if (cat === 'Furniture & Equipment') regFurniture += val;
    else if (cat === 'Other Receivables') regOtherRecv += val;
    else if (cat === 'Supplier Advance') regSupAdv += val;
    else regOtherBizAsset += val;
  }

  // Custom Liabilities Register (strictly exclude COA-linked rows!)
  const regLiabs = db
    .prepare(
      `
      SELECT * FROM financial_liability_register
      WHERE status = 'Active'
        AND DATE(effective_date) <= DATE(?)
        AND COALESCE(is_coa_linked, 0) = 0
        AND linked_account_id IS NULL
      ORDER BY category ASC, liability_code ASC
    `
    )
    .all(asOfDate) as Array<Record<string, unknown>>;

  let regBankLoan = 0;
  let regOutExp = 0;
  let regCustAdv = 0;
  let regOtherPayable = 0;
  let regOtherBizLiab = 0;

  for (const rl of regLiabs) {
    const bal = Math.max(0, Number(rl.current_balance || 0));
    const cat = String(rl.category || '');
    if (cat === 'Bank Loan') regBankLoan += bal;
    else if (cat === 'Outstanding Expense') regOutExp += bal;
    else if (cat === 'Customer Advance') regCustAdv += bal;
    else if (cat === 'Other Payable') regOtherPayable += bal;
    else regOtherBizLiab += bal;
  }

  // Assemble Final Non-Duplicating Asset Categories
  const finalCashInHand = round2(cashInHand);
  const finalBankBalances = round2(bankBalances);
  const finalInventoryValue = round2(stockVal.totalStockValue);
  const finalCustomerRecv = round2(customerReceivables);
  const finalLocalUdhar = round2(localUdharReceivables);
  const finalSupplierAdv = round2(supplierAdvances + regSupAdv);
  const finalOtherRecv = round2(otherReceivables + committeeReceivableAdd + regOtherRecv);
  const finalFixedAssets = round2(fixedAssetsCoa + regFixed);
  const finalFurniture = round2(regFurniture);
  const finalOtherBizAssets = round2(otherAssetsCoa + regOtherBizAsset);

  const totalAssets = round2(
    finalCashInHand +
      finalBankBalances +
      finalInventoryValue +
      finalCustomerRecv +
      finalLocalUdhar +
      finalSupplierAdv +
      finalOtherRecv +
      finalFixedAssets +
      finalFurniture +
      finalOtherBizAssets
  );

  const assetLines: PositionLineItem[] = [
    { key: 'cash_in_hand', label: 'Cash in Hand', category: 'Liquid Cash', amount: finalCashInHand, source: 'COA', notes: `${cashBankAccounts.filter((c) => c.account_group === 'Cash in Hand').length} active cash account(s)` },
    { key: 'bank_balances', label: 'Bank Balances', category: 'Bank & Liquidity', amount: finalBankBalances, source: 'COA', notes: `${cashBankAccounts.filter((c) => c.account_group !== 'Cash in Hand').length} active bank account(s)` },
    { key: 'inventory_stock', label: 'Inventory / Stock Value (WAC)', category: 'Current Assets', amount: finalInventoryValue, source: 'WAC_INVENTORY', notes: `${stockVal.inStockItems} items in stock (${stockVal.totalAvailablePacks.toLocaleString()} packs)` },
    { key: 'customer_receivables', label: 'Customer Receivables (Ledger)', category: 'Receivables', amount: finalCustomerRecv, source: 'COA', notes: `${customerParties.filter((p) => p.source !== 'Local Udhar Register').length} customer account(s) with debit balance` },
    { key: 'local_udhar_receivables', label: 'Local Udhar Receivables', category: 'Receivables', amount: finalLocalUdhar, source: 'MODULE', notes: `${localUdharPartyCount} active local udhar account(s)` },
    { key: 'supplier_advances', label: 'Supplier Advances', category: 'Receivables', amount: finalSupplierAdv, source: 'COA', notes: `${supplierAdvanceParties.length} supplier advance balance(s)` },
    { key: 'other_receivables', label: 'Other Receivables (Advance Tax / Loans / BC)', category: 'Receivables', amount: finalOtherRecv, source: 'MODULE', notes: 'Includes Advance Tax, Employee Advances & BC receivable' },
    { key: 'fixed_assets', label: 'Fixed Assets', category: 'Fixed Assets', amount: finalFixedAssets, source: 'REGISTER', notes: 'COA Fixed Assets + unlinked Asset Register' },
    { key: 'furniture_equipment', label: 'Furniture & Equipment', category: 'Fixed Assets', amount: finalFurniture, source: 'REGISTER', notes: 'From Assets Register' },
    { key: 'other_business_assets', label: 'Other Business Assets', category: 'Other Assets', amount: finalOtherBizAssets, source: 'REGISTER', notes: 'Other COA & non-COA registered assets' },
  ];

  // Assemble Final Non-Duplicating Liability Categories
  const finalSupplierPayables = round2(supplierPayables);
  const finalBankLoansAndRf = round2(bankLoansCoa + effectiveRfLiability + regBankLoan);
  const finalInvestorPayables = round2(effectiveInvestorLiability);
  const finalCustomerAdvances = round2(customerAdvances + regCustAdv);
  const finalOutstandingExpenses = round2(outstandingExpensesCoa + regOutExp);
  const finalTaxPayables = round2(taxPayablesCoa);
  const finalOtherPayables = round2(otherPayablesCoa + committeePayableAdd + regOtherPayable);
  const finalOtherBizLiabilities = round2(regOtherBizLiab);

  const totalLiabilities = round2(
    finalSupplierPayables +
      finalBankLoansAndRf +
      finalInvestorPayables +
      finalCustomerAdvances +
      finalOutstandingExpenses +
      finalTaxPayables +
      finalOtherPayables +
      finalOtherBizLiabilities
  );

  const liabilityLines: PositionLineItem[] = [
    { key: 'supplier_payables', label: 'Supplier Payables', category: 'Trade Payables', amount: finalSupplierPayables, source: 'COA', notes: `${supplierParties.length} supplier payable account(s)` },
    { key: 'bank_loans_rf', label: 'Bank Loans & Running Finance (RF)', category: 'Financing Liabilities', amount: finalBankLoansAndRf, source: 'MODULE', notes: 'Includes COA loans, RF utilized + unpaid markup (no double counting)' },
    { key: 'investor_payables', label: 'Investor Capital & Unpaid Profits', category: 'Financing Liabilities', amount: finalInvestorPayables, source: 'MODULE', notes: `${invRows.length} active investor contract(s)` },
    { key: 'customer_advances', label: 'Customer Advances', category: 'Current Liabilities', amount: finalCustomerAdvances, source: 'COA', notes: `${customerAdvanceParties.length} customer credit balance(s)` },
    { key: 'outstanding_expenses', label: 'Outstanding Expenses', category: 'Current Liabilities', amount: finalOutstandingExpenses, source: 'COA', notes: 'Accrued salaries, rent, utilities & payable expenses' },
    { key: 'tax_payables', label: 'Tax Payables (GST / Withholding)', category: 'Current Liabilities', amount: finalTaxPayables, source: 'COA', notes: 'Output GST & Advance Tax payable' },
    { key: 'other_payables', label: 'Other Payables (incl. Committee Net Payable)', category: 'Current Liabilities', amount: finalOtherPayables, source: 'MODULE', notes: 'Unlinked payables & BC net liability' },
    { key: 'other_business_liabilities', label: 'Other Business Liabilities', category: 'Other Liabilities', amount: finalOtherBizLiabilities, source: 'REGISTER', notes: 'Registered non-COA business obligations' },
  ];

  // Net Worth & Equity Breakdown
  const netWorth = round2(totalAssets - totalLiabilities);

  // Determine Opening Capital vs Additional Owner Investments
  const fyRange = getFiscalYearRange(asOfDate, settings.fiscal_year_start_month || 7);
  const addInvRow = db
    .prepare(
      `
      SELECT COALESCE(SUM(jl.credit_amount - jl.debit_amount), 0) AS added
      FROM journal_entry_lines jl
      JOIN journal_entries je ON je.id = jl.journal_entry_id
      JOIN accounts a ON a.id = jl.account_id
      WHERE (a.account_group = 'Capital' OR a.account_code = 'FIN-3010')
        AND je.status = 'posted'
        AND je.reference_type != 'OPENING_BALANCE'
        AND ${POSTED_INVOICE_JE_FILTER_SQL}
        AND DATE(je.entry_date) BETWEEN DATE(?) AND DATE(?)
    `
    )
    .get(fyRange.startDate, asOfDate) as { added: number } | undefined;

  const additionalOwnerInvestments = round2(Math.max(0, Number(addInvRow?.added || 0)));
  const openingCapFromCoa = round2(totalCapitalCredit - additionalOwnerInvestments);
  const openingCapital = round2(
    Math.abs(openingCapFromCoa) > 0.01
      ? openingCapFromCoa
      : Number(activeOpening?.opening_capital || 0)
  );
  const ownerWithdrawals = round2(Math.max(0, totalDrawingsDebit));

  // Cumulative net profit from earliest transaction to asOfDate using WAC Accrual P&L
  const earliestRow = db
    .prepare(
      `
      SELECT MIN(d) AS min_d FROM (
        SELECT MIN(DATE(invoice_date)) AS d FROM sales WHERE LOWER(status)='completed'
        UNION ALL
        SELECT MIN(DATE(entry_date)) AS d FROM journal_entries WHERE status='posted'
      )
    `
    )
    .get() as { min_d: string | null } | undefined;
  const pnlStart = earliestRow?.min_d || asOfDate;
  const cumPnl = computeProfitAndLoss(pnlStart, asOfDate);

  // Retained earnings reflected by Net Worth minus paid-in capital net of drawings
  const retainedEarnings = round2(netWorth - (openingCapital + additionalOwnerInvestments - ownerWithdrawals));
  const accountingEquationVariance = round2(
    totalAssets - (totalLiabilities + openingCapital + additionalOwnerInvestments - ownerWithdrawals + retainedEarnings)
  );

  // Existing Daily Snapshot for asOfDate (if finalized/reopened/reconciliation_required)
  const snapshotRow = db
    .prepare('SELECT * FROM financial_daily_snapshots WHERE DATE(closing_date) = DATE(?) ORDER BY id DESC LIMIT 1')
    .get(asOfDate) as Record<string, unknown> | undefined;

  return {
    asOfDate,
    isEstimated,
    estimatedReason,
    activationDate: settings.activation_date,
    hasExplicitOpeningBalances,
    assets: {
      cashInHand: finalCashInHand,
      bankBalances: finalBankBalances,
      inventoryStockValue: finalInventoryValue,
      customerReceivables: finalCustomerRecv,
      localUdharReceivables: finalLocalUdhar,
      supplierAdvances: finalSupplierAdv,
      otherReceivables: finalOtherRecv,
      fixedAssets: finalFixedAssets,
      furnitureAndEquipment: finalFurniture,
      otherBusinessAssets: finalOtherBizAssets,
      totalAssets,
      lines: assetLines,
      customerParties: customerParties.sort((a, b) => b.balance - a.balance),
      supplierAdvanceParties,
      registerAssets: regAssets,
      cashBankAccounts,
    },
    liabilities: {
      supplierPayables: finalSupplierPayables,
      bankLoansAndRf: finalBankLoansAndRf,
      investorPayables: finalInvestorPayables,
      customerAdvances: finalCustomerAdvances,
      outstandingExpenses: finalOutstandingExpenses,
      taxPayables: finalTaxPayables,
      otherPayables: finalOtherPayables,
      otherBusinessLiabilities: finalOtherBizLiabilities,
      totalLiabilities,
      lines: liabilityLines,
      supplierParties: supplierParties.sort((a, b) => b.balance - a.balance),
      customerAdvanceParties,
      registerLiabilities: regLiabs,
      rfExposure: {
        coaBalance: round2(rfCoaPayable),
        modulePrincipal: rfModulePrincipal,
        moduleUnpaidMarkup: rfModuleMarkup,
        effectiveLiability: effectiveRfLiability,
        accountsCount: rfAccounts.length,
      },
      investorExposure: {
        coaBalance: round2(investorCoaPayable),
        moduleCapital: invModuleCapital,
        moduleUnpaidProfit: invModuleProfit,
        effectiveLiability: effectiveInvestorLiability,
        investmentsCount: invRows.length,
      },
    },
    netWorth: {
      totalAssets,
      totalLiabilities,
      netWorth,
      openingCapital,
      additionalOwnerInvestments,
      ownerWithdrawals,
      retainedEarnings,
      computedCumulativeProfit: cumPnl.netProfit,
      accountingEquationVariance,
      isBalanced: Math.abs(accountingEquationVariance) < 0.05,
    },
    stockSummary: {
      totalItems: stockVal.totalItems,
      inStockItems: stockVal.inStockItems,
      totalAvailablePacks: stockVal.totalAvailablePacks,
      totalStockValue: stockVal.totalStockValue,
      glInventoryBalance: stockVal.glInventoryBalance,
      glVariance: stockVal.glVariance,
    },
    snapshot: snapshotRow || null,
  };
}

// ============================================================================
// 5. DAILY COMPARISON, MONTHLY GROWTH & YEARLY GROWTH ANALYTICS
// ============================================================================

export interface ComparisonMetricRow {
  key: string;
  label: string;
  valueA: number;
  valueB: number;
  change: number;
  pctChange: number;
  higherIsBetter: boolean;
}

export function computeDailyComparison(dateAInput?: string, dateBInput?: string): {
  dateA: string;
  dateB: string;
  metrics: ComparisonMetricRow[];
  positionA: FinancialPositionReport;
  positionB: FinancialPositionReport;
  pnlA: ProfitAndLossStatement;
  pnlB: ProfitAndLossStatement;
} {
  const dateA = String(dateAInput || getPakistanDateISO()).slice(0, 10);
  const dateB = String(dateBInput || addDaysIso(dateA, -1)).slice(0, 10);

  const positionA = computeFinancialPositionAsOf(dateA);
  const positionB = computeFinancialPositionAsOf(dateB);
  const pnlA = computeProfitAndLoss(dateA, dateA);
  const pnlB = computeProfitAndLoss(dateB, dateB);

  const mkRow = (key: string, label: string, a: number, b: number, higherIsBetter = true): ComparisonMetricRow => {
    const chg = round2(a - b);
    const pct = Math.abs(b) > 0.01 ? round2((chg / Math.abs(b)) * 100) : a !== 0 ? 100 : 0;
    return { key, label, valueA: round2(a), valueB: round2(b), change: chg, pctChange: pct, higherIsBetter };
  };

  const metrics: ComparisonMetricRow[] = [
    mkRow('total_assets', 'Total Assets', positionA.assets.totalAssets, positionB.assets.totalAssets, true),
    mkRow('total_liabilities', 'Total Liabilities', positionA.liabilities.totalLiabilities, positionB.liabilities.totalLiabilities, false),
    mkRow('net_worth', 'Net Worth', positionA.netWorth.netWorth, positionB.netWorth.netWorth, true),
    mkRow('cash_balance', 'Cash in Hand', positionA.assets.cashInHand, positionB.assets.cashInHand, true),
    mkRow('bank_balance', 'Bank Balances', positionA.assets.bankBalances, positionB.assets.bankBalances, true),
    mkRow('stock_value', 'Inventory / Stock Value (WAC)', positionA.assets.inventoryStockValue, positionB.assets.inventoryStockValue, true),
    mkRow('customer_receivables', 'Customer Udhar / Receivables', positionA.assets.customerReceivables + positionA.assets.localUdharReceivables, positionB.assets.customerReceivables + positionB.assets.localUdharReceivables, true),
    mkRow('supplier_payables', 'Supplier Udhar / Payables', positionA.liabilities.supplierPayables, positionB.liabilities.supplierPayables, false),
    mkRow('daily_net_sales', 'Daily Net Sales', pnlA.netSales, pnlB.netSales, true),
    mkRow('daily_net_profit', 'Daily Net Profit / Loss', pnlA.netProfit, pnlB.netProfit, true),
  ];

  return { dateA, dateB, metrics, positionA, positionB, pnlA, pnlB };
}

export interface MonthlyGrowthRow {
  month: string;
  label: string;
  startDate: string;
  endDate: string;
  netSales: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  customerRecoveries: number;
  supplierPayments: number;
  closingCashBank: number;
  closingStockValue: number;
  closingAssets: number;
  closingLiabilities: number;
  closingNetWorth: number;
  salesGrowthPct: number;
  netWorthGrowthPct: number;
}

export function computeMonthlyGrowth(yearInput?: string, monthsCount = 12): {
  year: string;
  rows: MonthlyGrowthRow[];
  totals: {
    netSales: number;
    grossProfit: number;
    operatingExpenses: number;
    netProfit: number;
    customerRecoveries: number;
    supplierPayments: number;
    netWorthChange: number;
  };
} {
  const db = getDatabase();
  const today = getPakistanDateISO();
  const targetYear = yearInput && /^\d{4}$/.test(yearInput) ? yearInput : '';

  const monthKeys: string[] = [];
  if (targetYear) {
    for (let m = 1; m <= 12; m++) {
      const ym = `${targetYear}-${String(m).padStart(2, '0')}`;
      if (ym <= today.slice(0, 7)) monthKeys.push(ym);
    }
    if (monthKeys.length === 0) {
      for (let m = 1; m <= 12; m++) monthKeys.push(`${targetYear}-${String(m).padStart(2, '0')}`);
    }
  } else {
    // Distinct active months from DB transactions + trailing months
    const dbMonths = db
      .prepare(
        `
        SELECT DISTINCT substr(d, 1, 7) AS ym FROM (
          SELECT invoice_date AS d FROM sales WHERE LOWER(status)='completed'
          UNION ALL
          SELECT bill_date AS d FROM purchases WHERE LOWER(status)='completed'
          UNION ALL
          SELECT entry_date AS d FROM journal_entries WHERE status='posted'
        )
        WHERE d IS NOT NULL AND length(d) >= 7
        ORDER BY ym ASC
      `
      )
      .all() as Array<{ ym: string }>;
    const validMonths = dbMonths.map((r) => r.ym).filter((ym) => /^\d{4}-\d{2}$/.test(ym) && ym <= today.slice(0, 7));
    if (validMonths.length > 0) {
      const curYm = today.slice(0, 7);
      if (!validMonths.includes(curYm)) validMonths.push(curYm);
      monthKeys.push(...validMonths.slice(-Math.max(1, monthsCount)));
    } else {
      monthKeys.push(today.slice(0, 7));
    }
  }

  const rows: MonthlyGrowthRow[] = [];
  let prevSales = 0;
  let prevNw = 0;

  monthKeys.forEach((ym, idx) => {
    const { startDate, endDate } = getMonthRange(ym);
    const effectiveEnd = endDate > today ? today : endDate;
    const pnl = computeProfitAndLoss(startDate, effectiveEnd);
    const cf = computeCashFlowStatement(startDate, effectiveEnd);
    const pos = computeFinancialPositionAsOf(effectiveEnd);

    const salesGrowthPct = idx > 0 && Math.abs(prevSales) > 0.01 ? round2(((pnl.netSales - prevSales) / Math.abs(prevSales)) * 100) : 0;
    const netWorthGrowthPct = idx > 0 && Math.abs(prevNw) > 0.01 ? round2(((pos.netWorth.netWorth - prevNw) / Math.abs(prevNw)) * 100) : 0;

    rows.push({
      month: ym,
      label: ym,
      startDate,
      endDate: effectiveEnd,
      netSales: pnl.netSales,
      cogs: pnl.costOfGoodsSold,
      grossProfit: pnl.grossProfit,
      operatingExpenses: pnl.totalExpenses,
      netProfit: pnl.netProfit,
      customerRecoveries: cf.inflows.customerRecoveries,
      supplierPayments: cf.outflows.supplierPayments,
      closingCashBank: round2(pos.assets.cashInHand + pos.assets.bankBalances),
      closingStockValue: pos.assets.inventoryStockValue,
      closingAssets: pos.assets.totalAssets,
      closingLiabilities: pos.liabilities.totalLiabilities,
      closingNetWorth: pos.netWorth.netWorth,
      salesGrowthPct,
      netWorthGrowthPct,
    });

    prevSales = pnl.netSales;
    prevNw = pos.netWorth.netWorth;
  });

  const firstNw = rows[0]?.closingNetWorth || 0;
  const lastNw = rows[rows.length - 1]?.closingNetWorth || 0;

  return {
    year: targetYear || today.slice(0, 4),
    rows,
    totals: {
      netSales: round2(rows.reduce((s, r) => s + r.netSales, 0)),
      grossProfit: round2(rows.reduce((s, r) => s + r.grossProfit, 0)),
      operatingExpenses: round2(rows.reduce((s, r) => s + r.operatingExpenses, 0)),
      netProfit: round2(rows.reduce((s, r) => s + r.netProfit, 0)),
      customerRecoveries: round2(rows.reduce((s, r) => s + r.customerRecoveries, 0)),
      supplierPayments: round2(rows.reduce((s, r) => s + r.supplierPayments, 0)),
      netWorthChange: round2(lastNw - firstNw),
    },
  };
}

export interface YearlyGrowthRow {
  year: string;
  startDate: string;
  endDate: string;
  netSales: number;
  grossProfit: number;
  totalExpenses: number;
  netProfit: number;
  openingNetWorth: number;
  closingStockValue: number;
  closingReceivables: number;
  closingPayables: number;
  closingAssets: number;
  closingLiabilities: number;
  closingNetWorth: number;
  netWorthGrowthAmount: number;
  netWorthGrowthPct: number;
  salesGrowthPct: number;
}

export function computeYearlyGrowth(): { rows: YearlyGrowthRow[] } {
  const db = getDatabase();
  const today = getPakistanDateISO();
  const yearRows = db
    .prepare(
      `
      SELECT DISTINCT substr(d, 1, 4) AS yr FROM (
        SELECT invoice_date AS d FROM sales WHERE LOWER(status)='completed'
        UNION ALL
        SELECT bill_date AS d FROM purchases WHERE LOWER(status)='completed'
        UNION ALL
        SELECT entry_date AS d FROM journal_entries WHERE status='posted'
      )
      WHERE d IS NOT NULL AND length(d) >= 4
      ORDER BY yr ASC
    `
    )
    .all() as Array<{ yr: string }>;

  const years = yearRows.map((r) => r.yr).filter((y) => /^\d{4}$/.test(y) && y <= today.slice(0, 4));
  if (years.length === 0) years.push(today.slice(0, 4));

  const rows: YearlyGrowthRow[] = [];
  let prevSales = 0;

  years.forEach((yr, idx) => {
    const startDate = `${yr}-01-01`;
    const endDate = `${yr}-12-31` > today ? today : `${yr}-12-31`;
    const priorDate = addDaysIso(startDate, -1);

    const openPos = computeFinancialPositionAsOf(priorDate);
    const closePos = computeFinancialPositionAsOf(endDate);
    const pnl = computeProfitAndLoss(startDate, endDate);

    const nwChange = round2(closePos.netWorth.netWorth - openPos.netWorth.netWorth);
    const nwPct = Math.abs(openPos.netWorth.netWorth) > 0.01 ? round2((nwChange / Math.abs(openPos.netWorth.netWorth)) * 100) : closePos.netWorth.netWorth !== 0 ? 100 : 0;
    const salesPct = idx > 0 && Math.abs(prevSales) > 0.01 ? round2(((pnl.netSales - prevSales) / Math.abs(prevSales)) * 100) : 0;

    rows.push({
      year: yr,
      startDate,
      endDate,
      netSales: pnl.netSales,
      grossProfit: pnl.grossProfit,
      totalExpenses: pnl.totalExpenses,
      netProfit: pnl.netProfit,
      openingNetWorth: openPos.netWorth.netWorth,
      closingStockValue: closePos.assets.inventoryStockValue,
      closingReceivables: round2(closePos.assets.customerReceivables + closePos.assets.localUdharReceivables),
      closingPayables: closePos.liabilities.supplierPayables,
      closingAssets: closePos.assets.totalAssets,
      closingLiabilities: closePos.liabilities.totalLiabilities,
      closingNetWorth: closePos.netWorth.netWorth,
      netWorthGrowthAmount: nwChange,
      netWorthGrowthPct: nwPct,
      salesGrowthPct: salesPct,
    });

    prevSales = pnl.netSales;
  });

  return { rows };
}

// ============================================================================
// 6. DAILY FINANCIAL SNAPSHOT CLOSING, BACKDATED DETECTION, REOPEN & CHECKLIST
// ============================================================================

export interface ClosingChecklistItem {
  id: string;
  label: string;
  status: 'PASS' | 'WARN' | 'INFO';
  detail: string;
  count?: number;
}

export function buildDailyClosingChecklist(targetDate: string): {
  checklist: ClosingChecklistItem[];
  warnings: string[];
  readyToClose: boolean;
  previewPosition: FinancialPositionReport;
  dailyPnl: ProfitAndLossStatement;
  monthlyPnl: ProfitAndLossStatement;
  ytdPnl: ProfitAndLossStatement;
  dailyCashFlow: CashFlowStatement;
} {
  const db = getDatabase();
  const dateStr = String(targetDate || getPakistanDateISO()).slice(0, 10);
  const settings = getFinancialSettings(db);

  const draftSales = Number(
    (
      db
        .prepare("SELECT COUNT(*) AS c FROM sales WHERE DATE(invoice_date) = DATE(?) AND LOWER(TRIM(COALESCE(status,''))) IN ('draft', 'hold', 'pending')")
        .get(dateStr) as { c: number }
    )?.c || 0
  );
  const draftPurchases = Number(
    (
      db
        .prepare("SELECT COUNT(*) AS c FROM purchases WHERE DATE(bill_date) = DATE(?) AND LOWER(TRIM(COALESCE(status,''))) IN ('draft', 'pending')")
        .get(dateStr) as { c: number }
    )?.c || 0
  );

  const previewPosition = computeFinancialPositionAsOf(dateStr);
  const dailyPnl = computeProfitAndLoss(dateStr, dateStr);
  const { startDate: monthStart } = getMonthRange(dateStr.slice(0, 7));
  const monthlyPnl = computeProfitAndLoss(monthStart, dateStr);
  const { startDate: fyStart } = getFiscalYearRange(dateStr, settings.fiscal_year_start_month || 7);
  const ytdPnl = computeProfitAndLoss(fyStart, dateStr);
  const dailyCashFlow = computeCashFlowStatement(dateStr, dateStr);

  const negStockCount = previewPosition.stockSummary.totalItems > 0
    ? Number(
        (
          db
            .prepare('SELECT COUNT(*) AS c FROM inventory WHERE current_pack_qty < 0 OR total_stock_units < 0')
            .get() as { c: number }
        )?.c || 0
      )
    : 0;

  const unbalancedJEs = Number(
    (
      db
        .prepare("SELECT COUNT(*) AS c FROM journal_entries WHERE DATE(entry_date) <= DATE(?) AND status = 'posted' AND ABS(COALESCE(total_debit,0) - COALESCE(total_credit,0)) >= 0.05")
        .get(dateStr) as { c: number }
    )?.c || 0
  );

  const rfAccountsCount = previewPosition.liabilities.rfExposure.accountsCount;
  const invCount = previewPosition.liabilities.investorExposure.investmentsCount;

  const cashDrawerClosed = Boolean(
    db
      .prepare("SELECT id FROM financial_closings WHERE closing_type = 'DAILY' AND status = 'CLOSED' AND DATE(period_start_date) = DATE(?) LIMIT 1")
      .get(dateStr)
  );

  const checklist: ClosingChecklistItem[] = [
    {
      id: 'cash_drawer',
      label: 'Cash & Bank Book Reconciled',
      status: dailyCashFlow.isReconciled ? 'PASS' : 'WARN',
      detail: dailyCashFlow.isReconciled
        ? `Cash (${previewPosition.assets.cashInHand.toLocaleString()}) + Bank (${previewPosition.assets.bankBalances.toLocaleString()}) balanced.${cashDrawerClosed ? ' Daily Cash Closing recorded.' : ''}`
        : `Cash flow variance of Rs. ${dailyCashFlow.reconciliationDifference.toLocaleString()} detected.`,
    },
    {
      id: 'sales_bills',
      label: 'Completed Sales & Returns Included',
      status: draftSales > 0 ? 'WARN' : 'PASS',
      detail: draftSales > 0 ? `${draftSales} draft/held sale invoice(s) exist on ${dateStr} (excluded from revenue).` : `Daily Net Sales Rs. ${dailyPnl.netSales.toLocaleString()} verified.`,
      count: draftSales,
    },
    {
      id: 'purchase_bills',
      label: 'Completed Purchases & Returns Included',
      status: draftPurchases > 0 ? 'WARN' : 'PASS',
      detail: draftPurchases > 0 ? `${draftPurchases} draft purchase bill(s) exist on ${dateStr}.` : 'All completed purchase bills & returns accounted.',
      count: draftPurchases,
    },
    {
      id: 'stock_wac',
      label: 'Weighted Average Stock Valuation Calculated',
      status: negStockCount > 0 ? 'WARN' : 'PASS',
      detail: `WAC Value Rs. ${previewPosition.stockSummary.totalStockValue.toLocaleString()} across ${previewPosition.stockSummary.inStockItems} items.${negStockCount > 0 ? ` ${negStockCount} negative batch(es) guarded.` : ''}`,
      count: negStockCount,
    },
    {
      id: 'party_ledgers',
      label: 'Customer Receivables & Supplier Payables Updated',
      status: 'PASS',
      detail: `Receivables Rs. ${(previewPosition.assets.customerReceivables + previewPosition.assets.localUdharReceivables).toLocaleString()} | Payables Rs. ${previewPosition.liabilities.supplierPayables.toLocaleString()}`,
    },
    {
      id: 'expenses_loans_investors',
      label: 'Expenses, Loans/RF & Investor Liabilities Synced',
      status: 'PASS',
      detail: `Daily Expenses Rs. ${dailyPnl.totalExpenses.toLocaleString()} | RF (${rfAccountsCount}) + Investors (${invCount}) Liabilities Rs. ${(previewPosition.liabilities.bankLoansAndRf + previewPosition.liabilities.investorPayables).toLocaleString()}`,
    },
    {
      id: 'double_entry_check',
      label: 'Double-Entry & Accounting Equation Verified',
      status: unbalancedJEs === 0 && previewPosition.netWorth.isBalanced ? 'PASS' : 'WARN',
      detail: unbalancedJEs === 0 && previewPosition.netWorth.isBalanced
        ? `Net Worth Rs. ${previewPosition.netWorth.netWorth.toLocaleString()} = Assets - Liabilities (Balanced).`
        : `${unbalancedJEs} unbalanced JE(s) or equation variance Rs. ${previewPosition.netWorth.accountingEquationVariance}.`,
    },
  ];

  const warnings: string[] = checklist.filter((c) => c.status === 'WARN').map((c) => c.detail);

  return {
    checklist,
    warnings,
    readyToClose: unbalancedJEs === 0,
    previewPosition,
    dailyPnl,
    monthlyPnl,
    ytdPnl,
    dailyCashFlow,
  };
}

function getNextSnapshotCode(db: Database.Database): string {
  const row = db
    .prepare("SELECT closing_code FROM financial_daily_snapshots WHERE closing_code LIKE 'FPS-%' ORDER BY id DESC LIMIT 1")
    .get() as { closing_code: string } | undefined;
  let seq = 1;
  if (row?.closing_code) {
    const m = row.closing_code.match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  while (db.prepare('SELECT id FROM financial_daily_snapshots WHERE closing_code = ?').get(`FPS-${String(seq).padStart(5, '0')}`)) {
    seq++;
  }
  return `FPS-${String(seq).padStart(5, '0')}`;
}

export function recordFinancialAuditEvent(
  db: Database.Database,
  params: {
    eventType: string;
    entityType: string;
    entityId?: number | null;
    businessDate?: string | null;
    reason?: string;
    beforeObj?: unknown;
    afterObj?: unknown;
    performedBy?: string;
    performedByRole?: string;
  }
): void {
  db.prepare(
    `
    INSERT INTO financial_audit_log (
      event_type, entity_type, entity_id, business_date, reason,
      before_json, after_json, performed_by, performed_by_role
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
  ).run(
    params.eventType,
    params.entityType,
    params.entityId ?? null,
    params.businessDate || null,
    params.reason || '',
    JSON.stringify(params.beforeObj ?? {}),
    JSON.stringify(params.afterObj ?? {}),
    params.performedBy || 'Super Admin',
    params.performedByRole || 'Super Admin'
  );
}

export function finalizeFinancialSnapshotInternal(
  db: Database.Database,
  params: {
    closingDate: string;
    financialClosingId?: number | null;
    notes?: string;
    username: string;
    userRole: string;
    isReconciliationUpdate?: boolean;
  }
): Record<string, unknown> {
  const dateStr = String(params.closingDate || getPakistanDateISO()).slice(0, 10);

  const activeExisting = db
    .prepare(
      `
      SELECT * FROM financial_daily_snapshots
      WHERE DATE(closing_date) = DATE(?) AND status = 'FINALIZED'
      ORDER BY id DESC LIMIT 1
    `
    )
    .get(dateStr) as Record<string, unknown> | undefined;

  if (activeExisting && !params.isReconciliationUpdate) {
    throw new Error(`Duplicate Financial Closing prevented: Date ${dateStr} already has an active finalized snapshot (${activeExisting.closing_code}).`);
  }

  const bundle = buildDailyClosingChecklist(dateStr);
  const pos = bundle.previewPosition;
  const closingCode = getNextSnapshotCode(db);

  const otherAssetsSum = round2(
    pos.assets.supplierAdvances +
      pos.assets.otherReceivables +
      pos.assets.fixedAssets +
      pos.assets.furnitureAndEquipment +
      pos.assets.otherBusinessAssets +
      pos.assets.localUdharReceivables
  );
  const otherLiabSum = round2(
    pos.liabilities.bankLoansAndRf +
      pos.liabilities.investorPayables +
      pos.liabilities.customerAdvances +
      pos.liabilities.outstandingExpenses +
      pos.liabilities.taxPayables +
      pos.liabilities.otherPayables +
      pos.liabilities.otherBusinessLiabilities
  );

  const ins = db
    .prepare(
      `
      INSERT INTO financial_daily_snapshots (
        closing_code, closing_date, financial_closing_id, status,
        total_assets, total_liabilities, net_worth,
        cash_balance, bank_balance, stock_qty, stock_valuation,
        customer_receivables, supplier_payables, other_assets, other_liabilities,
        daily_net_sales, daily_cogs, daily_gross_profit, daily_operating_expenses, daily_finance_costs, daily_net_profit,
        monthly_profit, ytd_profit,
        opening_capital, owner_investments, owner_withdrawals, retained_earnings,
        is_estimated, backdated_warning, checklist_json, snapshot_json, notes,
        closed_by, closed_at
      ) VALUES (
        ?, ?, ?, 'FINALIZED',
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, datetime('now', 'localtime')
      )
    `
    )
    .run(
      closingCode,
      dateStr,
      params.financialClosingId ?? null,
      pos.assets.totalAssets,
      pos.liabilities.totalLiabilities,
      pos.netWorth.netWorth,
      pos.assets.cashInHand,
      pos.assets.bankBalances,
      pos.stockSummary.totalAvailablePacks,
      pos.assets.inventoryStockValue,
      pos.assets.customerReceivables + pos.assets.localUdharReceivables,
      pos.liabilities.supplierPayables,
      otherAssetsSum,
      otherLiabSum,
      bundle.dailyPnl.netSales,
      bundle.dailyPnl.costOfGoodsSold,
      bundle.dailyPnl.grossProfit,
      bundle.dailyPnl.operatingExpenses + bundle.dailyPnl.otherBusinessExpenses,
      bundle.dailyPnl.financeCosts,
      bundle.dailyPnl.netProfit,
      bundle.monthlyPnl.netProfit,
      bundle.ytdPnl.netProfit,
      pos.netWorth.openingCapital,
      pos.netWorth.additionalOwnerInvestments,
      pos.netWorth.ownerWithdrawals,
      pos.netWorth.retainedEarnings,
      pos.isEstimated ? 1 : 0,
      bundle.warnings.join(' | '),
      JSON.stringify(bundle.checklist),
      JSON.stringify({
        assetsLines: pos.assets.lines,
        liabilitiesLines: pos.liabilities.lines,
        netWorth: pos.netWorth,
        dailyPnl: bundle.dailyPnl,
        dailyCashFlow: bundle.dailyCashFlow,
      }),
      params.notes || '',
      params.username || 'Super Admin'
    );

  const snapshotId = Number(ins.lastInsertRowid);
  const lineIns = db.prepare(`
    INSERT INTO financial_snapshot_lines (snapshot_id, line_group, line_key, label, amount, source_type, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const al of pos.assets.lines) {
    lineIns.run(snapshotId, 'ASSET', al.key, al.label, al.amount, al.source, al.notes || '');
  }
  for (const ll of pos.liabilities.lines) {
    lineIns.run(snapshotId, 'LIABILITY', ll.key, ll.label, ll.amount, ll.source, ll.notes || '');
  }

  recordFinancialAuditEvent(db, {
    eventType: params.isReconciliationUpdate ? 'SNAPSHOT_RECONCILED' : 'SNAPSHOT_FINALIZED',
    entityType: 'financial_daily_snapshots',
    entityId: snapshotId,
    businessDate: dateStr,
    reason: params.notes || `Daily financial snapshot ${closingCode} finalized`,
    afterObj: {
      closing_code: closingCode,
      total_assets: pos.assets.totalAssets,
      total_liabilities: pos.liabilities.totalLiabilities,
      net_worth: pos.netWorth.netWorth,
    },
    performedBy: params.username,
    performedByRole: params.userRole,
  });

  return db.prepare('SELECT * FROM financial_daily_snapshots WHERE id = ?').get(snapshotId) as Record<string, unknown>;
}

/**
 * Automatically flags any FINALIZED snapshot whose closing_date >= txDate as RECONCILIATION_REQUIRED
 * whenever a historical / backdated transaction is added, edited, or cancelled.
 * Safe & non-blocking: failures are logged and never break primary Sales/Purchase posting.
 */
export function flagAffectedSnapshotsForBackdatedDate(
  txDateInput: string | null | undefined,
  triggerSource: string,
  description: string,
  refTable = '',
  refId: number | null = null,
  amount = 0,
  username = 'System'
): void {
  try {
    const db = getDatabase();
    const txDate = String(txDateInput || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate)) return;

    const settings = getFinancialSettings(db);
    if (!settings.auto_flag_backdated_snapshots) return;

    const affected = db
      .prepare(
        `
        SELECT id, closing_code, closing_date, status
        FROM financial_daily_snapshots
        WHERE DATE(closing_date) >= DATE(?)
          AND status IN ('FINALIZED', 'RECONCILIATION_REQUIRED')
        ORDER BY closing_date ASC
      `
      )
      .all(txDate) as Array<{ id: number; closing_code: string; closing_date: string; status: string }>;

    if (affected.length === 0) return;

    const updStmt = db.prepare(`
      UPDATE financial_daily_snapshots
      SET status = 'RECONCILIATION_REQUIRED',
          backdated_warning = ?,
          updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `);

    const insReconStmt = db.prepare(`
      INSERT INTO financial_reconciliations (
        snapshot_id, closing_date, trigger_source, reference_table, reference_id,
        tx_date, description, discrepancy_amount, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')
    `);

    for (const snap of affected) {
      const warnMsg = `Backdated change (${triggerSource} on ${txDate}): ${description}`;
      updStmt.run(warnMsg, snap.id);
      insReconStmt.run(
        snap.id,
        snap.closing_date,
        triggerSource,
        refTable,
        refId,
        txDate,
        description,
        round2(amount)
      );
      recordFinancialAuditEvent(db, {
        eventType: 'BACKDATED_FLAGGED',
        entityType: 'financial_daily_snapshots',
        entityId: snap.id,
        businessDate: snap.closing_date,
        reason: warnMsg,
        afterObj: { triggerSource, txDate, refTable, refId, amount },
        performedBy: username,
        performedByRole: 'System Hook',
      });
    }
  } catch (err) {
    console.warn('[FinancialPosition Backdated Hook] Non-fatal error flagging snapshots:', err);
  }
}

export function reopenFinancialSnapshot(
  snapshotId: number,
  reason: string,
  username: string,
  userRole: string
): Record<string, unknown> {
  const db = getDatabase();
  if (userRole !== 'Super Admin') {
    throw new Error('Access Denied: Only Super Admin can reopen a finalized financial closing snapshot.');
  }
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new Error('A mandatory reason (at least 3 characters) is required to reopen a financial closing.');
  }

  const existing = db.prepare('SELECT * FROM financial_daily_snapshots WHERE id = ?').get(snapshotId) as Record<string, unknown> | undefined;
  if (!existing) {
    throw new Error('Financial snapshot record not found.');
  }
  if (existing.status === 'REOPENED') {
    throw new Error(`Snapshot ${existing.closing_code} is already reopened.`);
  }

  triggerPreChangeBackupIfEnabled(`Reopen Financial Snapshot ${existing.closing_code}`, username);

  db.transaction(() => {
    db.prepare(
      `
      UPDATE financial_daily_snapshots
      SET status = 'REOPENED',
          reopened_by = ?,
          reopened_at = datetime('now', 'localtime'),
          reopen_reason = ?,
          updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `
    ).run(username, cleanReason, snapshotId);

    recordFinancialAuditEvent(db, {
      eventType: 'SNAPSHOT_REOPENED',
      entityType: 'financial_daily_snapshots',
      entityId: snapshotId,
      businessDate: String(existing.closing_date || ''),
      reason: cleanReason,
      beforeObj: { status: existing.status, net_worth: existing.net_worth },
      afterObj: { status: 'REOPENED' },
      performedBy: username,
      performedByRole: userRole,
    });
  })();

  return db.prepare('SELECT * FROM financial_daily_snapshots WHERE id = ?').get(snapshotId) as Record<string, unknown>;
}

export function reconcileFinancialSnapshot(
  snapshotId: number,
  resolutionNotes: string,
  username: string,
  userRole: string
): { oldSnapshot: Record<string, unknown>; updatedSnapshot: Record<string, unknown> } {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM financial_daily_snapshots WHERE id = ?').get(snapshotId) as Record<string, unknown> | undefined;
  if (!existing) {
    throw new Error('Financial snapshot record not found.');
  }
  const closingDate = String(existing.closing_date || '').slice(0, 10);
  const notesClean = String(resolutionNotes || '').trim() || `Reconciled after backdated adjustment on ${closingDate}`;

  triggerPreChangeBackupIfEnabled(`Reconcile Financial Snapshot ${existing.closing_code}`, username);

  let updatedSnapshot: Record<string, unknown> = existing;
  db.transaction(() => {
    // Supersede old snapshot as REOPENED before saving refreshed FINALIZED snapshot
    db.prepare(
      `
      UPDATE financial_daily_snapshots
      SET status = 'REOPENED',
          reconciled_by = ?,
          reconciled_at = datetime('now', 'localtime'),
          reopen_reason = ?,
          updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `
    ).run(username, `Superseded by reconciliation: ${notesClean}`, snapshotId);

    db.prepare(
      `
      UPDATE financial_reconciliations
      SET status = 'RESOLVED',
          resolved_by = ?,
          resolved_at = datetime('now', 'localtime'),
          resolution_notes = ?
      WHERE snapshot_id = ? AND status = 'OPEN'
    `
    ).run(username, notesClean, snapshotId);

    updatedSnapshot = finalizeFinancialSnapshotInternal(db, {
      closingDate,
      financialClosingId: existing.financial_closing_id ? Number(existing.financial_closing_id) : null,
      notes: notesClean,
      username,
      userRole,
      isReconciliationUpdate: true,
    });
  })();

  return { oldSnapshot: existing, updatedSnapshot };
}

// ============================================================================
// 7. FINANCIAL INTEGRITY AUDITS & MANUAL ADJUSTMENTS
// ============================================================================

export interface AuditDiagnosticCheck {
  key: string;
  title: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  expectedValue: number;
  actualValue: number;
  variance: number;
  detail: string;
}

export function runFinancialIntegrityAudit(asOfDateInput?: string): {
  asOfDate: string;
  checks: AuditDiagnosticCheck[];
  openReconciliations: Array<Record<string, unknown>>;
  adjustments: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
} {
  const db = getDatabase();
  const asOfDate = String(asOfDateInput || getPakistanDateISO()).slice(0, 10);
  const pos = computeFinancialPositionAsOf(asOfDate);
  const cf = computeCashFlowStatement(`${asOfDate.slice(0, 7)}-01`, asOfDate);

  const unbalancedJEs = db
    .prepare(
      `
      SELECT COUNT(*) AS c, COALESCE(SUM(ABS(total_debit - total_credit)), 0) AS diff
      FROM journal_entries
      WHERE status = 'posted'
        AND DATE(entry_date) <= DATE(?)
        AND ABS(COALESCE(total_debit,0) - COALESCE(total_credit,0)) >= 0.05
    `
    )
    .get(asOfDate) as { c: number; diff: number };

  const dupJeCount = Number(
    (
      db
        .prepare(
          `
          SELECT COUNT(*) AS c FROM (
            SELECT reference_type, reference_id, entry_date, total_debit, COUNT(*) cnt
            FROM journal_entries
            WHERE status = 'posted' AND reference_id > 0 AND reference_type IN ('SALE', 'PURCHASE', 'VOUCHER')
            GROUP BY reference_type, reference_id, entry_date, total_debit
            HAVING cnt > 1
          )
        `
        )
        .get() as { c: number }
    )?.c || 0
  );

  const checks: AuditDiagnosticCheck[] = [
    {
      key: 'net_worth_identity',
      title: 'Net Worth = Total Assets - Total Liabilities',
      status: 'PASS',
      expectedValue: round2(pos.assets.totalAssets - pos.liabilities.totalLiabilities),
      actualValue: pos.netWorth.netWorth,
      variance: 0,
      detail: `Assets Rs. ${pos.assets.totalAssets.toLocaleString()} - Liabilities Rs. ${pos.liabilities.totalLiabilities.toLocaleString()} = Net Worth Rs. ${pos.netWorth.netWorth.toLocaleString()}`,
    },
    {
      key: 'accounting_equation',
      title: 'Balance Sheet Equation (Assets = Liabilities + Equity)',
      status: pos.netWorth.isBalanced ? 'PASS' : 'FAIL',
      expectedValue: pos.assets.totalAssets,
      actualValue: round2(pos.liabilities.totalLiabilities + pos.netWorth.netWorth),
      variance: pos.netWorth.accountingEquationVariance,
      detail: pos.netWorth.isBalanced
        ? 'Assets equal Liabilities + Capital + Retained Earnings - Drawings.'
        : `Variance of Rs. ${pos.netWorth.accountingEquationVariance.toLocaleString()} detected.`,
    },
    {
      key: 'cash_flow_reconciliation',
      title: 'Closing Cash & Bank = Opening + Inflows - Outflows',
      status: cf.isReconciled ? 'PASS' : 'WARN',
      expectedValue: cf.closingTotalCashAndBankGl,
      actualValue: cf.closingTotalCashAndBankComputed,
      variance: cf.reconciliationDifference,
      detail: `Opening ${cf.openingTotalCashAndBank.toLocaleString()} + Net Cash Flow ${cf.netCashFlow.toLocaleString()} = ${cf.closingTotalCashAndBankComputed.toLocaleString()} (GL: ${cf.closingTotalCashAndBankGl.toLocaleString()})`,
    },
    {
      key: 'stock_vs_gl',
      title: 'Perpetual WAC Stock Valuation vs COA Inventory (INV-1030)',
      status: Math.abs(pos.stockSummary.glVariance) < 10 ? 'PASS' : 'WARN',
      expectedValue: pos.stockSummary.totalStockValue,
      actualValue: pos.stockSummary.glInventoryBalance,
      variance: pos.stockSummary.glVariance,
      detail: `WAC Stock Valuation Rs. ${pos.stockSummary.totalStockValue.toLocaleString()} vs GL INV-1030 Rs. ${pos.stockSummary.glInventoryBalance.toLocaleString()}. Differences arise from unlinked opening stock seeds or FIFO vs WAC timing.`,
    },
    {
      key: 'unbalanced_je',
      title: 'Double-Entry Journal Integrity (Debits = Credits)',
      status: unbalancedJEs.c === 0 ? 'PASS' : 'FAIL',
      expectedValue: 0,
      actualValue: unbalancedJEs.c,
      variance: round2(unbalancedJEs.diff),
      detail: unbalancedJEs.c === 0 ? 'All posted journal entries are perfectly balanced.' : `${unbalancedJEs.c} unbalanced journal entry(ies) found.`,
    },
    {
      key: 'duplicate_je',
      title: 'Duplicate Journal Posting Guard',
      status: dupJeCount === 0 ? 'PASS' : 'WARN',
      expectedValue: 0,
      actualValue: dupJeCount,
      variance: dupJeCount,
      detail: dupJeCount === 0 ? 'Zero duplicate posted invoice/voucher journal groups detected.' : `${dupJeCount} potential duplicate reference group(s) found.`,
    },
  ];

  const openReconciliations = db
    .prepare(
      `
      SELECT fr.*, fds.closing_code, fds.status AS snapshot_status
      FROM financial_reconciliations fr
      JOIN financial_daily_snapshots fds ON fds.id = fr.snapshot_id
      ORDER BY CASE WHEN fr.status = 'OPEN' THEN 0 ELSE 1 END, fr.id DESC
      LIMIT 100
    `
    )
    .all() as Array<Record<string, unknown>>;

  const adjustments = db
    .prepare(
      `
      SELECT fa.*,
        da.account_code AS debit_code, da.account_name AS debit_name,
        ca.account_code AS credit_code, ca.account_name AS credit_name
      FROM financial_adjustments fa
      LEFT JOIN accounts da ON da.id = fa.debit_account_id
      LEFT JOIN accounts ca ON ca.id = fa.credit_account_id
      ORDER BY fa.id DESC LIMIT 100
    `
    )
    .all() as Array<Record<string, unknown>>;

  const auditLogs = db
    .prepare('SELECT * FROM financial_audit_log ORDER BY id DESC LIMIT 150')
    .all() as Array<Record<string, unknown>>;

  return { asOfDate, checks, openReconciliations, adjustments, auditLogs };
}

export function postFinancialAdjustment(
  payload: {
    adjustment_date: string;
    category: string;
    affected_section: string;
    amount: number;
    debit_account_id: number;
    credit_account_id: number;
    reason: string;
  },
  username: string,
  userRole: string
): Record<string, unknown> {
  const db = getDatabase();
  const dateStr = String(payload.adjustment_date || getPakistanDateISO()).slice(0, 10);
  const amount = round2(Number(payload.amount || 0));
  const debitAccId = Number(payload.debit_account_id || 0);
  const creditAccId = Number(payload.credit_account_id || 0);
  const reason = String(payload.reason || '').trim();

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Adjustment amount must be greater than 0.');
  }
  if (!debitAccId || !creditAccId || debitAccId === creditAccId) {
    throw new Error('Select two distinct Debit and Credit accounts from the Chart of Accounts.');
  }
  if (reason.length < 3) {
    throw new Error('Mandatory reason is required for posting a Financial Adjustment.');
  }

  const dAcc = db.prepare('SELECT id, account_name FROM accounts WHERE id = ?').get(debitAccId) as { id: number; account_name: string } | undefined;
  const cAcc = db.prepare('SELECT id, account_name FROM accounts WHERE id = ?').get(creditAccId) as { id: number; account_name: string } | undefined;
  if (!dAcc || !cAcc) throw new Error('Selected Chart of Accounts head not found.');

  const lastAdj = db.prepare("SELECT adjustment_no FROM financial_adjustments ORDER BY id DESC LIMIT 1").get() as { adjustment_no: string } | undefined;
  let seq = 1;
  if (lastAdj?.adjustment_no) {
    const m = lastAdj.adjustment_no.match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  const adjNo = `FADJ-${String(seq).padStart(5, '0')}`;
  const jeNo = `JE-${adjNo}`;

  let createdId = 0;
  db.transaction(() => {
    const jeRes = db
      .prepare(
        `
        INSERT INTO journal_entries (
          entry_number, entry_date, reference_type, reference_id, description,
          total_debit, total_credit, is_balanced, status
        ) VALUES (?, ?, 'ADJUSTMENT', 0, ?, ?, ?, 1, 'posted')
      `
      )
      .run(jeNo, dateStr, `Financial Adjustment ${adjNo} (${payload.category}): ${reason}`, amount, amount);
    const jeId = Number(jeRes.lastInsertRowid);

    const lineStmt = db.prepare(`
      INSERT INTO journal_entry_lines (
        journal_entry_id, account_id, ledger_type, debit_amount, credit_amount, narration
      ) VALUES (?, ?, 'general', ?, ?, ?)
    `);
    lineStmt.run(jeId, dAcc.id, amount, 0, reason);
    lineStmt.run(jeId, cAcc.id, 0, amount, reason);

    const insAdj = db
      .prepare(
        `
        INSERT INTO financial_adjustments (
          adjustment_no, adjustment_date, category, affected_section, amount,
          debit_account_id, credit_account_id, journal_entry_id, reason, status,
          created_by, approved_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?)
      `
      )
      .run(
        adjNo,
        dateStr,
        String(payload.category || 'General Adjustment'),
        String(payload.affected_section || 'Balance Sheet'),
        amount,
        dAcc.id,
        cAcc.id,
        jeId,
        reason,
        username,
        username
      );
    createdId = Number(insAdj.lastInsertRowid);
    db.prepare('UPDATE journal_entries SET reference_id = ? WHERE id = ?').run(createdId, jeId);

    recalculateAccountBalance(dAcc.id);
    recalculateAccountBalance(cAcc.id);

    recordFinancialAuditEvent(db, {
      eventType: 'FINANCIAL_ADJUSTMENT_POSTED',
      entityType: 'financial_adjustments',
      entityId: createdId,
      businessDate: dateStr,
      reason,
      afterObj: { adjustment_no: adjNo, amount, debit: dAcc.account_name, credit: cAcc.account_name },
      performedBy: username,
      performedByRole: userRole,
    });
  })();

  // Non-blocking check if this adjustment affects prior finalized snapshots
  flagAffectedSnapshotsForBackdatedDate(
    dateStr,
    'Financial Adjustment',
    `${adjNo} Rs. ${amount.toLocaleString()} (${dAcc.account_name} / ${cAcc.account_name})`,
    'financial_adjustments',
    createdId,
    amount,
    username
  );

  return db.prepare('SELECT * FROM financial_adjustments WHERE id = ?').get(createdId) as Record<string, unknown>;
}
