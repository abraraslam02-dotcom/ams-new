import { GoogleGenAI, Type } from '@google/genai';

export interface ExtractedInvoiceLine {
  pageNumber: number;
  supplierItemName: string;
  qty: number;
  bonus: number;
  discountValue: number;
  discountType: 'percent' | 'fixed_amount';
  rate: number | null;
  rawLineText: string;
  uncertain: boolean;
}

export interface InvoiceExtractionOutput {
  supplierInvoiceNumber: string | null;
  supplierInvoiceDate: string | null;
  items: ExtractedInvoiceLine[];
  engineUsed: 'gemini_ai' | 'offline_parser';
  warnings: string[];
}

const SKIP_HEADER_KEYWORDS = [
  'invoice',
  'bill no',
  'bill #',
  'date',
  'supplier',
  'customer',
  'page ',
  'grand total',
  'sub total',
  'subtotal',
  'net total',
  'net amount',
  'gross total',
  'discount total',
  'advance tax',
  'gst',
  'item name',
  'product name',
  'description',
  'particulars',
  'qty bonus',
  'sr#',
  'sr no',
  's.no',
  'thank you',
  'address',
  'phone',
  'ntn',
  'strn',
  'signature',
  'authorized',
];

function isLikelyHeaderOrFooter(line: string): boolean {
  const lower = line.toLowerCase().trim();
  if (!lower || lower.length < 3) return true;
  if (/^[-=_*#.\s]+$/.test(lower)) return true;

  // Reject pure number lines
  if (/^[\d\s.,/+-]+$/.test(lower)) return true;

  // Reject header / footer summary lines unless they also look like a medicine row
  for (const kw of SKIP_HEADER_KEYWORDS) {
    if (lower.startsWith(kw) || (lower.includes(kw) && !/\b(tab|cap|syp|inj|mg|ml|drop|cream)\b/i.test(lower))) {
      return true;
    }
  }
  return false;
}

export function extractInvoiceMetadataFromText(rawText: string): {
  supplierInvoiceNumber: string | null;
  supplierInvoiceDate: string | null;
} {
  const text = String(rawText || '');
  let supplierInvoiceNumber: string | null = null;
  let supplierInvoiceDate: string | null = null;

  const invMatch = text.match(
    /(?:inv(?:oice)?|bill|memo|doc)\s*(?:no|num|number|#|:)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9\-\/]{1,22})/i
  );
  if (invMatch) {
    const cand = invMatch[1].trim();
    if (!/^(date|total|amount|page|qty)$/i.test(cand)) {
      supplierInvoiceNumber = cand;
    }
  }

  // Match YYYY-MM-DD or DD-MM-YYYY or DD/MM/YYYY
  const isoMatch = text.match(/\b(20\d{2}[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12]\d|3[01]))\b/);
  if (isoMatch) {
    const parts = isoMatch[1].split(/[-/]/);
    supplierInvoiceDate = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
  } else {
    const dmyMatch = text.match(/\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b/);
    if (dmyMatch) {
      supplierInvoiceDate = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    }
  }

  return { supplierInvoiceNumber, supplierInvoiceDate };
}

/**
 * Offline structured invoice line parser for OCR text, PDF text, and WhatsApp / Excel pasted lists.
 * Preserves original supplier item names and cleanly separates Qty, Bonus, and Discount (% vs Rs.).
 */
export function parseRawInvoiceTextToLines(
  pages: Array<{ pageNumber: number; text: string }>
): InvoiceExtractionOutput {
  const items: ExtractedInvoiceLine[] = [];
  const warnings: string[] = [];
  let supplierInvoiceNumber: string | null = null;
  let supplierInvoiceDate: string | null = null;

  for (const page of pages) {
    const pageText = String(page.text || '');
    const meta = extractInvoiceMetadataFromText(pageText);
    if (!supplierInvoiceNumber && meta.supplierInvoiceNumber) {
      supplierInvoiceNumber = meta.supplierInvoiceNumber;
    }
    if (!supplierInvoiceDate && meta.supplierInvoiceDate) {
      supplierInvoiceDate = meta.supplierInvoiceDate;
    }

    const rawLines = pageText.split(/\r?\n/);
    for (const rawLineOrig of rawLines) {
      const line = rawLineOrig.trim();
      if (isLikelyHeaderOrFooter(line)) continue;

      // Strip leading serial numbers like "1.", "01)", "1 -"
      let working = line.replace(/^\s*(?:\d{1,3})\s*[.)\-|]\s+/, '').trim();
      if (!working || working.length < 3) continue;

      let qty = 0;
      let bonus = 0;
      let discountValue = 0;
      let discountType: 'percent' | 'fixed_amount' = 'percent';
      let rate: number | null = null;
      let uncertain = false;

      // Strategy 1: Explicit key-value patterns (e.g. "Qty: 20 Bonus: 2 Disc: Rs. 50" or "Disc 10%")
      const hasExplicitTags = /\b(qty|qnty|bonus|free|bns|disc|discount|rate|tp)\b\s*[:=-]?/i.test(working);

      if (hasExplicitTags) {
        const qtyTag = working.match(/\b(?:qty|qnty)\s*[:=-]?\s*(\d+(?:\.\d+)?)(?:\s*\+\s*(\d+(?:\.\d+)?))?/i);
        if (qtyTag) {
          qty = Number(qtyTag[1]) || 0;
          if (qtyTag[2]) bonus = Number(qtyTag[2]) || 0;
        }
        const bonusTag = working.match(/\b(?:bonus|bns|free)\s*[:=-]?\s*(\d+(?:\.\d+)?)/i);
        if (bonusTag) {
          bonus = Number(bonusTag[1]) || 0;
        }
        const discRsTag = working.match(/\b(?:disc(?:ount)?)\s*[:=-]?\s*(?:rs\.?|pkr)\s*(\d+(?:\.\d+)?)/i);
        const discPctTag = working.match(/\b(?:disc(?:ount)?)\s*[:=-]?\s*(\d+(?:\.\d+)?)\s*%/i);
        if (discRsTag) {
          discountType = 'fixed_amount';
          discountValue = Number(discRsTag[1]) || 0;
        } else if (discPctTag) {
          discountType = 'percent';
          discountValue = Number(discPctTag[1]) || 0;
        }
        const rateTag = working.match(/\b(?:rate|tp|price)\s*[:=-]?\s*(?:rs\.?\s*)?(\d+(?:\.\d+)?)/i);
        if (rateTag) {
          rate = Number(rateTag[1]) || null;
        }

        // Remove extracted tag segments to isolate original Supplier Item Name
        const cleanedName = working
          .replace(/\b(?:qty|qnty|bonus|bns|free|disc(?:ount)?|rate|tp|price)\s*[:=-]?\s*(?:rs\.?|pkr)?\s*\d+(?:\.\d+)?(?:\s*\+\s*\d+(?:\.\d+)?)?\s*%?/gi, ' ')
          .replace(/[|,\t]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (cleanedName.length >= 2) {
          items.push({
            pageNumber: page.pageNumber,
            supplierItemName: cleanedName,
            qty,
            bonus,
            discountValue,
            discountType,
            rate,
            rawLineText: line,
            uncertain: qty <= 0,
          });
          continue;
        }
      }

      // Strategy 2: Pipe / Tab / Multi-space columns
      let cols: string[] = [];
      if (working.includes('|')) {
        cols = working.split('|').map((c) => c.trim()).filter(Boolean);
      } else if (working.includes('\t')) {
        cols = working.split('\t').map((c) => c.trim()).filter(Boolean);
      } else if (/\s{2,}/.test(working)) {
        cols = working.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
      }

      if (cols.length >= 2) {
        // First non-numeric descriptive column is supplierItemName
        const nameColIdx = cols.findIndex((c) => /[a-zA-Z]{2,}/.test(c));
        if (nameColIdx >= 0) {
          const itemName = cols[nameColIdx];
          const trailingCols = cols.slice(nameColIdx + 1);
          const numericCols: number[] = [];

          for (const col of trailingCols) {
            const rsMatch = col.match(/^(?:rs\.?|pkr)\s*(\d+(?:\.\d+)?)(?:\/-)?$/i);
            const pctMatch = col.match(/^(\d+(?:\.\d+)?)\s*%$/);
            const plusMatch = col.match(/^(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)$/);
            const numMatch = col.match(/^(\d+(?:\.\d+)?)$/);

            if (rsMatch) {
              discountType = 'fixed_amount';
              discountValue = Number(rsMatch[1]) || 0;
            } else if (pctMatch) {
              discountType = 'percent';
              discountValue = Number(pctMatch[1]) || 0;
            } else if (plusMatch) {
              qty = Number(plusMatch[1]) || 0;
              bonus = Number(plusMatch[2]) || 0;
            } else if (numMatch) {
              numericCols.push(Number(numMatch[1]));
            }
          }

          if (qty === 0 && numericCols.length >= 1) {
            qty = numericCols[0];
            if (bonus === 0 && numericCols.length >= 2 && numericCols[1] <= qty) {
              // Heuristic: in tabular invoices like Item | Qty | Bonus | Rate/Disc,
              // if 2nd number <= qty and reasonable integer, treat as bonus only if small/int, else rate if decimals or >= 3 cols
              if (trailingCols.length >= 3 || (Number.isInteger(numericCols[1]) && numericCols[1] < 100 && numericCols.length === 2)) {
                bonus = numericCols[1];
              } else {
                rate = numericCols[1];
              }
            } else if (numericCols.length >= 2 && rate === null) {
              rate = numericCols[1];
            }
            if (numericCols.length >= 3 && rate === null) {
              rate = numericCols[2];
            }
          }

          if (qty <= 0) uncertain = true;

          items.push({
            pageNumber: page.pageNumber,
            supplierItemName: itemName,
            qty,
            bonus,
            discountValue,
            discountType,
            rate,
            rawLineText: line,
            uncertain,
          });
          continue;
        }
      }

      // Strategy 3: Inline trailing tokens (e.g. "Panadol Film Coated Tab 500mg 100+10 5%" or "Rigix Tab 50 5 Rs. 50")
      let remainder = working;

      // Trailing fixed discount Rs. XX
      const endRsDisc = remainder.match(/(?:rs\.?|pkr)\s*(\d+(?:\.\d+)?)(?:\/-)?\s*$/i);
      if (endRsDisc) {
        discountType = 'fixed_amount';
        discountValue = Number(endRsDisc[1]) || 0;
        remainder = remainder.slice(0, endRsDisc.index).trim();
      } else {
        // Trailing percentage discount XX%
        const endPctDisc = remainder.match(/(\d+(?:\.\d+)?)\s*%\s*$/);
        if (endPctDisc) {
          discountType = 'percent';
          discountValue = Number(endPctDisc[1]) || 0;
          remainder = remainder.slice(0, endPctDisc.index).trim();
        }
      }

      // Trailing qty+bonus (e.g., 100+10 or 20+2)
      const endPlusQty = remainder.match(/\s+(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)\s*$/);
      if (endPlusQty) {
        qty = Number(endPlusQty[1]) || 0;
        bonus = Number(endPlusQty[2]) || 0;
        remainder = remainder.slice(0, endPlusQty.index).trim();
      } else {
        // Trailing numbers: e.g. "100 10" or "50"
        const endTwoNums = remainder.match(/\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*$/);
        if (endTwoNums) {
          qty = Number(endTwoNums[1]) || 0;
          bonus = Number(endTwoNums[2]) || 0;
          remainder = remainder.slice(0, endTwoNums.index).trim();
        } else {
          const endOneNum = remainder.match(/\s+(\d+(?:\.\d+)?)\s*$/);
          if (endOneNum) {
            qty = Number(endOneNum[1]) || 0;
            remainder = remainder.slice(0, endOneNum.index).trim();
          } else {
            uncertain = true;
          }
        }
      }

      if (/[a-zA-Z]{2,}/.test(remainder) && remainder.length >= 2) {
        items.push({
          pageNumber: page.pageNumber,
          supplierItemName: remainder,
          qty,
          bonus,
          discountValue,
          discountType,
          rate,
          rawLineText: line,
          uncertain,
        });
      }
    }
  }

  if (items.length === 0) {
    warnings.push(
      'No tabular item rows were auto-detected from text. You can add rows manually or inspect the raw OCR text.'
    );
  }

  return {
    supplierInvoiceNumber,
    supplierInvoiceDate,
    items,
    engineUsed: 'offline_parser',
    warnings,
  };
}

/**
 * Optional Server-Side Gemini Document Understanding (only when GEMINI_API_KEY is available and user permits AI).
 * Strictly preserves original supplier descriptions, separates paid Qty vs Bonus Qty, and identifies % vs Rs. discounts.
 */
export async function extractInvoiceWithGeminiAI(files: Array<{
  fileName: string;
  mimeType: string;
  base64Data: string;
  pageNumber?: number;
}>): Promise<InvoiceExtractionOutput> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_UNAVAILABLE');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];

  files.forEach((file, idx) => {
    const cleanBase64 = file.base64Data.includes(',')
      ? file.base64Data.split(',')[1]
      : file.base64Data;
    parts.push({
      text: `Document / Page ${file.pageNumber ?? idx + 1} (${file.fileName}):`,
    });
    parts.push({
      inlineData: {
        mimeType: file.mimeType || 'image/jpeg',
        data: cleanBase64,
      },
    });
  });

  parts.push({
    text: `Extract every purchase line item from these pharmaceutical supplier invoice page(s) or WhatsApp order images.
Rules:
1. Preserve the EXACT supplier item description appearing on the invoice in "supplierItemName" (do not rewrite or drop strengths/dosage forms).
2. Extract purchased paid quantity in "qty" and free/bonus quantity separately in "bonus". Never add bonus into qty. If invoice shows "10+1", qty=10 and bonus=1.
3. Extract discount accurately: if percentage (e.g. 5%, 10%), set discountType="percent" and discountValue=number; if fixed currency amount (e.g. Rs. 50, 50/-), set discountType="fixed_amount" and discountValue=number. If no discount is listed, set discountValue=0 and discountType="percent".
4. Never invent missing numbers. If a value is smudged/unreadable/missing, set uncertain=true and use 0 for unreadable numeric fields.
5. Also extract supplierInvoiceNumber and supplierInvoiceDate (YYYY-MM-DD) if visible on the header.`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction:
        'You are a high-precision pharmaceutical invoice data extractor for a pharmacy ERP. Return strictly structured JSON matching the schema.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          supplierInvoiceNumber: {
            type: Type.STRING,
            description: 'Supplier invoice or bill number if clearly printed, else empty string.',
          },
          supplierInvoiceDate: {
            type: Type.STRING,
            description: 'Invoice date in YYYY-MM-DD format if clearly printed, else empty string.',
          },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                pageNumber: { type: Type.INTEGER },
                supplierItemName: { type: Type.STRING },
                qty: { type: Type.NUMBER },
                bonus: { type: Type.NUMBER },
                discountValue: { type: Type.NUMBER },
                discountType: { type: Type.STRING, description: 'percent or fixed_amount' },
                rate: { type: Type.NUMBER, description: 'Unit purchase rate if printed, else 0' },
                rawLineText: { type: Type.STRING },
                uncertain: { type: Type.BOOLEAN },
              },
              required: ['supplierItemName', 'qty', 'bonus', 'discountValue', 'discountType'],
            },
          },
        },
        required: ['items'],
      },
    },
  });

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson) as {
    supplierInvoiceNumber?: string;
    supplierInvoiceDate?: string;
    items?: Array<any>;
  };

  const extractedItems: ExtractedInvoiceLine[] = (parsed.items || [])
    .filter((it) => String(it?.supplierItemName || '').trim().length > 0)
    .map((it, idx) => ({
      pageNumber: Number(it.pageNumber) || 1,
      supplierItemName: String(it.supplierItemName).trim(),
      qty: Math.max(0, Number(it.qty) || 0),
      bonus: Math.max(0, Number(it.bonus) || 0),
      discountValue: Math.max(0, Number(it.discountValue) || 0),
      discountType:
        String(it.discountType || '').toLowerCase() === 'fixed_amount' ? 'fixed_amount' : 'percent',
      rate: Number(it.rate) > 0 ? Number(it.rate) : null,
      rawLineText: String(it.rawLineText || `${idx + 1}. ${it.supplierItemName}`),
      uncertain: Boolean(it.uncertain) || !(Number(it.qty) > 0),
    }));

  return {
    supplierInvoiceNumber: parsed.supplierInvoiceNumber?.trim() || null,
    supplierInvoiceDate: parsed.supplierInvoiceDate?.trim() || null,
    items: extractedItems,
    engineUsed: 'gemini_ai',
    warnings: [],
  };
}
