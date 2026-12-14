import type { getDatabase } from '../db/connection.ts';

export type MatchTier =
  | 'exact'
  | 'alias_supplier'
  | 'alias_global'
  | 'supplier_mapping'
  | 'fuzzy_ai'
  | 'manual'
  | 'unmatched';

export type ReviewStatus = 'matched' | 'confirm' | 'review' | 'excluded';

export type DosageForm =
  | 'TAB'
  | 'CAP'
  | 'SYP'
  | 'INJ'
  | 'DROP'
  | 'TOPICAL'
  | 'SACHET'
  | 'INH'
  | 'SUPP'
  | null;

export interface PharmaSignature {
  normalizedFull: string;
  brandTokens: string[];
  strengths: string[];
  dosageForm: DosageForm;
  modifiers: string[];
  packToken: string | null;
}

export interface ItemMatchCandidate {
  itemId: number;
  itemCode: string;
  itemName: string;
  genericName: string;
  category: string;
  packing: string;
  companyName: string;
  purchasePrice: number;
  confidence: number;
  matchTier: MatchTier;
  matchReason: string;
  reviewStatus: ReviewStatus;
}

export interface MatchResult {
  matchedItemId: number | null;
  matchedItemCode: string | null;
  matchedItemName: string | null;
  matchedGenericName: string | null;
  matchedCompanyName: string | null;
  matchedPacking: string | null;
  matchedPurchasePrice: number | null;
  confidence: number;
  matchTier: MatchTier;
  matchReason: string;
  reviewStatus: ReviewStatus;
  topAlternatives: ItemMatchCandidate[];
}

const PHARMA_MODIFIERS = new Set([
  'extra',
  'plus',
  'forte',
  'fort',
  'ds',
  'sr',
  'xr',
  'mr',
  'cr',
  'er',
  'iv',
  'im',
  'jr',
  'junior',
  'kids',
  'paed',
  'ped',
  'baby',
  'cf',
  'duo',
  'advance',
  'night',
  'cold',
  'flu',
  'max',
  'combi',
  'd',
  'h',
  'm',
  'f',
  'r',
  'od',
  'bd',
  'ls',
  'sf',
  'extend',
  'ultra',
  'day',
]);

const NOISE_WORDS = new Set([
  'film',
  'coated',
  'fc',
  'sc',
  'ec',
  'enteric',
  'sugar',
  'plain',
  'oral',
  'bp',
  'usp',
  'pack',
  'box',
  'strip',
  'strips',
  'bottle',
  'bot',
  'blister',
  'alu',
  'pcs',
  'pc',
  'unit',
  'units',
  'no',
  'the',
  'and',
  'with',
  'for',
]);

const DOSAGE_SYNONYMS: Array<{ pattern: RegExp; form: Exclude<DosageForm, null>; token: string }> = [
  { pattern: /\b(tab|tabs|tablet|tablets|tb|caplet|caplets)\b/gi, form: 'TAB', token: 'tab' },
  { pattern: /\b(cap|caps|capsule|capsules|cp)\b/gi, form: 'CAP', token: 'cap' },
  {
    pattern: /\b(syp|syrup|susp|suspension|suspention|liq|liquid|elixir|mix|mixture)\b/gi,
    form: 'SYP',
    token: 'syp',
  },
  { pattern: /\b(inj|injection|injections|vial|amp|ampoule|infusion|inf)\b/gi, form: 'INJ', token: 'inj' },
  { pattern: /\b(drop|drops|drp|eye\s*drop|ear\s*drop|nasal\s*drop)\b/gi, form: 'DROP', token: 'drop' },
  {
    pattern: /\b(crm|cream|oint|ointment|gel|lotion|balm|spray)\b/gi,
    form: 'TOPICAL',
    token: 'topical',
  },
  { pattern: /\b(sach|sachet|sachets|pow|powder|granules)\b/gi, form: 'SACHET', token: 'sachet' },
  { pattern: /\b(inhaler|inh|rotacap|nebulizer|neb)\b/gi, form: 'INH', token: 'inh' },
  { pattern: /\b(supp|suppository|suppositories)\b/gi, form: 'SUPP', token: 'supp' },
];

export function normalizePharmaText(input: string): string {
  let s = String(input || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/(\d+)\s*(mg|mcg|gm|g|ml|iu|%|w\/v|w\/w)/gi, '$1$2')
    .replace(/(\d+)\s*\/\s*(\d+)/g, '$1/$2')
    .replace(/[^a-z0-9+/.\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip descriptive coating phrases such as "film coated", "f/c", "sugar coated"
  s = s
    .replace(/\bfilm\s+coated\b/gi, ' ')
    .replace(/\bsugar\s+coated\b/gi, ' ')
    .replace(/\benteric\s+coated\b/gi, ' ')
    .replace(/\bf\/c\b/gi, ' ')
    .replace(/\bs\/c\b/gi, ' ')
    .replace(/\bfc\b/gi, ' ');

  for (const syn of DOSAGE_SYNONYMS) {
    s = s.replace(syn.pattern, ` ${syn.token} `);
  }

  return s.replace(/\s+/g, ' ').trim();
}

export function detectDosageForm(text: string, category?: string | null): DosageForm {
  const combined = `${text || ''} ${category || ''}`.toLowerCase();
  for (const syn of DOSAGE_SYNONYMS) {
    if (syn.pattern.test(combined)) {
      syn.pattern.lastIndex = 0;
      return syn.form;
    }
    syn.pattern.lastIndex = 0;
  }
  return null;
}

export function extractStrengths(text: string): string[] {
  const s = String(text || '').toLowerCase();
  const found = new Set<string>();

  // Match compound strengths like 2/500, 875/125, 400+60
  const compoundMatches = s.match(/\b\d+(?:\.\d+)?\s*[\/+]\s*\d+(?:\.\d+)?(?:\s*(?:mg|mcg|gm|ml|iu))?/g);
  if (compoundMatches) {
    for (const m of compoundMatches) {
      found.add(m.replace(/\s+/g, '').replace(/(mg|mcg|gm|ml|iu)$/i, ''));
    }
  }

  // Match unit-qualified strengths like 500mg, 125 mg, 250ml, 1gm
  const unitMatches = s.match(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|gm|g|ml|iu)\b/gi);
  if (unitMatches) {
    for (const m of unitMatches) {
      const cleaned = m.toLowerCase().replace(/\s+/g, '');
      // Keep numeric+unit canonicalized, e.g. 500mg -> 500mg
      found.add(cleaned);
    }
  }

  // Match standalone strength numbers commonly used in pharmacy names (e.g. "Ceclor 125 Syp", "Doxium 500")
  // Exclude pack sizes like "30 s", "30s", "3x10"
  const withoutPacks = s
    .replace(/\b\d+\s*[xX*×]\s*\d+\b/g, ' ')
    .replace(/\b\d+\s*'?\s*s\b/g, ' ');
  const standaloneMatches = withoutPacks.match(/\b\d+(?:\.\d+)?\b/g);
  if (standaloneMatches) {
    for (const num of standaloneMatches) {
      const val = Number(num);
      // Likely strength number if > 1 and <= 5000 (and not already captured with unit)
      if (val >= 1 && val <= 5000) {
        const alreadyUnit = Array.from(found).some((f) => f.startsWith(num));
        if (!alreadyUnit) {
          found.add(num);
        }
      }
    }
  }

  return Array.from(found).sort();
}

export function extractPharmaSignature(
  name: string,
  category?: string | null,
  packing?: string | null
): PharmaSignature {
  const normalizedFull = normalizePharmaText(name);
  const dosageForm = detectDosageForm(name, category);
  const strengths = extractStrengths(name);

  // Extract pack token like 3x10 or 30s
  let packToken: string | null = null;
  const packMatch = String(name || packing || '').match(/\b(\d+\s*[xX*×]\s*\d+|\d+\s*'?\s*s)\b/i);
  if (packMatch) {
    packToken = packMatch[1].toLowerCase().replace(/[\s']/g, '');
  }

  const dosageTokens = new Set(['tab', 'cap', 'syp', 'inj', 'drop', 'topical', 'sachet', 'inh', 'supp']);
  const modifiers: string[] = [];
  const brandTokens: string[] = [];

  const tokens = normalizedFull
    .replace(/\b\d+\s*[xX*×]\s*\d+\b/g, ' ')
    .replace(/\b\d+\s*s\b/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  for (const tok of tokens) {
    if (dosageTokens.has(tok) || NOISE_WORDS.has(tok)) continue;
    // Skip pure numbers or strength tokens
    if (/^\d+(?:\.\d+)?(?:mg|mcg|gm|g|ml|iu)?$/i.test(tok) || /^\d+[\/+]\d+$/.test(tok)) {
      continue;
    }
    if (PHARMA_MODIFIERS.has(tok)) {
      if (!modifiers.includes(tok)) modifiers.push(tok);
      continue;
    }
    if (!brandTokens.includes(tok)) {
      brandTokens.push(tok);
    }
  }

  return {
    normalizedFull,
    brandTokens,
    strengths,
    dosageForm,
    modifiers: modifiers.sort(),
    packToken,
  };
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  const dist = levenshtein(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

function strengthNumericCore(s: string): string {
  return s.replace(/(mg|mcg|gm|g|ml|iu)$/i, '').toLowerCase();
}

function compareStrengths(
  supStrengths: string[],
  itemStrengths: string[]
): { status: 'exact' | 'compatible' | 'conflict' | 'missing_one' | 'none' } {
  if (supStrengths.length === 0 && itemStrengths.length === 0) return { status: 'none' };
  if (supStrengths.length === 0 || itemStrengths.length === 0) return { status: 'missing_one' };

  const supSet = new Set(supStrengths);
  const itemSet = new Set(itemStrengths);
  if (supStrengths.length === itemStrengths.length && supStrengths.every((s) => itemSet.has(s))) {
    return { status: 'exact' };
  }

  // Compare numeric cores (e.g., 500mg vs 500 -> compatible; 500mg vs 250mg -> conflict!)
  const supCores = supStrengths.map(strengthNumericCore);
  const itemCores = itemStrengths.map(strengthNumericCore);
  const allSupInItem = supCores.every((c) => itemCores.includes(c));
  const allItemInSup = itemCores.every((c) => supCores.includes(c));
  if (allSupInItem && allItemInSup) {
    // Check unit conflict (e.g. 100mg vs 100ml)
    for (const s of supStrengths) {
      const unitS = s.replace(/^[\d./+]+/, '');
      if (!unitS) continue;
      for (const it of itemStrengths) {
        const unitI = it.replace(/^[\d./+]+/, '');
        if (unitI && strengthNumericCore(s) === strengthNumericCore(it) && unitS !== unitI) {
          return { status: 'conflict' };
        }
      }
    }
    return { status: 'compatible' };
  }

  return { status: 'conflict' };
}

export function scorePharmaMatch(
  supSig: PharmaSignature,
  itemSig: PharmaSignature,
  genericSig: PharmaSignature | null
): { score: number; reason: string; blockedReason?: string } {
  // 1. Check hard safety rules first (modifiers, dosage form, strength)
  let hardCap = 100;
  const reasons: string[] = [];
  const penalties: string[] = [];

  // Brand similarity (primary tokens)
  const supBrands = supSig.brandTokens;
  const itemBrands = itemSig.brandTokens;

  if (supBrands.length === 0 || itemBrands.length === 0) {
    return { score: 0, reason: 'Insufficient product words to compare' };
  }

  let matchedBrandScoreSum = 0;
  let strongTokenMatches = 0;
  for (const sb of supBrands) {
    let bestTokSim = 0;
    for (const ib of itemBrands) {
      const sim = tokenSimilarity(sb, ib);
      if (sim > bestTokSim) bestTokSim = sim;
    }
    matchedBrandScoreSum += bestTokSim;
    if (bestTokSim >= 0.84) strongTokenMatches += 1;
  }

  // Also check reverse coverage so extra words on Item Master (like "Panadol Extra" vs "Panadol") reduce brand score
  let reverseScoreSum = 0;
  for (const ib of itemBrands) {
    let bestTokSim = 0;
    for (const sb of supBrands) {
      const sim = tokenSimilarity(sb, ib);
      if (sim > bestTokSim) bestTokSim = sim;
    }
    reverseScoreSum += bestTokSim;
  }

  const forwardAvg = matchedBrandScoreSum / supBrands.length;
  const reverseAvg = reverseScoreSum / itemBrands.length;
  const brandScore = (forwardAvg * 0.55 + reverseAvg * 0.45) * 70; // max 70 pts from brand name

  if (strongTokenMatches === 0 && forwardAvg < 0.55) {
    // Check generic name match fallback before giving up
    if (genericSig && genericSig.brandTokens.length > 0) {
      let genMatch = 0;
      for (const sb of supBrands) {
        let best = 0;
        for (const gb of genericSig.brandTokens) {
          best = Math.max(best, tokenSimilarity(sb, gb));
        }
        genMatch += best;
      }
      if (genMatch / supBrands.length < 0.72) {
        return { score: Math.round(brandScore * 0.4), reason: 'Brand and generic name mismatch' };
      }
    } else {
      return { score: Math.round(brandScore * 0.4), reason: 'Brand name mismatch' };
    }
  }

  if (strongTokenMatches > 0) {
    reasons.push(`Brand match (${Math.round(forwardAvg * 100)}%)`);
  }

  let bonusPts = 0;

  // 2. Modifier check ("Extra", "Plus", "Forte", "DS", "SR", etc.)
  const supModStr = supSig.modifiers.join(',');
  const itemModStr = itemSig.modifiers.join(',');
  if (supModStr !== itemModStr) {
    penalties.push(
      `Variant modifier mismatch (${supSig.modifiers.join('/') || 'standard'} vs ${
        itemSig.modifiers.join('/') || 'standard'
      })`
    );
    hardCap = Math.min(hardCap, 56);
    bonusPts -= 38;
  } else if (supSig.modifiers.length > 0) {
    reasons.push(`Variant "${supSig.modifiers.join(' ')}" matched`);
    bonusPts += 10;
  } else {
    bonusPts += 4;
  }

  // 3. Dosage form check (Tablet vs Syrup vs Injection vs Drops vs Cream)
  if (supSig.dosageForm && itemSig.dosageForm) {
    if (supSig.dosageForm !== itemSig.dosageForm) {
      penalties.push(`Dosage form mismatch (${supSig.dosageForm} vs ${itemSig.dosageForm})`);
      hardCap = Math.min(hardCap, 48);
      bonusPts -= 42;
    } else {
      reasons.push(`Form ${supSig.dosageForm} matched`);
      bonusPts += 11;
    }
  } else if (supSig.dosageForm || itemSig.dosageForm) {
    // Only one has dosage form stated -> still plausible, no penalty, smaller bonus
    bonusPts += 3;
  } else {
    bonusPts += 4;
  }

  // 4. Strength check (e.g. 500mg vs 250mg)
  const strengthCheck = compareStrengths(supSig.strengths, itemSig.strengths);
  if (strengthCheck.status === 'conflict') {
    penalties.push(
      `Strength mismatch (${supSig.strengths.join('/') || '?'} vs ${itemSig.strengths.join('/') || '?'})`
    );
    hardCap = Math.min(hardCap, 52);
    bonusPts -= 40;
  } else if (strengthCheck.status === 'exact' || strengthCheck.status === 'compatible') {
    reasons.push(`Strength ${supSig.strengths.join('/')} matched`);
    bonusPts += 14;
  } else if (strengthCheck.status === 'missing_one') {
    // e.g. Supplier: "Panadol Film Coated Tab 500mg", Master: "Panadol Tab"
    // Do NOT auto-approve (keep <= 90% so user confirmation is requested)
    reasons.push('Strength omitted in Item Master (requires confirmation)');
    hardCap = Math.min(hardCap, 90);
    bonusPts += 7;
  } else {
    // Neither specifies strength
    bonusPts += 8;
  }

  // 5. Generic name boost if available
  if (genericSig && genericSig.brandTokens.length > 0) {
    const genMatches = supBrands.filter((sb) =>
      genericSig.brandTokens.some((gb) => tokenSimilarity(sb, gb) >= 0.85)
    ).length;
    if (genMatches > 0) {
      reasons.push('Generic match');
      bonusPts += 5;
    }
  }

  // 6. Pack token boost if matching
  if (supSig.packToken && itemSig.packToken && supSig.packToken === itemSig.packToken) {
    reasons.push(`Pack ${supSig.packToken} matched`);
    bonusPts += 4;
  }

  let total = Math.round(brandScore + bonusPts);
  total = Math.max(0, Math.min(hardCap, total));

  // Do not allow raw fuzzy match without exact/alias above 97 unless exact normalized brand+form+strength match
  if (penalties.length > 0) {
    return {
      score: total,
      reason: [...penalties, ...reasons].join('; '),
      blockedReason: penalties.join('; '),
    };
  }

  return {
    score: total,
    reason: reasons.length > 0 ? reasons.join('; ') : 'Fuzzy pharmaceutical similarity',
  };
}

export function classifyConfidence(confidence: number, tier: MatchTier): ReviewStatus {
  if (tier === 'exact' || tier === 'alias_supplier' || tier === 'alias_global' || tier === 'supplier_mapping') {
    return confidence >= 95 ? 'matched' : 'confirm';
  }
  if (confidence >= 95) return 'matched';
  if (confidence >= 80) return 'confirm';
  return 'review';
}

interface LoadedItemRow {
  id: number;
  item_code: string;
  item_name: string;
  generic_name: string | null;
  category: string | null;
  packing: string | null;
  barcode: string | null;
  company_name: string | null;
  purchase_price: number;
  status: string;
}

export class PurchaseItemMatcher {
  private items: LoadedItemRow[];
  private exactByNormalizedName = new Map<string, LoadedItemRow>();
  private exactByCode = new Map<string, LoadedItemRow>();
  private exactByBarcode = new Map<string, LoadedItemRow>();
  private itemSigs = new Map<number, { sig: PharmaSignature; genericSig: PharmaSignature | null }>();
  private supplierAliases = new Map<string, { itemId: number; aliasName: string }>();
  private globalAliases = new Map<string, { itemId: number; aliasName: string }>();
  private supplierMappings = new Map<string, { itemId: number; mappingName: string }>();
  private itemById = new Map<number, LoadedItemRow>();

  constructor(db: ReturnType<typeof getDatabase>, supplierId?: number | null) {
    this.items = db
      .prepare(
        `SELECT id, item_code, item_name, generic_name, category, packing, barcode, company_name,
                COALESCE(purchase_price, 0) as purchase_price, COALESCE(status, 'Active') as status
         FROM items
         ORDER BY CASE WHEN LOWER(COALESCE(status, 'Active')) = 'active' THEN 0 ELSE 1 END, id ASC`
      )
      .all() as LoadedItemRow[];

    for (const it of this.items) {
      this.itemById.set(it.id, it);
      const normName = normalizePharmaText(it.item_name);
      if (normName && !this.exactByNormalizedName.has(normName)) {
        this.exactByNormalizedName.set(normName, it);
      }
      if (it.item_code) {
        this.exactByCode.set(it.item_code.trim().toLowerCase(), it);
      }
      if (it.barcode) {
        this.exactByBarcode.set(it.barcode.trim().toLowerCase(), it);
      }
      const sig = extractPharmaSignature(it.item_name, it.category, it.packing);
      const genericSig = it.generic_name
        ? extractPharmaSignature(it.generic_name, it.category, null)
        : null;
      this.itemSigs.set(it.id, { sig, genericSig });
    }

    // Load active aliases (supplier-specific & global)
    const aliases = db
      .prepare(
        `SELECT item_id, supplier_id, supplier_item_name, normalized_item_name
         FROM item_aliases
         WHERE active = 1
         ORDER BY usage_count DESC, id DESC`
      )
      .all() as Array<{
      item_id: number;
      supplier_id: number | null;
      supplier_item_name: string;
      normalized_item_name: string;
    }>;

    for (const al of aliases) {
      const key = normalizePharmaText(al.normalized_item_name || al.supplier_item_name);
      if (!key) continue;
      if (supplierId && al.supplier_id === supplierId) {
        if (!this.supplierAliases.has(key)) {
          this.supplierAliases.set(key, { itemId: al.item_id, aliasName: al.supplier_item_name });
        }
      } else if (al.supplier_id === null) {
        if (!this.globalAliases.has(key)) {
          this.globalAliases.set(key, { itemId: al.item_id, aliasName: al.supplier_item_name });
        }
      }
    }

    // Load supplier_item_mappings if supplierId specified
    if (supplierId) {
      const mappings = db
        .prepare(
          `SELECT item_id, supplier_item_name, normalized_name
           FROM supplier_item_mappings
           WHERE supplier_id = ? AND active = 1
           ORDER BY last_used_at DESC, id DESC`
        )
        .all(supplierId) as Array<{
        item_id: number;
        supplier_item_name: string;
        normalized_name: string;
      }>;
      for (const mp of mappings) {
        const key = normalizePharmaText(mp.normalized_name || mp.supplier_item_name);
        if (key && !this.supplierMappings.has(key)) {
          this.supplierMappings.set(key, { itemId: mp.item_id, mappingName: mp.supplier_item_name });
        }
      }
    }
  }

  public match(supplierItemName: string): MatchResult {
    const cleanInput = String(supplierItemName || '').trim();
    const normInput = normalizePharmaText(cleanInput);
    const rawLower = cleanInput.toLowerCase();

    if (!normInput) {
      return {
        matchedItemId: null,
        matchedItemCode: null,
        matchedItemName: null,
        matchedGenericName: null,
        matchedCompanyName: null,
        matchedPacking: null,
        matchedPurchasePrice: null,
        confidence: 0,
        matchTier: 'unmatched',
        matchReason: 'Empty supplier item description',
        reviewStatus: 'review',
        topAlternatives: [],
      };
    }

    const toCandidate = (
      item: LoadedItemRow,
      confidence: number,
      tier: MatchTier,
      reason: string
    ): ItemMatchCandidate => ({
      itemId: item.id,
      itemCode: item.item_code,
      itemName: item.item_name,
      genericName: item.generic_name || '',
      category: item.category || '',
      packing: item.packing || '',
      companyName: item.company_name || '',
      purchasePrice: Number(item.purchase_price || 0),
      confidence,
      matchTier: tier,
      matchReason: reason,
      reviewStatus: classifyConfidence(confidence, tier),
    });

    // Build top fuzzy alternatives for UI quick-switch regardless of tier
    const supSig = extractPharmaSignature(cleanInput, null, null);
    const fuzzyScored: ItemMatchCandidate[] = [];
    for (const item of this.items) {
      const cached = this.itemSigs.get(item.id);
      if (!cached) continue;
      const { score, reason } = scorePharmaMatch(supSig, cached.sig, cached.genericSig);
      if (score >= 40) {
        fuzzyScored.push(toCandidate(item, score, 'fuzzy_ai', reason));
      }
    }
    fuzzyScored.sort((a, b) => b.confidence - a.confidence);
    const topAlternatives = fuzzyScored.slice(0, 5);

    // Tier A: Exact Item Name / Code / Barcode Match
    const exactMatch =
      this.exactByNormalizedName.get(normInput) ||
      this.exactByCode.get(rawLower) ||
      this.exactByBarcode.get(rawLower);
    if (exactMatch) {
      return {
        matchedItemId: exactMatch.id,
        matchedItemCode: exactMatch.item_code,
        matchedItemName: exactMatch.item_name,
        matchedGenericName: exactMatch.generic_name,
        matchedCompanyName: exactMatch.company_name,
        matchedPacking: exactMatch.packing,
        matchedPurchasePrice: Number(exactMatch.purchase_price || 0),
        confidence: 100,
        matchTier: 'exact',
        matchReason: 'Exact Item Master match',
        reviewStatus: 'matched',
        topAlternatives,
      };
    }

    // Tier B1: Previously Saved Supplier-Specific Alias
    const supAlias = this.supplierAliases.get(normInput);
    if (supAlias) {
      const item = this.itemById.get(supAlias.itemId);
      if (item) {
        return {
          matchedItemId: item.id,
          matchedItemCode: item.item_code,
          matchedItemName: item.item_name,
          matchedGenericName: item.generic_name,
          matchedCompanyName: item.company_name,
          matchedPacking: item.packing,
          matchedPurchasePrice: Number(item.purchase_price || 0),
          confidence: 98,
          matchTier: 'alias_supplier',
          matchReason: `Saved supplier alias ("${supAlias.aliasName}")`,
          reviewStatus: 'matched',
          topAlternatives,
        };
      }
    }

    // Tier B2: Previously Saved Global Alias
    const globAlias = this.globalAliases.get(normInput);
    if (globAlias) {
      const item = this.itemById.get(globAlias.itemId);
      if (item) {
        return {
          matchedItemId: item.id,
          matchedItemCode: item.item_code,
          matchedItemName: item.item_name,
          matchedGenericName: item.generic_name,
          matchedCompanyName: item.company_name,
          matchedPacking: item.packing,
          matchedPurchasePrice: Number(item.purchase_price || 0),
          confidence: 96,
          matchTier: 'alias_global',
          matchReason: `Saved global alias ("${globAlias.aliasName}")`,
          reviewStatus: 'matched',
          topAlternatives,
        };
      }
    }

    // Tier C: Supplier-Wise Item Name Mapping
    const supMapping = this.supplierMappings.get(normInput);
    if (supMapping) {
      const item = this.itemById.get(supMapping.itemId);
      if (item) {
        return {
          matchedItemId: item.id,
          matchedItemCode: item.item_code,
          matchedItemName: item.item_name,
          matchedGenericName: item.generic_name,
          matchedCompanyName: item.company_name,
          matchedPacking: item.packing,
          matchedPurchasePrice: Number(item.purchase_price || 0),
          confidence: 95,
          matchTier: 'supplier_mapping',
          matchReason: `Supplier historical mapping ("${supMapping.mappingName}")`,
          reviewStatus: 'matched',
          topAlternatives,
        };
      }
    }

    // Tier D: Intelligent Fuzzy Matching
    const bestFuzzy = topAlternatives[0];
    if (bestFuzzy && bestFuzzy.confidence >= 55) {
      return {
        matchedItemId: bestFuzzy.itemId,
        matchedItemCode: bestFuzzy.itemCode,
        matchedItemName: bestFuzzy.itemName,
        matchedGenericName: bestFuzzy.genericName,
        matchedCompanyName: bestFuzzy.companyName,
        matchedPacking: bestFuzzy.packing,
        matchedPurchasePrice: bestFuzzy.purchasePrice,
        confidence: bestFuzzy.confidence,
        matchTier: 'fuzzy_ai',
        matchReason: bestFuzzy.matchReason,
        reviewStatus: bestFuzzy.reviewStatus,
        topAlternatives,
      };
    }

    // Tier E: Unmatched -> Manual Selection Required
    return {
      matchedItemId: null,
      matchedItemCode: null,
      matchedItemName: null,
      matchedGenericName: null,
      matchedCompanyName: null,
      matchedPacking: null,
      matchedPurchasePrice: null,
      confidence: bestFuzzy ? bestFuzzy.confidence : 0,
      matchTier: 'unmatched',
      matchReason: bestFuzzy
        ? `No safe match (closest: ${bestFuzzy.itemName} @ ${bestFuzzy.confidence}% — ${bestFuzzy.matchReason})`
        : 'No matching item found in Item Master',
      reviewStatus: 'review',
      topAlternatives,
    };
  }
}

export function saveOrCheckItemAlias(
  db: ReturnType<typeof getDatabase>,
  params: {
    itemId: number;
    supplierId: number | null;
    supplierItemName: string;
    createdBy: string;
    confirmOverwrite?: boolean;
  }
): {
  action: 'created' | 'incremented' | 'conflict' | 'overwritten';
  existingAlias?: { id: number; itemId: number; itemName: string; supplierItemName: string };
  aliasId?: number;
} {
  const norm = normalizePharmaText(params.supplierItemName);
  if (!norm || !params.itemId) {
    throw new Error('Item ID and supplier description are required to save an alias.');
  }

  const existing = (
    params.supplierId
      ? db
          .prepare(
            `SELECT a.*, i.item_name
             FROM item_aliases a
             JOIN items i ON i.id = a.item_id
             WHERE a.normalized_item_name = ? AND a.supplier_id = ? AND a.active = 1
             LIMIT 1`
          )
          .get(norm, params.supplierId)
      : db
          .prepare(
            `SELECT a.*, i.item_name
             FROM item_aliases a
             JOIN items i ON i.id = a.item_id
             WHERE a.normalized_item_name = ? AND a.supplier_id IS NULL AND a.active = 1
             LIMIT 1`
          )
          .get(norm)
  ) as Record<string, any> | undefined;

  if (existing) {
    if (Number(existing.item_id) === Number(params.itemId)) {
      db.prepare(
        `UPDATE item_aliases SET usage_count = COALESCE(usage_count, 0) + 1, updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(existing.id);
      return { action: 'incremented', aliasId: Number(existing.id) };
    }

    if (!params.confirmOverwrite) {
      return {
        action: 'conflict',
        existingAlias: {
          id: Number(existing.id),
          itemId: Number(existing.item_id),
          itemName: String(existing.item_name || ''),
          supplierItemName: String(existing.supplier_item_name || ''),
        },
      };
    }

    db.prepare(
      `UPDATE item_aliases
       SET item_id = ?, supplier_item_name = ?, created_by = ?, usage_count = COALESCE(usage_count, 0) + 1, updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(params.itemId, params.supplierItemName.trim(), params.createdBy, existing.id);
    return { action: 'overwritten', aliasId: Number(existing.id) };
  }

  const res = db
    .prepare(
      `INSERT INTO item_aliases (
        item_id, supplier_id, supplier_item_name, normalized_item_name, created_date, created_by, active, usage_count, updated_at
      ) VALUES (?, ?, ?, ?, datetime('now', 'localtime'), ?, 1, 1, datetime('now', 'localtime'))`
    )
    .run(params.itemId, params.supplierId || null, params.supplierItemName.trim(), norm, params.createdBy);

  return { action: 'created', aliasId: Number(res.lastInsertRowid) };
}

export function checkDuplicateSupplierInvoice(
  db: ReturnType<typeof getDatabase>,
  supplierAccountId: number | null | undefined,
  supplierInvoiceNumber: string | null | undefined,
  billDate: string | null | undefined
): string | null {
  const cleanInv = String(supplierInvoiceNumber || '').trim();
  if (!supplierAccountId || !cleanInv) return null;

  const dupPurchase = db
    .prepare(
      `SELECT id, bill_number, bill_date, status, net_total
       FROM purchases
       WHERE supplier_account_id = ?
         AND LOWER(TRIM(COALESCE(supplier_invoice_number, ''))) = LOWER(?)
         AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'deleted')
       ORDER BY id DESC LIMIT 1`
    )
    .get(supplierAccountId, cleanInv) as Record<string, any> | undefined;

  if (dupPurchase) {
    return `Duplicate Invoice Warning: Supplier Invoice #${cleanInv} already exists in Purchase Bill ${dupPurchase.bill_number} (Date: ${dupPurchase.bill_date}, Net: Rs. ${Number(dupPurchase.net_total || 0).toFixed(2)}, Status: ${dupPurchase.status}).`;
  }

  // Also check if another recent import session imported the exact same supplier invoice
  const prevImport = db
    .prepare(
      `SELECT id, created_at, status
       FROM purchase_import_sessions
       WHERE supplier_account_id = ?
         AND LOWER(TRIM(COALESCE(supplier_invoice_number, ''))) = LOWER(?)
         AND status = 'imported_to_entry'
       ORDER BY id DESC LIMIT 1`
    )
    .get(supplierAccountId, cleanInv) as Record<string, any> | undefined;

  if (prevImport && (!billDate || true)) {
    return `Notice: Supplier Invoice #${cleanInv} was previously imported into Purchase Entry on ${prevImport.created_at}. Verify you are not importing the same bill twice.`;
  }

  return null;
}
