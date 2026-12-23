export type FinancialPillar =
  | 'Assets'
  | 'Liabilities'
  | 'Capital / Equity'
  | 'Income'
  | 'Expenses';

export const FINANCIAL_PILLARS: FinancialPillar[] = [
  'Assets',
  'Liabilities',
  'Capital / Equity',
  'Income',
  'Expenses',
];

export function resolveFinancialPillar(
  accountGroup: string,
  balanceType: string = 'Debit',
  accountCode: string = ''
): FinancialPillar {
  const grp = String(accountGroup || '').trim();
  const code = String(accountCode || '').trim().toUpperCase();

  // Explicit system/control code overrides take precedence over legacy stale column values
  if (code) {
    if (/^(FIN-20\d\d|LIA-\d+|TAX-20\d\d|2150|2160|2170|2180|2190|FIN-00\d+)$/.test(code)) {
      return 'Liabilities';
    }
    if (/^(FIN-30\d\d|EQT-\d+)$/.test(code)) {
      return 'Capital / Equity';
    }
    if (/^(INC-\d+|SAL-\d+|ADJ-4\d+)$/.test(code)) {
      return 'Income';
    }
    if (/^(EXP-\d+|DIS-\d+|PUR-\d+|ADJ-5\d+|5250|5260|5270)$/.test(code)) {
      return 'Expenses';
    }
    if (/^(FIN-10\d\d|INV-1030|TAX-10\d\d|AST-\d+|1155|1160)$/.test(code)) {
      return 'Assets';
    }
  }

  if (['Customer', 'Customers', 'Cash in Hand', 'Bank', 'Bank Accounts', 'Assets'].includes(grp)) {
    return 'Assets';
  }
  if (['Supplier', 'Suppliers', 'Liabilities', 'Loans'].includes(grp)) {
    return 'Liabilities';
  }
  if (['Capital', 'Drawings', 'Capital / Equity'].includes(grp)) {
    return 'Capital / Equity';
  }
  if (['Sales Income', 'Purchase Discount', 'Other Income', 'Income'].includes(grp)) {
    return 'Income';
  }
  if (
    [
      'Purchases',
      'Purchase Returns',
      'Rent',
      'Electricity',
      'Salaries',
      'Shop Expenses',
      'Other Expenses',
      'Expenses',
    ].includes(grp)
  ) {
    return 'Expenses';
  }
  if (grp === 'Customer & Supplier') {
    return balanceType === 'Credit' ? 'Liabilities' : 'Assets';
  }
  return 'Assets';
}

export function resolveMainGroupFromPillar(
  pillar: FinancialPillar,
  accountGroup: string
): 'PARTY ACCOUNTS' | 'FINANCIAL ACCOUNTS' | 'INCOME & EXPENSE ACCOUNTS' {
  if (['Customer', 'Customers', 'Supplier', 'Suppliers', 'Customer & Supplier'].includes(accountGroup)) {
    return 'PARTY ACCOUNTS';
  }
  if (pillar === 'Income' || pillar === 'Expenses') {
    return 'INCOME & EXPENSE ACCOUNTS';
  }
  return 'FINANCIAL ACCOUNTS';
}
