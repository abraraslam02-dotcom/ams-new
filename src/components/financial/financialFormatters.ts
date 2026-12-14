import * as XLSX from 'xlsx';

export function fmtPkr(val: unknown): string {
  const num = Number(val) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}Rs. ${Math.abs(num).toLocaleString('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtNum(val: unknown, decimals = 2): string {
  const num = Number(val) || 0;
  return num.toLocaleString('en-PK', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtPct(val: unknown): string {
  const num = Number(val) || 0;
  const sign = num > 0 ? '+' : '';
  return `${sign}${num.toFixed(2)}%`;
}

export function exportSheetsToExcel(
  sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }>,
  fileNameBase: string
): void {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const safeRows = s.rows.length > 0 ? s.rows : [{ Notice: 'No records available for selected period' }];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    const sheetTitle = s.name.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Report';
    XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  }
  const safeFile = fileNameBase.replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `${safeFile}.xlsx`);
}
