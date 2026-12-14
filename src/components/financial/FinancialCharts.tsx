import React, { useState } from 'react';
import type { AssetsBreakdown, MonthlyGrowthRow, YearlyGrowthRow } from '../../types/financialPosition';
import { fmtPkr, fmtPct } from './financialFormatters';

export const AssetsCompositionSvgBar: React.FC<{ assets: AssetsBreakdown }> = ({ assets }) => {
  const total = Math.max(1, assets.totalAssets);
  const segments = [
    { label: 'Cash in Hand', value: Math.max(0, assets.cashInHand), color: '#059669' },
    { label: 'Bank Balances', value: Math.max(0, assets.bankBalances), color: '#0284c7' },
    { label: 'Inventory / Stock (WAC)', value: Math.max(0, assets.inventoryStockValue), color: '#d97706' },
    {
      label: 'Customer & Udhar Receivables',
      value: Math.max(0, assets.customerReceivables + assets.localUdharReceivables),
      color: '#4f46e5',
    },
    {
      label: 'Fixed, Supplier Adv & Other Assets',
      value: Math.max(
        0,
        assets.supplierAdvances +
          assets.otherReceivables +
          assets.fixedAssets +
          assets.furnitureAndEquipment +
          assets.otherBusinessAssets
      ),
      color: '#475569',
    },
  ].filter((s) => s.value > 0);

  let offset = 0;
  return (
    <div className="space-y-3">
      <div className="w-full h-5 bg-slate-100 rounded-md overflow-hidden border border-slate-200 flex">
        {segments.length === 0 ? (
          <div className="w-full h-full bg-slate-200" />
        ) : (
          segments.map((seg) => {
            const pct = Math.max(0.5, (seg.value / total) * 100);
            const left = offset;
            offset += pct;
            return (
              <div
                key={seg.label}
                style={{ width: `${pct}%`, backgroundColor: seg.color }}
                title={`${seg.label}: ${fmtPkr(seg.value)} (${((seg.value / total) * 100).toFixed(1)}%)`}
                data-offset={left}
                className="h-full transition-opacity hover:opacity-85"
              />
            );
          })
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5 text-xs">
        {segments.map((seg) => (
          <div key={seg.label} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: seg.color }}
                aria-hidden="true"
              />
              <span className="text-slate-700 truncate">{seg.label}</span>
            </div>
            <span className="font-mono tabular-nums font-semibold text-slate-900 shrink-0">
              {((seg.value / total) * 100).toFixed(1)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const MonthlyGrowthSvgChart: React.FC<{
  rows: MonthlyGrowthRow[];
  title?: string;
}> = ({ rows, title = 'Sales, Profit & Net Worth Trend' }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!rows || rows.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
        No monthly trend records available yet.
      </div>
    );
  }

  const width = 760;
  const height = 250;
  const padL = 56;
  const padR = 24;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = rows.flatMap((r) => [r.netSales, r.netProfit, r.closingNetWorth, 0]);
  const maxVal = Math.max(1000, ...allVals);
  const minVal = Math.min(0, ...allVals);
  const span = Math.max(1, maxVal - minVal);

  const yPos = (val: number) => padT + ((maxVal - val) / span) * plotH;
  const zeroY = yPos(0);
  const stepX = plotW / Math.max(1, rows.length);
  const barW = Math.min(28, Math.max(8, stepX * 0.28));

  const nwPoints = rows
    .map((r, i) => `${(padL + i * stepX + stepX / 2).toFixed(1)},${yPos(r.closingNetWorth).toFixed(1)}`)
    .join(' ');

  const hovered = hoverIdx !== null ? rows[hoverIdx] : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">{title}</span>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-sky-600 inline-block rounded-xs" /> Net Sales
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-emerald-600 inline-block rounded-xs" /> Net Profit
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-slate-900 inline-block" /> Closing Net Worth
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto min-w-[540px] select-none">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = minVal + span * t;
            const y = yPos(val);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" className="font-mono">
                  {Math.abs(val) >= 1000000
                    ? `${(val / 1000000).toFixed(1)}M`
                    : Math.abs(val) >= 1000
                    ? `${(val / 1000).toFixed(0)}k`
                    : val.toFixed(0)}
                </text>
              </g>
            );
          })}
          <line x1={padL} y1={zeroY} x2={width - padR} y2={zeroY} stroke="#94a3b8" strokeWidth="1" />

          {rows.map((r, i) => {
            const cx = padL + i * stepX + stepX / 2;
            const salesY = yPos(Math.max(0, r.netSales));
            const salesH = Math.max(1, zeroY - salesY);
            const profTop = r.netProfit >= 0 ? yPos(r.netProfit) : zeroY;
            const profH = Math.max(1, Math.abs(yPos(r.netProfit) - zeroY));
            return (
              <g
                key={r.month}
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={cx - barW - 1}
                  y={salesY}
                  width={barW}
                  height={salesH}
                  rx={2}
                  fill={hoverIdx === i ? '#0369a1' : '#0284c7'}
                  opacity={0.85}
                />
                <rect
                  x={cx + 1}
                  y={profTop}
                  width={barW}
                  height={profH}
                  rx={2}
                  fill={r.netProfit >= 0 ? '#059669' : '#dc2626'}
                  opacity={0.88}
                />
                <text x={cx} y={height - 10} textAnchor="middle" fontSize="10" fill="#475569" className="font-mono">
                  {r.month}
                </text>
              </g>
            );
          })}

          <polyline fill="none" stroke="#0f172a" strokeWidth="2.2" points={nwPoints} />
          {rows.map((r, i) => {
            const cx = padL + i * stepX + stepX / 2;
            const cy = yPos(r.closingNetWorth);
            return (
              <circle
                key={`pt-${r.month}`}
                cx={cx}
                cy={cy}
                r={hoverIdx === i ? 5 : 3.2}
                fill="#0f172a"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            );
          })}
        </svg>
      </div>

      {hovered ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs">
          <span className="font-mono font-bold text-slate-900">{hovered.month}</span>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span className="text-sky-700">Sales: {fmtPkr(hovered.netSales)}</span>
            <span className={hovered.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
              Profit: {fmtPkr(hovered.netProfit)}
            </span>
            <span className="text-slate-900 font-semibold">
              Net Worth: {fmtPkr(hovered.closingNetWorth)} ({fmtPct(hovered.netWorthGrowthPct)})
            </span>
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">Hover any month bar to inspect Sales, Net Profit, and Net Worth.</p>
      )}
    </div>
  );
};

export const YearlyGrowthSvgChart: React.FC<{ rows: YearlyGrowthRow[] }> = ({ rows }) => {
  if (!rows || rows.length === 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
        No yearly data available.
      </div>
    );
  }

  const width = 760;
  const height = 240;
  const padL = 56;
  const padR = 24;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = rows.flatMap((r) => [r.closingAssets, r.closingLiabilities, r.closingNetWorth, r.netSales, 0]);
  const maxVal = Math.max(1000, ...allVals);
  const minVal = Math.min(0, ...allVals);
  const span = Math.max(1, maxVal - minVal);
  const yPos = (val: number) => padT + ((maxVal - val) / span) * plotH;
  const zeroY = yPos(0);
  const stepX = plotW / Math.max(1, rows.length);
  const barW = Math.min(34, Math.max(12, stepX * 0.2));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">Year-over-Year Financial Position & Sales</span>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-slate-800 inline-block rounded-xs" /> Total Assets
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-rose-600 inline-block rounded-xs" /> Total Liabilities
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-emerald-600 inline-block rounded-xs" /> Net Worth
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-sky-600 inline-block rounded-xs" /> Net Sales
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto min-w-[500px] select-none">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = minVal + span * t;
            const y = yPos(val);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" className="font-mono">
                  {Math.abs(val) >= 1000000
                    ? `${(val / 1000000).toFixed(1)}M`
                    : Math.abs(val) >= 1000
                    ? `${(val / 1000).toFixed(0)}k`
                    : val.toFixed(0)}
                </text>
              </g>
            );
          })}
          <line x1={padL} y1={zeroY} x2={width - padR} y2={zeroY} stroke="#94a3b8" />

          {rows.map((r, i) => {
            const cx = padL + i * stepX + stepX / 2;
            const bars = [
              { val: r.closingAssets, color: '#1e293b', dx: -barW * 1.6 },
              { val: r.closingLiabilities, color: '#dc2626', dx: -barW * 0.5 },
              { val: r.closingNetWorth, color: '#059669', dx: barW * 0.6 },
              { val: r.netSales, color: '#0284c7', dx: barW * 1.7 },
            ];
            return (
              <g key={r.year}>
                {bars.map((b, bIdx) => {
                  const top = b.val >= 0 ? yPos(b.val) : zeroY;
                  const h = Math.max(1, Math.abs(yPos(b.val) - zeroY));
                  return <rect key={bIdx} x={cx + b.dx} y={top} width={barW} height={h} rx={2} fill={b.color} />;
                })}
                <text x={cx} y={height - 10} textAnchor="middle" fontSize="11" fontWeight="600" fill="#334155" className="font-mono">
                  {r.year}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
