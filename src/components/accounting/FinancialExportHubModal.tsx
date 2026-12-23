import React, { useState } from 'react';
import { Download, Printer, FileSpreadsheet, FileText, CheckCircle2, ShieldCheck, X, Layers, FolderOpen } from 'lucide-react';
import { api } from '../../services/api';
import { getPakistanDateISO } from '../../utils/formatters';

interface FinancialExportHubModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FinancialExportHubModal: React.FC<FinancialExportHubModalProps> = ({ isOpen, onClose }) => {
  const [loadingReport, setLoadingReport] = useState<string | null>(null);
  const [exportingAll, setExportingAll] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<'excel' | 'pdf'>('excel');
  const [targetDirectoryHandle, setTargetDirectoryHandle] = useState<any | null>(null);
  const [directoryName, setDirectoryName] = useState<string>('Default Downloads / Browser Folder');

  if (!isOpen) return null;

  const handlePickDirectory = async () => {
    try {
      if (typeof (window as any).showDirectoryPicker === 'function') {
        const handle = await (window as any).showDirectoryPicker();
        setTargetDirectoryHandle(handle);
        setDirectoryName(handle.name ? `Folder: ${handle.name}` : 'Selected Custom Folder');
        setSuccessMsg(`Successfully selected export folder: ${handle.name || 'Custom Folder'}`);
      } else {
        alert('Directory picker (Folder selection) is supported in desktop Chrome/Edge browsers. On mobile, files save to your phone downloads folder.');
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error(err);
      }
    }
  };

  const fetchReportData = async (reportType: string) => {
    if (reportType === 'customer-outstanding') {
      const res = await api.getFinancialReport('customer-outstanding');
      const ledgerRows = (res?.rows || []).map((r: any) => ({
        section: 'Customer Ledger',
        account_code: r.account_code || '',
        account_name: r.account_name || '',
        account_group: r.account_group || '',
        amount: Number(r.net_receivable || 0),
      }));
      const luRows = (res?.localUdharRows || []).map((lu: any) => ({
        section: 'Local Udhar Register',
        account_code: lu.account_code || '',
        account_name: lu.person_name || '',
        account_group: lu.mobile_number || 'Local Udhar',
        amount: Number(lu.current_balance || 0),
      }));
      const otherRows = (res?.otherReceivableRows || []).map((o: any) => ({
        section: 'Other Receivable',
        account_code: o.account_code || '',
        account_name: o.account_name || '',
        account_group: o.category || '',
        amount: Number(o.amount || 0),
      }));
      return {
        title: 'Customer & Receivable Outstanding Report',
        rows: [...ledgerRows, ...luRows, ...otherRows],
        headers: ['Section', 'Account Code', 'Account / Person Name', 'Group / Category', 'Net Receivable (PKR)'],
      };
    } else if (reportType === 'supplier-outstanding') {
      const res = await api.getFinancialReport('supplier-outstanding');
      const supRows = (res?.rows || []).map((r: any) => ({
        section: 'Supplier Ledger',
        account_code: r.account_code || '',
        account_name: r.account_name || '',
        account_group: r.account_group || '',
        amount: Number(r.net_payable || 0),
      }));
      const otherRows = (res?.otherPayableRows || []).map((o: any) => ({
        section: 'Other Payable',
        account_code: o.account_code || '',
        account_name: o.account_name || '',
        account_group: o.category || '',
        amount: Number(o.amount || 0),
      }));
      return {
        title: 'Supplier & Payable Outstanding Report',
        rows: [...supRows, ...otherRows],
        headers: ['Section', 'Account Code', 'Account Name', 'Group / Category', 'Net Payable (PKR)'],
      };
    } else if (reportType === 'local-udhar') {
      const res = await api.getLocalUdharRegister();
      const persons = res?.persons || res?.items || res?.data || [];
      return {
        title: 'Local Udhar Sheet',
        rows: persons,
        headers: ['Person Name', 'Mobile', 'Total Udhar (PKR)', 'Total Received (PKR)', 'Balance (PKR)', 'Status'],
      };
    } else if (reportType === 'balance-sheet') {
      const res = await api.getFinancialReport('balance-sheet');
      const bs = res?.balanceSheet || {};
      const assetRows = (bs.assetRows || []).map((r: any) => ({ ...r, category: 'Asset' }));
      const liabRows = (bs.liabilityRows || []).map((r: any) => ({ ...r, category: 'Liability' }));
      const eqRows = (bs.equityRows || []).map((r: any) => ({ ...r, category: 'Equity' }));
      if (bs.retainedNetProfit !== undefined) {
        eqRows.push({
          category: 'Equity',
          account_code: 'P&L-NET',
          account_name: 'Current Period Retained Net Profit / (Loss)',
          amount: Number(bs.retainedNetProfit || 0),
        });
      }
      return {
        title: 'Balance Sheet Statement',
        rows: [...assetRows, ...liabRows, ...eqRows],
        headers: ['Financial Pillar', 'Account Code', 'Account Name', 'Amount (PKR)'],
      };
    }
    return { title: reportType, rows: [], headers: [] };
  };

  const saveFileToDestination = async (filename: string, content: string | Blob, mimeType: string) => {
    if (targetDirectoryHandle && typeof targetDirectoryHandle.getFileHandle === 'function') {
      try {
        const fileHandle = await targetDirectoryHandle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(content);
        await writable.close();
        return true;
      } catch (err) {
        console.error('Failed to write to chosen directory, falling back to download:', err);
      }
    }
    // Fallback to standard browser download
    const blob = typeof content === 'string' ? new Blob([content], { type: mimeType }) : content;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  };

  const handleExportSingle = async (reportType: string, title: string) => {
    try {
      setLoadingReport(reportType);
      setSuccessMsg(null);
      const data = await fetchReportData(reportType);
      const fileSlug = title.replace(/\s+/g, '_');

      if (selectedFormat === 'excel') {
        const csvLines = [
          `"Abrar Medical Store - ${data.title}"`,
          `"Exported On: ${getPakistanDateISO()}"`,
          '',
          data.headers.join(','),
        ];

        for (const r of data.rows) {
          if (reportType === 'customer-outstanding' || reportType === 'supplier-outstanding') {
            csvLines.push([
              `"${r.section || ''}"`,
              `"${r.account_code || ''}"`,
              `"${String(r.account_name || '').replace(/"/g, '""')}"`,
              `"${r.account_group || ''}"`,
              Number(r.amount || 0).toFixed(2),
            ].join(','));
          } else if (reportType === 'local-udhar') {
            csvLines.push([
              `"${String(r.person_name || r.customer_name || '').replace(/"/g, '""')}"`,
              `"${r.mobile_number || r.phone || ''}"`,
              Number(r.total_udhar || 0).toFixed(2),
              Number(r.total_received || 0).toFixed(2),
              Number(r.current_balance ?? r.amount ?? 0).toFixed(2),
              `"${r.status || 'Active'}"`,
            ].join(','));
          } else if (reportType === 'balance-sheet') {
            csvLines.push([
              `"${r.category || ''}"`,
              `"${r.account_code || ''}"`,
              `"${String(r.account_name || '').replace(/"/g, '""')}"`,
              Number(r.amount ?? r.signed_closing ?? 0).toFixed(2),
            ].join(','));
          }
        }

        const csvContent = csvLines.join('\n');
        await saveFileToDestination(`${fileSlug}_${getPakistanDateISO()}.csv`, csvContent, 'text/csv;charset=utf-8;');
        setSuccessMsg(`Successfully exported ${data.title} to Excel (.csv)!`);
      } else {
        // PDF / Print view
        const rowsHtml = data.rows.map((r: any, idx: number) => {
          if (reportType === 'customer-outstanding' || reportType === 'supplier-outstanding') {
            return `<tr>
              <td style="border:1px solid #cbd5e1; padding:6px; text-align:center;">${idx + 1}</td>
              <td style="border:1px solid #cbd5e1; padding:6px;">${r.section || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; font-family:monospace;">${r.account_code || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; font-weight:bold;">${r.account_name || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px;">${r.account_group || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; text-align:right; font-family:monospace; font-weight:bold;">Rs. ${Number(r.amount || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}</td>
            </tr>`;
          } else if (reportType === 'local-udhar') {
            return `<tr>
              <td style="border:1px solid #cbd5e1; padding:6px; text-align:center;">${idx + 1}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; font-weight:bold;">${r.person_name || r.customer_name || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; font-family:monospace;">${r.mobile_number || r.phone || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; text-align:right; font-family:monospace;">Rs. ${Number(r.total_udhar || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; text-align:right; font-family:monospace;">Rs. ${Number(r.total_received || 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; text-align:right; font-family:monospace; font-weight:bold;">Rs. ${Number(r.current_balance ?? r.amount ?? 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}</td>
              <td style="border:1px solid #cbd5e1; padding:6px;">${r.status || 'Active'}</td>
            </tr>`;
          } else if (reportType === 'balance-sheet') {
            return `<tr>
              <td style="border:1px solid #cbd5e1; padding:6px; text-align:center;">${idx + 1}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; font-weight:bold; color:${r.category === 'Asset' ? '#047857' : r.category === 'Liability' ? '#b91c1c' : '#1d4ed8'};">${r.category || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; font-family:monospace;">${r.account_code || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; font-weight:bold;">${r.account_name || ''}</td>
              <td style="border:1px solid #cbd5e1; padding:6px; text-align:right; font-family:monospace; font-weight:bold;">Rs. ${Number(r.amount ?? r.signed_closing ?? 0).toLocaleString('en-PK', { minimumFractionDigits: 2 })}</td>
            </tr>`;
          }
          return '';
        }).join('');

        const printWindow = window.open('', '_blank');
        if (!printWindow) {
          alert('Please allow popups to generate PDF statements.');
          return;
        }

        printWindow.document.write(`
          <!DOCTYPE html>
          <html>
          <head>
            <title>Abrar Medical Store - ${data.title}</title>
            <style>
              body { font-family: Arial, sans-serif; font-size: 12px; color: #1e293b; margin: 20px; }
              .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 15px; }
              .header h1 { font-size: 18px; margin: 0; color: #0f172a; text-transform: uppercase; }
              .header p { font-size: 11px; color: #64748b; margin: 3px 0; }
              table { width: 100%; border-collapse: collapse; margin-top: 10px; }
              th { background: #0f172a; color: white; padding: 7px; font-size: 11px; text-align: left; }
              .footer { margin-top: 30px; display: flex; justify-content: space-between; font-size: 11px; color: #64748b; }
            </style>
          </head>
          <body>
            <div class="header">
              <h1>ABRAR MEDICAL STORE</h1>
              <p>Official ${data.title}</p>
              <p>Generated On: ${getPakistanDateISO()}</p>
            </div>
            <table>
              <thead>
                <tr>
                  <th style="width: 40px; text-align: center;">#</th>
                  ${data.headers.map(h => `<th>${h}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
            <div class="footer">
              <div>Authorized Signature: ______________________</div>
              <div>Double-Entry ERP Verified Statement</div>
            </div>
            <script>
              window.onload = function() { window.print(); };
            </script>
          </body>
          </html>
        `);
        printWindow.document.close();
        setSuccessMsg(`Successfully generated PDF print view for ${data.title}!`);
      }
    } catch (err: any) {
      alert(`Export failed: ${err.message || err}`);
    } finally {
      setLoadingReport(null);
    }
  };

  const handleExportAllAtOnce = async () => {
    try {
      setExportingAll(true);
      setSuccessMsg(null);

      const reports = [
        { type: 'customer-outstanding', title: 'Customer_Outstanding' },
        { type: 'supplier-outstanding', title: 'Supplier_Outstanding' },
        { type: 'local-udhar', title: 'Local_Udhar_Sheet' },
        { type: 'balance-sheet', title: 'Balance_Sheet' },
      ];

      for (const rep of reports) {
        await handleExportSingle(rep.type, rep.title);
        await new Promise((r) => setTimeout(r, 400));
      }

      setSuccessMsg(`Successfully exported all 4 statements as ${selectedFormat.toUpperCase()} at once!`);
    } catch (err: any) {
      alert(`Batch export failed: ${err.message || err}`);
    } finally {
      setExportingAll(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="bg-white w-full max-w-3xl rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center">
              <Download className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">Financial & Account Reports Export Hub</h2>
              <p className="text-xs text-slate-400">Choose format, select target folder path, and export instantly</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Format & Path Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-slate-50 rounded-lg border border-slate-200">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">1. Select Export Format:</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedFormat('excel')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                    selectedFormat === 'excel'
                      ? 'bg-emerald-800 text-white border-emerald-900 shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  📊 Excel (.csv)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedFormat('pdf')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                    selectedFormat === 'pdf'
                      ? 'bg-indigo-800 text-white border-indigo-900 shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  📄 PDF / Print View
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">2. Target Path / Folder:</label>
              <div className="flex items-center gap-2">
                <div className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-800 truncate" title={directoryName}>
                  📂 {directoryName}
                </div>
                <button
                  type="button"
                  onClick={handlePickDirectory}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Browse Path
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <h3 className="text-xs font-bold text-slate-900 uppercase">Available Reports (Customer, Supplier, Udhar, Balance Sheet)</h3>
            <button
              type="button"
              onClick={handleExportAllAtOnce}
              disabled={exportingAll}
              className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Layers className="w-3.5 h-3.5" />
              {exportingAll ? 'Exporting All...' : `Export All 4 as ${selectedFormat.toUpperCase()} at Once`}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3">
            
            {/* 1. Customer Outstanding */}
            <div className="p-3.5 bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-3 hover:border-emerald-500 transition-all shadow-2xs">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">1. Customer Outstanding Report</h3>
                  <p className="text-xs text-slate-500">All customer party ledger balances and total receivables</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleExportSingle('customer-outstanding', 'Customer_Outstanding')}
                disabled={loadingReport === 'customer-outstanding'}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                {loadingReport === 'customer-outstanding' ? 'Exporting...' : `Export as ${selectedFormat.toUpperCase()}`}
              </button>
            </div>

            {/* 2. Supplier Outstanding */}
            <div className="p-3.5 bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-3 hover:border-emerald-500 transition-all shadow-2xs">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-800 flex items-center justify-center shrink-0 mt-0.5">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">2. Supplier Outstanding Report</h3>
                  <p className="text-xs text-slate-500">Supplier payable balances, bills, and outstanding dues</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleExportSingle('supplier-outstanding', 'Supplier_Outstanding')}
                disabled={loadingReport === 'supplier-outstanding'}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                {loadingReport === 'supplier-outstanding' ? 'Exporting...' : `Export as ${selectedFormat.toUpperCase()}`}
              </button>
            </div>

            {/* 3. Local Udhar Sheet */}
            <div className="p-3.5 bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-3 hover:border-emerald-500 transition-all shadow-2xs">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">3. Local Udhar Sheet</h3>
                  <p className="text-xs text-slate-500">Local customer credit and walk-in udhar ledger register</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleExportSingle('local-udhar', 'Local_Udhar_Sheet')}
                disabled={loadingReport === 'local-udhar'}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                {loadingReport === 'local-udhar' ? 'Exporting...' : `Export as ${selectedFormat.toUpperCase()}`}
              </button>
            </div>

            {/* 4. Balance Sheet */}
            <div className="p-3.5 bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-3 hover:border-emerald-500 transition-all shadow-2xs">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-blue-100 text-blue-800 flex items-center justify-center shrink-0 mt-0.5">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">4. Balance Sheet Statement</h3>
                  <p className="text-xs text-slate-500">Assets, Liabilities, Equity, and double-entry financial position</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleExportSingle('balance-sheet', 'Balance_Sheet')}
                disabled={loadingReport === 'balance-sheet'}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                {loadingReport === 'balance-sheet' ? 'Exporting...' : `Export as ${selectedFormat.toUpperCase()}`}
              </button>
            </div>

          </div>

          <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-lg text-xs text-blue-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
            <span>Select your preferred format (Excel or PDF), choose your target folder path using <b>Browse Path</b>, and click export!</span>
          </div>

        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
