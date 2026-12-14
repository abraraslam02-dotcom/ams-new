export type FinancialPositionTab =
  | 'dashboard'
  | 'assets-register'
  | 'liabilities-register'
  | 'daily-position'
  | 'profit-loss'
  | 'cash-flow'
  | 'daily-comparison'
  | 'monthly-growth'
  | 'yearly-growth'
  | 'historical-position'
  | 'financial-closing'
  | 'financial-audit';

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
  companies?: string[];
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
  snapshot: FinancialSnapshotRecord | null;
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

export interface ComparisonMetricRow {
  key: string;
  label: string;
  valueA: number;
  valueB: number;
  change: number;
  pctChange: number;
  higherIsBetter: boolean;
}

export interface DailyComparisonResponse {
  success?: boolean;
  dateA: string;
  dateB: string;
  metrics: ComparisonMetricRow[];
  positionA: FinancialPositionReport;
  positionB: FinancialPositionReport;
  pnlA: ProfitAndLossStatement;
  pnlB: ProfitAndLossStatement;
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

export interface MonthlyGrowthResponse {
  success?: boolean;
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

export interface YearlyGrowthResponse {
  success?: boolean;
  rows: YearlyGrowthRow[];
}

export interface AssetRegisterEntry {
  id: number;
  asset_code: string;
  asset_name: string;
  category: string;
  acquisition_date: string;
  original_cost: number;
  accumulated_depreciation: number;
  current_value: number;
  linked_account_id: number | null;
  linked_account_code?: string | null;
  linked_account_name?: string | null;
  is_coa_linked: number;
  status: string;
  disposal_date?: string | null;
  notes?: string;
  created_by?: string;
}

export interface LiabilityRegisterEntry {
  id: number;
  liability_code: string;
  liability_name: string;
  category: string;
  effective_date: string;
  principal_amount: number;
  paid_amount: number;
  current_balance: number;
  due_date?: string | null;
  linked_account_id: number | null;
  linked_account_code?: string | null;
  linked_account_name?: string | null;
  is_coa_linked: number;
  status: string;
  notes?: string;
  created_by?: string;
}

export interface OpeningBalanceRecord {
  id: number;
  effective_date: string;
  opening_cash: number;
  opening_bank: number;
  opening_stock_value: number;
  opening_customer_receivables: number;
  opening_supplier_payables: number;
  opening_fixed_assets: number;
  opening_other_assets: number;
  opening_loans_liabilities: number;
  opening_other_liabilities: number;
  opening_capital: number;
  notes?: string;
  is_active: number;
  created_by?: string;
  created_at?: string;
}

export interface ClosingChecklistItem {
  id: string;
  label: string;
  status: 'PASS' | 'WARN' | 'INFO';
  detail: string;
  count?: number;
}

export interface FinancialSnapshotRecord {
  id: number;
  closing_code: string;
  closing_date: string;
  financial_closing_id?: number | null;
  status: 'FINALIZED' | 'REOPENED' | 'RECONCILIATION_REQUIRED';
  total_assets: number;
  total_liabilities: number;
  net_worth: number;
  cash_balance: number;
  bank_balance: number;
  stock_qty: number;
  stock_valuation: number;
  customer_receivables: number;
  supplier_payables: number;
  other_assets: number;
  other_liabilities: number;
  daily_net_sales: number;
  daily_cogs: number;
  daily_gross_profit: number;
  daily_operating_expenses: number;
  daily_finance_costs: number;
  daily_net_profit: number;
  monthly_profit: number;
  ytd_profit: number;
  opening_capital: number;
  owner_investments: number;
  owner_withdrawals: number;
  retained_earnings: number;
  is_estimated: number;
  backdated_warning?: string;
  checklist_json?: string;
  snapshot_json?: string;
  notes?: string;
  closed_by?: string;
  closed_at?: string;
  reopened_by?: string;
  reopened_at?: string;
  reopen_reason?: string;
  reconciled_by?: string;
  reconciled_at?: string;
}

export interface FinancialSnapshotLineRecord {
  id: number;
  snapshot_id: number;
  line_group: 'ASSET' | 'LIABILITY';
  line_key: string;
  label: string;
  amount: number;
  source_type: string;
  notes?: string;
}

export interface FinancialReconciliationRecord {
  id: number;
  snapshot_id: number;
  closing_date: string;
  closing_code?: string;
  snapshot_status?: string;
  trigger_source: string;
  reference_table?: string;
  reference_id?: number | null;
  tx_date: string;
  description: string;
  discrepancy_amount: number;
  status: 'OPEN' | 'RESOLVED';
  resolved_by?: string;
  resolved_at?: string;
  resolution_notes?: string;
  created_at?: string;
}

export interface AuditDiagnosticCheck {
  key: string;
  title: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  expectedValue: number;
  actualValue: number;
  variance: number;
  detail: string;
}

export interface FinancialAdjustmentRecord {
  id: number;
  adjustment_no: string;
  adjustment_date: string;
  category: string;
  affected_section: string;
  amount: number;
  debit_account_id: number;
  credit_account_id: number;
  debit_code?: string;
  debit_name?: string;
  credit_code?: string;
  credit_name?: string;
  journal_entry_id?: number;
  reason: string;
  status: string;
  created_by: string;
  created_at: string;
}

export interface FinancialAuditLogRecord {
  id: number;
  event_type: string;
  entity_type: string;
  entity_id?: number | null;
  business_date?: string | null;
  reason?: string;
  before_json?: string;
  after_json?: string;
  performed_by: string;
  performed_by_role: string;
  created_at: string;
}

export interface FinancialDashboardResponse {
  success: boolean;
  asOfDate: string;
  settings: FinancialSettings;
  kpis: {
    totalAssets: number;
    totalLiabilities: number;
    netWorth: number;
    cashInHand: number;
    bankBalances: number;
    stockValue: number;
    customerReceivables: number;
    supplierPayables: number;
    dailyNetSales: number;
    dailyProfit: number;
    monthlyProfit: number;
    annualProfit: number;
    prevSnapshotDate: string | null;
    prevSnapshotNetWorth: number;
    netWorthChangeFromPrev: number;
    netWorthChangePct: number;
  };
  position: FinancialPositionReport;
  dailyPnl: ProfitAndLossStatement;
  monthlyPnl: ProfitAndLossStatement;
  annualPnl: ProfitAndLossStatement;
  cashFlowDaily: CashFlowStatement;
  trendSeries: MonthlyGrowthRow[];
  openReconciliationsCount: number;
}

export interface FinancialClosingPreviewResponse {
  success: boolean;
  date: string;
  existingSnapshot: FinancialSnapshotRecord | null;
  snapshots: FinancialSnapshotRecord[];
  checklist: ClosingChecklistItem[];
  warnings: string[];
  readyToClose: boolean;
  previewPosition: FinancialPositionReport;
  dailyPnl: ProfitAndLossStatement;
  monthlyPnl: ProfitAndLossStatement;
  ytdPnl: ProfitAndLossStatement;
  dailyCashFlow: CashFlowStatement;
}

export interface FinancialAuditResponse {
  success: boolean;
  asOfDate: string;
  checks: AuditDiagnosticCheck[];
  openReconciliations: FinancialReconciliationRecord[];
  adjustments: FinancialAdjustmentRecord[];
  auditLogs: FinancialAuditLogRecord[];
  coaAccounts: Array<{
    id: number;
    account_code: string;
    account_name: string;
    account_group: string;
    main_group: string;
  }>;
}
