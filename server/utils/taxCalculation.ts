export type ItemTaxType = 'percentage' | 'amount';

export type ItemTaxMode =
  | 'qty'
  | 'qty_plus_bonus'
  | 'bonus_only'
  | 'net_after_disc'
  | 'retail_qty'
  | 'retail_qty_bonus'
  | 'retail_bonus'
  | 'retail_incl_qty'
  | 'retail_incl_qty_bonus'
  | 'trade_qty'
  | 'trade_qty_bonus'
  | 'purchase_qty'
  | 'purchase_qty_bonus'
  | 'exempt'
  | 'zero_rated';

export type TaxModeGroup =
  | 'Exempt & Zero-Rated (5th / 6th Sch.)'
  | 'Invoice / Transaction Rate Basis'
  | '3rd Schedule — Retail / MRP Basis'
  | 'Trade Price (TP) Basis'
  | 'Purchase / Cost Price Basis';

export type TaxModeBasis = 'invoice' | 'net' | 'retail' | 'trade' | 'purchase' | 'none';

export interface TaxModeOption {
  value: ItemTaxMode;
  label: string;
  shortLabel: string;
  group: TaxModeGroup;
  schedule: string;
  description: string;
  basis: TaxModeBasis;
  includesPaid: boolean;
  includesBonus: boolean;
  isInclusive: boolean;
  isZeroTax: boolean;
}

export const TAX_MODE_GROUPS: TaxModeGroup[] = [
  'Invoice / Transaction Rate Basis',
  '3rd Schedule — Retail / MRP Basis',
  'Trade Price (TP) Basis',
  'Purchase / Cost Price Basis',
  'Exempt & Zero-Rated (5th / 6th Sch.)',
];

export const TAX_MODE_OPTIONS: TaxModeOption[] = [
  {
    value: 'qty',
    label: 'S.Tax on Qty (Invoice Rate)',
    shortLabel: 'Qty',
    group: 'Invoice / Transaction Rate Basis',
    schedule: 'Standard / 8th Sch.',
    description: 'Sales tax on paid quantity × invoice rate before discounts.',
    basis: 'invoice',
    includesPaid: true,
    includesBonus: false,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'qty_plus_bonus',
    label: 'S.Tax on Qty + Bonus (Invoice Rate)',
    shortLabel: 'Qty+Bonus',
    group: 'Invoice / Transaction Rate Basis',
    schedule: 'Standard / FBR Bonus',
    description: 'Sales tax on (paid + bonus qty) × invoice rate.',
    basis: 'invoice',
    includesPaid: true,
    includesBonus: true,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'bonus_only',
    label: 'S.Tax on Bonus Qty Only',
    shortLabel: 'Bonus Only',
    group: 'Invoice / Transaction Rate Basis',
    schedule: 'Bonus Supply',
    description: 'Sales tax charged solely on bonus / free quantity × invoice rate.',
    basis: 'invoice',
    includesPaid: false,
    includesBonus: true,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'net_after_disc',
    label: 'S.Tax on Net Value (After Discount)',
    shortLabel: 'Net',
    group: 'Invoice / Transaction Rate Basis',
    schedule: 'Net Value',
    description: 'Sales tax calculated on net line amount after trade discounts.',
    basis: 'net',
    includesPaid: true,
    includesBonus: false,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'retail_qty',
    label: 'S.Tax on Retail / MRP — Qty (3rd Sch.)',
    shortLabel: 'Retail',
    group: '3rd Schedule — Retail / MRP Basis',
    schedule: '3rd Schedule',
    description: 'Sales tax on printed Retail/MRP × paid quantity (FBR 3rd Schedule).',
    basis: 'retail',
    includesPaid: true,
    includesBonus: false,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'retail_qty_bonus',
    label: 'S.Tax on Retail / MRP — Qty + Bonus (3rd Sch.)',
    shortLabel: 'Retail+Bonus',
    group: '3rd Schedule — Retail / MRP Basis',
    schedule: '3rd Schedule',
    description: 'Sales tax on printed Retail/MRP × (paid + bonus qty).',
    basis: 'retail',
    includesPaid: true,
    includesBonus: true,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'retail_bonus',
    label: 'S.Tax on Retail / MRP — Bonus Only',
    shortLabel: 'Retail Bonus',
    group: '3rd Schedule — Retail / MRP Basis',
    schedule: '3rd Schedule',
    description: 'Sales tax on printed Retail/MRP × bonus quantity only.',
    basis: 'retail',
    includesPaid: false,
    includesBonus: true,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'retail_incl_qty',
    label: 'S.Tax Inclusive in Retail / MRP — Qty',
    shortLabel: 'MRP Incl.',
    group: '3rd Schedule — Retail / MRP Basis',
    schedule: '3rd Sch. Incl.',
    description: 'Extracts embedded tax from tax-inclusive MRP: (MRP × r) ÷ (100 + r).',
    basis: 'retail',
    includesPaid: true,
    includesBonus: false,
    isInclusive: true,
    isZeroTax: false,
  },
  {
    value: 'retail_incl_qty_bonus',
    label: 'S.Tax Inclusive in Retail / MRP — Qty + Bonus',
    shortLabel: 'MRP Incl.+B',
    group: '3rd Schedule — Retail / MRP Basis',
    schedule: '3rd Sch. Incl.',
    description: 'Extracts embedded tax from MRP across paid + bonus units.',
    basis: 'retail',
    includesPaid: true,
    includesBonus: true,
    isInclusive: true,
    isZeroTax: false,
  },
  {
    value: 'trade_qty',
    label: 'S.Tax on Trade Price (TP) — Qty',
    shortLabel: 'TP',
    group: 'Trade Price (TP) Basis',
    schedule: 'Trade Price',
    description: 'Sales tax calculated on item Trade Price × paid quantity.',
    basis: 'trade',
    includesPaid: true,
    includesBonus: false,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'trade_qty_bonus',
    label: 'S.Tax on Trade Price (TP) — Qty + Bonus',
    shortLabel: 'TP+Bonus',
    group: 'Trade Price (TP) Basis',
    schedule: 'Trade Price',
    description: 'Sales tax calculated on item Trade Price × (paid + bonus qty).',
    basis: 'trade',
    includesPaid: true,
    includesBonus: true,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'purchase_qty',
    label: 'S.Tax on Purchase Price — Qty',
    shortLabel: 'Purchase',
    group: 'Purchase / Cost Price Basis',
    schedule: 'Cost / Purchase',
    description: 'Sales tax calculated on item Purchase Price × paid quantity.',
    basis: 'purchase',
    includesPaid: true,
    includesBonus: false,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'purchase_qty_bonus',
    label: 'S.Tax on Purchase Price — Qty + Bonus',
    shortLabel: 'Purch+Bonus',
    group: 'Purchase / Cost Price Basis',
    schedule: 'Cost / Purchase',
    description: 'Sales tax calculated on item Purchase Price × (paid + bonus qty).',
    basis: 'purchase',
    includesPaid: true,
    includesBonus: true,
    isInclusive: false,
    isZeroTax: false,
  },
  {
    value: 'exempt',
    label: 'Exempt (6th Schedule — 0% Medicines)',
    shortLabel: 'Exempt',
    group: 'Exempt & Zero-Rated (5th / 6th Sch.)',
    schedule: '6th Schedule',
    description: 'Exempt from sales tax under Pakistan Sales Tax Act Sixth Schedule.',
    basis: 'none',
    includesPaid: false,
    includesBonus: false,
    isInclusive: false,
    isZeroTax: true,
  },
  {
    value: 'zero_rated',
    label: 'Zero-Rated (5th Schedule — 0%)',
    shortLabel: 'Zero-Rated',
    group: 'Exempt & Zero-Rated (5th / 6th Sch.)',
    schedule: '5th Schedule',
    description: 'Zero-rated supply under Pakistan Sales Tax Act Fifth Schedule.',
    basis: 'none',
    includesPaid: false,
    includesBonus: false,
    isInclusive: false,
    isZeroTax: true,
  },
];

const TAX_MODE_MAP: Record<ItemTaxMode, TaxModeOption> = TAX_MODE_OPTIONS.reduce(
  (acc, opt) => {
    acc[opt.value] = opt;
    return acc;
  },
  {} as Record<ItemTaxMode, TaxModeOption>
);

export interface FbrTaxPreset {
  id: string;
  label: string;
  tax_mode: ItemTaxMode;
  tax_type: ItemTaxType;
  tax_value: number;
  further_tax_percent: number;
  badge: string;
}

export const FBR_QUICK_PRESETS: FbrTaxPreset[] = [
  { id: 'exempt', label: 'Exempt 0%', tax_mode: 'exempt', tax_type: 'percentage', tax_value: 0, further_tax_percent: 0, badge: '6th Sch.' },
  { id: 'zero', label: 'Zero-Rated 0%', tax_mode: 'zero_rated', tax_type: 'percentage', tax_value: 0, further_tax_percent: 0, badge: '5th Sch.' },
  { id: 'r1', label: '1% Qty', tax_mode: 'qty', tax_type: 'percentage', tax_value: 1, further_tax_percent: 0, badge: '8th Sch.' },
  { id: 'r10', label: '10% Qty', tax_mode: 'qty', tax_type: 'percentage', tax_value: 10, further_tax_percent: 0, badge: '8th Sch.' },
  { id: 'r12', label: '12% Qty', tax_mode: 'qty', tax_type: 'percentage', tax_value: 12, further_tax_percent: 0, badge: '8th Sch.' },
  { id: 'std18', label: '18% GST Qty', tax_mode: 'qty', tax_type: 'percentage', tax_value: 18, further_tax_percent: 0, badge: 'Standard' },
  { id: 'std18b', label: '18% Qty+Bonus', tax_mode: 'qty_plus_bonus', tax_type: 'percentage', tax_value: 18, further_tax_percent: 0, badge: 'FBR Bonus' },
  { id: 'ret18', label: '18% Retail', tax_mode: 'retail_qty', tax_type: 'percentage', tax_value: 18, further_tax_percent: 0, badge: '3rd Sch.' },
  { id: 'ret18b', label: '18% Retail+Bonus', tax_mode: 'retail_qty_bonus', tax_type: 'percentage', tax_value: 18, further_tax_percent: 0, badge: '3rd Sch.' },
  { id: 'incl18', label: '18% Incl. MRP', tax_mode: 'retail_incl_qty', tax_type: 'percentage', tax_value: 18, further_tax_percent: 0, badge: 'MRP Incl.' },
  { id: 'pur18', label: '18% Purchase', tax_mode: 'purchase_qty', tax_type: 'percentage', tax_value: 18, further_tax_percent: 0, badge: 'Cost' },
];

export function round2(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function normalizeTaxType(val: unknown): ItemTaxType {
  if (typeof val === 'string') {
    const cleaned = val.trim().toLowerCase();
    if (
      cleaned === 'amount' ||
      cleaned === 'fixed' ||
      cleaned === 'fixed amount' ||
      cleaned === 'fixed tax' ||
      cleaned === 'rs' ||
      cleaned === 'rs.' ||
      cleaned === 'pkr' ||
      cleaned === 'flat'
    ) {
      return 'amount';
    }
  }
  return 'percentage';
}

export function normalizeTaxMode(val: unknown): ItemTaxMode {
  if (typeof val === 'string') {
    const cleaned = val.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (cleaned in TAX_MODE_MAP) {
      return cleaned as ItemTaxMode;
    }
    if (cleaned === 'qty_bonus' || cleaned === 'qty_and_bonus' || cleaned === 'qty+bonus') return 'qty_plus_bonus';
    if (cleaned === 'bonus') return 'bonus_only';
    if (cleaned === 'net' || cleaned === 'after_discount' || cleaned === 'after_disc') return 'net_after_disc';
    if (cleaned === 'retail' || cleaned === 'mrp' || cleaned === '3rd_schedule' || cleaned === 'third_schedule') return 'retail_qty';
    if (cleaned === 'retail_and_bonus' || cleaned === 'mrp_qty_bonus' || cleaned === 'retail_bonus_qty') return 'retail_qty_bonus';
    if (cleaned === 'retail_incl' || cleaned === 'mrp_incl' || cleaned === 'inclusive_retail') return 'retail_incl_qty';
    if (cleaned === 'trade' || cleaned === 'tp') return 'trade_qty';
    if (cleaned === 'trade_bonus' || cleaned === 'tp_qty_bonus') return 'trade_qty_bonus';
    if (cleaned === 'purchase' || cleaned === 'cost' || cleaned === 'purchase_price') return 'purchase_qty';
    if (cleaned === 'purchase_bonus' || cleaned === 'cost_qty_bonus') return 'purchase_qty_bonus';
    if (cleaned === 'zero' || cleaned === 'zero_rate' || cleaned === '5th_schedule') return 'zero_rated';
    if (cleaned === 'exempted' || cleaned === '6th_schedule' || cleaned === 'none') return 'exempt';
  }
  return 'qty';
}

export function getTaxModeMeta(mode?: string | null): TaxModeOption {
  return TAX_MODE_MAP[normalizeTaxMode(mode)];
}

export interface TaxConfigSource {
  tax_mode?: string | null;
  tax_type?: string | null;
  tax_value?: number | string | null;
  tax_percent?: number | string | null;
  further_tax_percent?: number | string | null;
}

export interface ResolvedTaxConfig {
  tax_mode: ItemTaxMode;
  tax_type: ItemTaxType;
  tax_value: number;
  tax_percent: number;
  further_tax_percent: number;
}

/**
 * Resolves a consistent { tax_mode, tax_type, tax_value, tax_percent, further_tax_percent }
 * configuration from any item, variant, or invoice line payload.
 * - For 'exempt' / 'zero_rated': tax_value and tax_percent are forced to 0, further_tax_percent to 0.
 * - For 'percentage': tax_percent === tax_value.
 * - For 'amount' (fixed tax per pack/base unit): tax_percent === 0, tax_value holds the fixed currency amount.
 */
export function resolveItemTaxConfig(src?: TaxConfigSource | null): ResolvedTaxConfig {
  if (!src) {
    return {
      tax_mode: 'qty',
      tax_type: 'percentage',
      tax_value: 0,
      tax_percent: 0,
      further_tax_percent: 0,
    };
  }
  const tax_mode = normalizeTaxMode(src.tax_mode);
  const modeMeta = TAX_MODE_MAP[tax_mode];
  if (modeMeta.isZeroTax) {
    return {
      tax_mode,
      tax_type: 'percentage',
      tax_value: 0,
      tax_percent: 0,
      further_tax_percent: 0,
    };
  }
  const tax_type = normalizeTaxType(src.tax_type);
  const rawValue =
    src.tax_value !== undefined && src.tax_value !== null && src.tax_value !== ''
      ? Number(src.tax_value)
      : src.tax_percent !== undefined && src.tax_percent !== null && src.tax_percent !== ''
        ? Number(src.tax_percent)
        : 0;
  const tax_value = Number.isFinite(rawValue) && rawValue > 0 ? round2(rawValue) : 0;
  const tax_percent = tax_type === 'percentage' ? tax_value : 0;
  const rawFurther = Number(src.further_tax_percent ?? 0);
  const further_tax_percent =
    Number.isFinite(rawFurther) && rawFurther > 0 ? round2(Math.min(100, rawFurther)) : 0;
  return { tax_mode, tax_type, tax_value, tax_percent, further_tax_percent };
}

export interface LineTaxCalculationInput {
  grossAmount: number;
  quantity?: number;
  bonusQuantity?: number;
  looseQuantity?: number;
  unitsPerPack?: number;
  discountAmount?: number;
  retailPrice?: number;
  tradePrice?: number;
  purchasePrice?: number;
  taxMode?: string | null;
  taxType?: string | null;
  taxValue?: number | null;
  taxPercent?: number | null;
  furtherTaxPercent?: number | null;
  isUnregisteredBuyer?: boolean;
}

export interface LineTaxBreakdown {
  taxMode: ItemTaxMode;
  taxBase: number;
  salesTax: number;
  furtherTax: number;
  totalTax: number;
  isInclusive: boolean;
}

/**
 * Computes full Pakistan FBR 2026-27 line tax breakdown across all 15 tax modes.
 * Default mode 'qty' preserves exact legacy behavior: Gross Amount × Tax % / 100
 * (or Fixed Amount × Paid Base Units).
 *
 * When retailPrice / tradePrice / purchasePrice are not supplied (0 or undefined) for
 * those modes, it gracefully falls back to the line's grossAmount implied unit rate.
 */
export function calculateLineTaxBreakdown(input: LineTaxCalculationInput): LineTaxBreakdown {
  const gross = Number(input.grossAmount) || 0;
  const resolved = resolveItemTaxConfig({
    tax_mode: input.taxMode,
    tax_type: input.taxType,
    tax_value: input.taxValue,
    tax_percent: input.taxPercent,
    further_tax_percent: input.furtherTaxPercent,
  });

  const modeMeta = TAX_MODE_MAP[resolved.tax_mode];
  if (modeMeta.isZeroTax || (resolved.tax_value <= 0 && resolved.further_tax_percent <= 0)) {
    return {
      taxMode: resolved.tax_mode,
      taxBase: 0,
      salesTax: 0,
      furtherTax: 0,
      totalTax: 0,
      isInclusive: modeMeta.isInclusive,
    };
  }

  const paidQty = Number(input.quantity) || 0;
  const bonusQty = Number(input.bonusQuantity) || 0;
  const looseQty = Number(input.looseQuantity) || 0;
  const unitsPerPack = Math.max(1, Number(input.unitsPerPack) || 1);
  const effectivePaidPacks = paidQty + looseQty / unitsPerPack;
  const effectiveBonusPacks = bonusQty;

  let taxablePacks = 0;
  if (modeMeta.includesPaid) taxablePacks += effectivePaidPacks;
  if (modeMeta.includesBonus) taxablePacks += effectiveBonusPacks;

  // Determine tax base amount for percentage & further-tax calculations
  let taxBase = 0;
  const sign = gross < 0 ? -1 : 1;
  const absPaidPacks = Math.abs(effectivePaidPacks);
  const fallbackUnitRate = absPaidPacks > 0 ? Math.abs(gross) / absPaidPacks : 0;

  if (resolved.tax_mode === 'qty') {
    taxBase = gross;
  } else if (resolved.tax_mode === 'net_after_disc') {
    const disc = Number(input.discountAmount) || 0;
    taxBase = round2(gross - disc);
  } else if (resolved.tax_mode === 'qty_plus_bonus') {
    taxBase = round2(gross + sign * effectiveBonusPacks * fallbackUnitRate);
  } else if (resolved.tax_mode === 'bonus_only') {
    taxBase = round2(sign * Math.abs(effectiveBonusPacks) * fallbackUnitRate);
  } else if (modeMeta.basis === 'retail') {
    const rRate = Number(input.retailPrice) || 0;
    const unitRate = rRate > 0 ? rRate : fallbackUnitRate;
    taxBase = round2(taxablePacks * unitRate);
  } else if (modeMeta.basis === 'trade') {
    const tRate = Number(input.tradePrice) || 0;
    const unitRate = tRate > 0 ? tRate : fallbackUnitRate;
    taxBase = round2(taxablePacks * unitRate);
  } else if (modeMeta.basis === 'purchase') {
    const pRate = Number(input.purchasePrice) || 0;
    const unitRate = pRate > 0 ? pRate : fallbackUnitRate;
    taxBase = round2(taxablePacks * unitRate);
  } else {
    taxBase = gross;
  }

  let salesTax = 0;
  if (resolved.tax_value > 0) {
    if (resolved.tax_type === 'amount') {
      if (taxablePacks !== 0) {
        salesTax = round2(taxablePacks * resolved.tax_value);
      } else if (gross !== 0 && resolved.tax_mode === 'qty') {
        salesTax = 0;
      }
    } else if (modeMeta.isInclusive) {
      // Tax-inclusive MRP formula: Base × r / (100 + r)
      salesTax = round2((taxBase * resolved.tax_value) / (100 + resolved.tax_value));
    } else {
      salesTax = round2((taxBase * resolved.tax_value) / 100);
    }
  }

  // Further tax u/s 3(1A) only applies when explicitly enabled for an unregistered/non-filer buyer
  let furtherTax = 0;
  if (input.isUnregisteredBuyer === true && resolved.further_tax_percent > 0 && taxBase !== 0) {
    const furtherBase = modeMeta.isInclusive ? round2(taxBase - salesTax) : taxBase;
    furtherTax = round2((furtherBase * resolved.further_tax_percent) / 100);
  }

  return {
    taxMode: resolved.tax_mode,
    taxBase: round2(taxBase),
    salesTax,
    furtherTax,
    totalTax: round2(salesTax + furtherTax),
    isInclusive: modeMeta.isInclusive,
  };
}

/**
 * Calculates line sales tax amount (backward-compatible numeric return).
 * For tax-mode breakdown (taxBase, furtherTax, totalTax), use calculateLineTaxBreakdown().
 */
export function calculateLineTax(input: LineTaxCalculationInput): number {
  const gross = Number(input.grossAmount) || 0;
  const bonusQty = Number(input.bonusQuantity) || 0;
  const modeMeta = TAX_MODE_MAP[normalizeTaxMode(input.taxMode)];
  if (gross === 0 && (!modeMeta.includesBonus || bonusQty === 0)) {
    return 0;
  }
  return calculateLineTaxBreakdown(input).salesTax;
}

export function formatTaxDisplay(
  taxType?: string | null,
  taxValue?: number | null,
  taxPercent?: number | null,
  taxMode?: string | null,
  furtherTaxPercent?: number | null
): string {
  const resolved = resolveItemTaxConfig({
    tax_mode: taxMode,
    tax_type: taxType,
    tax_value: taxValue,
    tax_percent: taxPercent,
    further_tax_percent: furtherTaxPercent,
  });
  const modeMeta = TAX_MODE_MAP[resolved.tax_mode];
  if (resolved.tax_mode === 'exempt') return 'Exempt (0%)';
  if (resolved.tax_mode === 'zero_rated') return 'Zero-Rated (0%)';

  const baseLabel =
    resolved.tax_value <= 0
      ? '0%'
      : resolved.tax_type === 'amount'
        ? `Rs. ${resolved.tax_value.toFixed(2)}`
        : `${resolved.tax_value}%`;

  const modeSuffix = resolved.tax_mode !== 'qty' ? ` ${modeMeta.shortLabel}` : '';
  const furtherSuffix =
    resolved.further_tax_percent > 0 ? ` +${resolved.further_tax_percent}% FT` : '';

  return `${baseLabel}${modeSuffix}${furtherSuffix}`;
}

export function clampDiscountPercent(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (num >= 100) return 100;
  return round2(num);
}

/**
 * Computes sequential Net Rate:
 * Net Rate = Original Rate * (1 - D1 / 100) * (1 - D2 / 100)
 */
export function calculateSequentialNetRate(
  originalRate: number,
  discount1Percent: number,
  discount2Percent: number
): number {
  const rate = Number(originalRate) || 0;
  const d1 = clampDiscountPercent(discount1Percent);
  const d2 = clampDiscountPercent(discount2Percent);
  const factor = (1 - d1 / 100) * (1 - d2 / 100);
  return round2(rate * factor);
}

export interface SequentialLineDiscountResult {
  discount_1_percent: number;
  discount_2_percent: number;
  effective_discount_percent: number;
  discount_amount: number;
  net_rate: number;
  net_loose_rate: number;
  taxable_amount: number;
}

/**
 * Computes sequential line discount figures using exact factor (1 - d1/100) * (1 - d2/100)
 * without rounding the combined percentage prior to computing discount_amount.
 */
export function calculateSequentialLineDiscount(input: {
  originalRate: number;
  looseRate?: number;
  grossAmount: number;
  discount1Percent?: number | null;
  discount2Percent?: number | null;
}): SequentialLineDiscountResult {
  const d1 = clampDiscountPercent(input.discount1Percent);
  const d2 = clampDiscountPercent(input.discount2Percent);
  const factor = (1 - d1 / 100) * (1 - d2 / 100);
  const effective_discount_percent = round2((1 - factor) * 100);
  const gross = Number(input.grossAmount) || 0;
  const discount_amount = round2(gross * (1 - factor));
  const net_rate = round2((Number(input.originalRate) || 0) * factor);
  const net_loose_rate = round2((Number(input.looseRate) || 0) * factor);
  const taxable_amount = round2(gross - discount_amount);
  return {
    discount_1_percent: d1,
    discount_2_percent: d2,
    effective_discount_percent,
    discount_amount,
    net_rate,
    net_loose_rate,
    taxable_amount,
  };
}

/**
 * Resolves sequential discount fields on read/edit without mutating historical DB rows.
 */
export function resolveLineSequentialDiscounts(
  line: {
    discount_1_percent?: number | string | null;
    discount_2_percent?: number | string | null;
    discount_percent?: number | string | null;
    net_rate?: number | string | null;
  },
  originalRate: number
): {
  discount_1_percent: number;
  discount_2_percent: number;
  discount_percent: number;
  net_rate: number;
} {
  const rawD1 = clampDiscountPercent(line.discount_1_percent);
  const rawD2 = clampDiscountPercent(line.discount_2_percent);
  const legacyDisc = clampDiscountPercent(line.discount_percent);
  const rate = Number(originalRate) || 0;

  let d1 = rawD1;
  let d2 = rawD2;
  if (d1 === 0 && d2 === 0 && legacyDisc > 0) {
    d1 = legacyDisc;
    d2 = 0;
  }

  const factor = (1 - d1 / 100) * (1 - d2 / 100);
  const effectiveDisc = round2((1 - factor) * 100);
  const storedNet = Number(line.net_rate || 0);
  const computedNet = round2(rate * factor);
  const net_rate =
    storedNet > 0 && (rawD1 > 0 || rawD2 > 0)
      ? round2(storedNet)
      : d1 === 0 && d2 === 0
        ? round2(rate)
        : computedNet;

  return {
    discount_1_percent: d1,
    discount_2_percent: d2,
    discount_percent: d1 === 0 && d2 === 0 ? legacyDisc : effectiveDisc,
    net_rate,
  };
}

export function formatSequentialDiscountLabel(
  d1?: number | null,
  d2?: number | null,
  fallbackPercent?: number | null
): string {
  const v1 = clampDiscountPercent(d1);
  const v2 = clampDiscountPercent(d2);
  if (v1 > 0 && v2 > 0) return `${v1}% + ${v2}%`;
  if (v1 > 0) return `${v1}%`;
  if (v2 > 0) return `0% + ${v2}%`;
  const fb = clampDiscountPercent(fallbackPercent);
  return fb > 0 ? `${fb}%` : '0%';
}
