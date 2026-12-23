import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Layers,
  MapPin,
  RotateCcw,
  Award,
  TrendingUp,
  ArrowUpRight,
} from 'lucide-react';
import { NavTabId } from '../layout/Sidebar';
import { formatPKR } from '../../utils/formatters';

export type SalesChartMode = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type ProfitChartMode = 'monthly' | 'daily' | 'byAccount' | 'byItem';

interface DashboardChartsProps {
  data: any;
  startDate: string;
  endDate: string;
  reducedMotion: boolean;
  onSelectTab: (tab: NavTabId) => void;
}

function formatShortCurrency(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(val / 1_000).toFixed(0)}k`;
  return `${Math.round(val)}`;
}

export const DashboardCharts: React.FC<DashboardChartsProps> = ({
  data,
  startDate,
  endDate,
  reducedMotion,
  onSelectTab,
}) => {
  const [salesMode, setSalesMode] = useState<SalesChartMode>('monthly');
  const [profitMode, setProfitMode] = useState<ProfitChartMode>('monthly');
  const [hoveredSalesIdx, setHoveredSalesIdx] = useState<number | null>(null);
  const [hoveredPvsIdx, setHoveredPvsIdx] = useState<number | null>(null);
  const [hoveredSvrIdx, setHoveredSvrIdx] = useState<number | null>(null);
  const [hoveredProfitIdx, setHoveredProfitIdx] = useState<number | null>(null);

  const cards = data?.summaryCards || {};

  const salesSeries: Array<{ label: string; sales: number; count: number }> = useMemo(() => {
    const selected = data?.salesGraph?.[salesMode] || [];
    if (selected.length > 0) return selected;
    if (salesMode === 'monthly' && (data?.salesGraph?.daily?.length || 0) > 0) {
      return data.salesGraph.daily;
    }
    return selected;
  }, [data, salesMode]);

  const townWiseSales: Array<{ townName: string; invoiceCount: number; totalSales: number }> =
    data?.townWiseSales || [];

  const purchaseVsSalesSeries: Array<{
    label: string;
    sales: number;
    purchases: number;
    netDifference: number;
  }> = data?.purchaseVsSales || [];

  const salesVsReturnsSeries: Array<{
    label: string;
    sales: number;
    returns: number;
    netSales: number;
    salesCount: number;
    returnsCount: number;
  }> = data?.salesVsReturns || [];

  const topSellingItems: Array<{
    itemId: number;
    itemCode: string;
    itemName: string;
    companyName?: string;
    unitsSold: number;
    invoiceCount: number;
    netRevenue: number;
    grossProfit: number;
  }> = data?.tables?.topSellingItems || [];

  const hasReliableCostData = Boolean(
    data?.profitAnalysis?.hasReliableCostData ?? cards?.hasReliableCostData
  );

  const profitSeries: Array<{
    label: string;
    revenue: number;
    cost: number;
    grossProfit: number;
    marginPercent: number;
    accountCode?: string;
    itemCode?: string;
    hasReliableCost?: boolean;
  }> = useMemo(() => data?.profitAnalysis?.[profitMode] || [], [data, profitMode]);

  const hasReliableMonthlyProfit = useMemo(() => {
    const monthly = data?.profitAnalysis?.monthly || [];
    return hasReliableCostData && monthly.some((m: any) => m.hasReliableCost !== false);
  }, [data, hasReliableCostData]);

  // SVG Trend Geometry for Sales Trend
  const salesGeometry = useMemo(() => {
    const width = 560;
    const height = 190;
    const padX = 32;
    const padTop = 18;
    const padBottom = 26;
    const plotW = width - padX * 2;
    const plotH = height - padTop - padBottom;
    const maxVal = Math.max(1, ...salesSeries.map((s) => Number(s.sales || 0)));

    const points = salesSeries.map((item, idx) => {
      const x =
        salesSeries.length === 1
          ? padX + plotW / 2
          : padX + (idx / (salesSeries.length - 1)) * plotW;
      const y = padTop + plotH - (Number(item.sales || 0) / maxVal) * plotH;
      return { x, y, ...item };
    });

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    return { width, height, padX, padTop, plotH, maxVal, points, linePath, areaPath };
  }, [salesSeries]);

  const maxTownVal = useMemo(
    () => Math.max(1, ...townWiseSales.map((t) => Number(t.totalSales || 0))),
    [townWiseSales]
  );
  const totalTownSales = useMemo(
    () => townWiseSales.reduce((acc, t) => acc + Number(t.totalSales || 0), 0),
    [townWiseSales]
  );

  const maxTopItemVal = useMemo(
    () => Math.max(1, ...topSellingItems.map((t) => Number(t.netRevenue || 0))),
    [topSellingItems]
  );

  const maxPvSVal = useMemo(
    () =>
      Math.max(
        1,
        ...purchaseVsSalesSeries.map((r) => Math.max(Number(r.sales || 0), Number(r.purchases || 0)))
      ),
    [purchaseVsSalesSeries]
  );

  const maxSvRVal = useMemo(
    () =>
      Math.max(
        1,
        ...salesVsReturnsSeries.map((r) => Math.max(Number(r.sales || 0), Number(r.returns || 0)))
      ),
    [salesVsReturnsSeries]
  );

  const maxProfitVal = useMemo(
    () =>
      Math.max(
        1,
        ...profitSeries.map((r) =>
          Math.max(Math.abs(Number(r.revenue || 0)), Math.abs(Number(r.grossProfit || 0)))
        )
      ),
    [profitSeries]
  );

  const panelStyle: React.CSSProperties = {
    background: 'var(--app-surface)',
    borderColor: 'var(--app-border)',
  };

  const panelHeaderStyle: React.CSSProperties = {
    background: 'var(--app-surface-alt)',
    borderColor: 'var(--app-divider)',
  };

  const panelClass =
    'relative rounded-2xl border shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden flex flex-col';

  const transitionCls = reducedMotion ? '' : 'transition-all duration-200';

  return (
    <div className="space-y-4">
      {/* ROW 1: Monthly Sales Trend + Purchase vs Sales */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* 1. Monthly Sales Trend */}
        <div className={panelClass} style={panelStyle}>
          <div
            className="px-4 py-3.5 border-b flex flex-wrap items-center justify-between gap-2"
            style={panelHeaderStyle}
          >
            <div>
              <div className="flex items-center gap-2">
                <span
                  className="w-7 h-7 rounded-lg border flex items-center justify-center"
                  style={{
                    background: 'var(--app-primary-soft)',
                    borderColor: 'var(--app-primary-border)',
                    color: 'var(--app-primary)',
                  }}
                >
                  <BarChart3 className="w-4 h-4" />
                </span>
                <h3
                  className="text-sm font-bold tracking-tight"
                  style={{ color: 'var(--app-text)' }}
                >
                  Monthly Sales Trend
                </h3>
              </div>
              <p
                className="text-[11px] mt-0.5 font-mono"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                Confirmed revenue trajectory · {salesMode.toUpperCase()}
              </p>
            </div>

            <div
              className="flex items-center p-0.5 rounded-lg border"
              style={{
                background: 'var(--app-preset-track)',
                borderColor: 'var(--app-border)',
              }}
            >
              {(
                [
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekly', label: 'Weekly' },
                  { id: 'yearly', label: 'Yearly' },
                ] as Array<{ id: SalesChartMode; label: string }>
              ).map((m) => {
                const active = salesMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSalesMode(m.id);
                      setHoveredSalesIdx(null);
                    }}
                    style={
                      active
                        ? {
                            background: 'var(--app-surface)',
                            color: 'var(--app-primary)',
                            boxShadow: '0 1px 2px rgba(15,23,42,0.08)',
                          }
                        : { color: 'var(--app-text-muted)' }
                    }
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${transitionCls}`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 flex-1 flex flex-col justify-between min-h-[275px]">
            {salesSeries.length === 0 ? (
              <div
                className="flex-1 flex flex-col items-center justify-center text-xs py-10"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                <BarChart3 className="w-8 h-8 mb-2 stroke-1 opacity-40" />
                <span>No confirmed sales recorded for this timeframe.</span>
              </div>
            ) : (
              <>
                <div className="relative w-full">
                  {hoveredSalesIdx !== null && salesGeometry.points[hoveredSalesIdx] && (
                    <div
                      className="mb-2 px-3 py-1.5 rounded-lg border flex items-center justify-between text-xs shadow-sm"
                      style={{
                        background: 'var(--app-primary-soft)',
                        borderColor: 'var(--app-primary-border)',
                      }}
                    >
                      <span
                        className="font-mono font-semibold"
                        style={{ color: 'var(--app-primary)' }}
                      >
                        {salesGeometry.points[hoveredSalesIdx].label}
                      </span>
                      <span
                        className="font-mono"
                        style={{ color: 'var(--app-text-muted)' }}
                      >
                        {salesGeometry.points[hoveredSalesIdx].count} invoices
                      </span>
                      <span
                        className="font-mono font-bold tabular-nums"
                        style={{ color: 'var(--app-text)' }}
                      >
                        {formatPKR(salesGeometry.points[hoveredSalesIdx].sales)}
                      </span>
                    </div>
                  )}

                  <svg
                    viewBox={`0 0 ${salesGeometry.width} ${salesGeometry.height}`}
                    className="w-full h-48 overflow-visible"
                    role="img"
                    aria-label="Sales Trend Chart"
                  >
                    <defs>
                      <linearGradient id="amsSalesAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" style={{ stopColor: 'var(--app-primary)' }} stopOpacity="0.24" />
                        <stop offset="70%" style={{ stopColor: 'var(--app-primary-2)' }} stopOpacity="0.06" />
                        <stop offset="100%" style={{ stopColor: 'var(--app-surface)' }} stopOpacity="0.0" />
                      </linearGradient>
                      <linearGradient id="amsSalesLineGrad" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" style={{ stopColor: 'var(--app-primary)' }} />
                        <stop offset="100%" style={{ stopColor: 'var(--app-primary-2)' }} />
                      </linearGradient>
                    </defs>

                    {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                      const y = salesGeometry.padTop + salesGeometry.plotH * (1 - ratio);
                      return (
                        <g key={ratio}>
                          <line
                            x1={salesGeometry.padX}
                            x2={salesGeometry.width - salesGeometry.padX}
                            y1={y}
                            y2={y}
                            style={{ stroke: 'var(--app-border)' }}
                            strokeDasharray="3 4"
                          />
                          {ratio > 0 && (
                            <text
                              x={salesGeometry.padX - 5}
                              y={y + 3}
                              textAnchor="end"
                              style={{ fill: 'var(--app-text-subtle)' }}
                              className="text-[9px] font-mono"
                            >
                              {formatShortCurrency(salesGeometry.maxVal * ratio)}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    {salesGeometry.areaPath && (
                      <path d={salesGeometry.areaPath} fill="url(#amsSalesAreaGrad)" />
                    )}

                    {salesGeometry.linePath && (
                      <path
                        d={salesGeometry.linePath}
                        fill="none"
                        stroke="url(#amsSalesLineGrad)"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {salesGeometry.points.map((pt, idx) => {
                      const isActive = hoveredSalesIdx === idx;
                      const showXTick =
                        salesGeometry.points.length <= 8 ||
                        idx === 0 ||
                        idx === salesGeometry.points.length - 1 ||
                        idx % Math.ceil(salesGeometry.points.length / 6) === 0;
                      return (
                        <g
                          key={`${pt.label}-${idx}`}
                          onMouseEnter={() => setHoveredSalesIdx(idx)}
                          onMouseLeave={() => setHoveredSalesIdx(null)}
                          className="cursor-pointer"
                        >
                          <line
                            x1={pt.x}
                            x2={pt.x}
                            y1={salesGeometry.padTop}
                            y2={salesGeometry.padTop + salesGeometry.plotH}
                            style={{
                              stroke: isActive ? 'var(--app-primary-border)' : 'transparent',
                            }}
                            strokeWidth="1.25"
                          />
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isActive ? 5.5 : 3.5}
                            style={{
                              fill: isActive ? 'var(--app-primary)' : 'var(--app-surface)',
                              stroke: 'var(--app-primary)',
                            }}
                            strokeWidth="2"
                          />
                          {showXTick && (
                            <text
                              x={pt.x}
                              y={salesGeometry.height - 6}
                              textAnchor="middle"
                              style={{ fill: 'var(--app-text-subtle)' }}
                              className="text-[9px] font-mono"
                            >
                              {pt.label.length > 7 ? pt.label.slice(5) : pt.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div
                  className="mt-3 pt-3 border-t flex items-center justify-between text-xs"
                  style={{ borderColor: 'var(--app-divider)' }}
                >
                  <span className="font-medium" style={{ color: 'var(--app-text-muted)' }}>
                    Series Total ({salesSeries.length} periods)
                  </span>
                  <span
                    className="font-mono font-bold tabular-nums"
                    style={{ color: 'var(--app-primary)' }}
                  >
                    {formatPKR(salesSeries.reduce((acc, r) => acc + Number(r.sales || 0), 0))}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* 2. Purchase vs Sales */}
        <div className={panelClass} style={panelStyle}>
          <div
            className="px-4 py-3.5 border-b flex flex-wrap items-center justify-between gap-2"
            style={panelHeaderStyle}
          >
            <div>
              <div className="flex items-center gap-2">
                <span
                  className="w-7 h-7 rounded-lg border flex items-center justify-center"
                  style={{
                    background: 'var(--app-secondary-soft)',
                    borderColor: 'var(--app-border-strong)',
                    color: 'var(--app-secondary)',
                  }}
                >
                  <Layers className="w-4 h-4" />
                </span>
                <h3
                  className="text-sm font-bold tracking-tight"
                  style={{ color: 'var(--app-text)' }}
                >
                  Purchase vs Sales
                </h3>
              </div>
              <p
                className="text-[11px] mt-0.5 font-mono"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                {startDate} to {endDate}
              </p>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-mono">
              <span
                className="flex items-center gap-1.5 font-semibold"
                style={{ color: 'var(--app-primary)' }}
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs inline-block"
                  style={{ background: 'var(--app-primary)' }}
                />
                Sales: {formatShortCurrency(Number(cards.periodSales || 0))}
              </span>
              <span
                className="flex items-center gap-1.5 font-semibold"
                style={{ color: 'var(--app-secondary)' }}
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs inline-block"
                  style={{ background: 'var(--app-secondary)' }}
                />
                Purchases: {formatShortCurrency(Number(cards.periodPurchases || 0))}
              </span>
            </div>
          </div>

          <div className="p-4 flex-1 flex flex-col justify-between min-h-[275px]">
            {purchaseVsSalesSeries.length === 0 ? (
              <div
                className="flex-1 flex flex-col items-center justify-center text-xs py-10"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                <Layers className="w-8 h-8 mb-2 stroke-1 opacity-40" />
                <span>No sales or purchase activity found in the selected period.</span>
              </div>
            ) : (
              <>
                {hoveredPvsIdx !== null && purchaseVsSalesSeries[hoveredPvsIdx] && (
                  <div
                    className="mb-2 px-3 py-1.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm"
                    style={{
                      background: 'var(--app-surface-alt)',
                      borderColor: 'var(--app-border-strong)',
                    }}
                  >
                    <span
                      className="font-mono font-semibold"
                      style={{ color: 'var(--app-text)' }}
                    >
                      {purchaseVsSalesSeries[hoveredPvsIdx].label}
                    </span>
                    <span
                      className="font-mono font-semibold tabular-nums"
                      style={{ color: 'var(--app-primary)' }}
                    >
                      Sales {formatPKR(purchaseVsSalesSeries[hoveredPvsIdx].sales)}
                    </span>
                    <span
                      className="font-mono font-semibold tabular-nums"
                      style={{ color: 'var(--app-secondary)' }}
                    >
                      Purchase {formatPKR(purchaseVsSalesSeries[hoveredPvsIdx].purchases)}
                    </span>
                  </div>
                )}

                <div className="flex items-end gap-1.5 h-44 pt-2 pb-1 overflow-x-auto">
                  {purchaseVsSalesSeries.slice(-14).map((row, idx) => {
                    const sH =
                      row.sales > 0 ? Math.max(6, Math.round((row.sales / maxPvSVal) * 100)) : 2;
                    const pH =
                      row.purchases > 0
                        ? Math.max(6, Math.round((row.purchases / maxPvSVal) * 100))
                        : 2;
                    return (
                      <div
                        key={row.label}
                        onMouseEnter={() => setHoveredPvsIdx(idx)}
                        onMouseLeave={() => setHoveredPvsIdx(null)}
                        className="flex-1 min-w-[26px] h-full flex flex-col items-center justify-end gap-1 group cursor-pointer"
                      >
                        <div className="w-full flex-1 flex items-end justify-center gap-1 px-0.5">
                          <div
                            className={`w-2.5 sm:w-3 rounded-t-sm ${transitionCls}`}
                            style={{
                              height: `${sH}%`,
                              background:
                                'linear-gradient(to top, var(--app-primary), var(--app-primary-2))',
                            }}
                            title={`Sales: ${formatPKR(row.sales)}`}
                          />
                          <div
                            className={`w-2.5 sm:w-3 rounded-t-sm opacity-80 group-hover:opacity-100 ${transitionCls}`}
                            style={{
                              height: `${pH}%`,
                              background: 'var(--app-secondary)',
                            }}
                            title={`Purchases: ${formatPKR(row.purchases)}`}
                          />
                        </div>
                        <span
                          className="text-[9px] font-mono truncate max-w-full"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {row.label.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div
                  className="mt-3 pt-3 border-t flex items-center justify-between text-xs"
                  style={{ borderColor: 'var(--app-divider)' }}
                >
                  <span className="font-medium" style={{ color: 'var(--app-text-muted)' }}>
                    Net Sales vs Purchase Spread
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      Number(cards.periodSales || 0) - Number(cards.periodPurchases || 0) >= 0
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {formatPKR(Number(cards.periodSales || 0) - Number(cards.periodPurchases || 0))}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ROW 2: Town-wise Sales + Sales vs Returns + Top 10 Selling Items */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 3. Town-wise Sales */}
        <div className={panelClass} style={panelStyle}>
          <div
            className="px-4 py-3 border-b flex items-center justify-between"
            style={panelHeaderStyle}
          >
            <div className="flex items-center gap-2">
              <span
                className="w-7 h-7 rounded-lg border flex items-center justify-center"
                style={{
                  background: 'var(--app-primary-soft)',
                  borderColor: 'var(--app-primary-border)',
                  color: 'var(--app-primary)',
                }}
              >
                <MapPin className="w-4 h-4" />
              </span>
              <div>
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Town-wise Sales
                </h3>
                <p
                  className="text-[10px] font-mono"
                  style={{ color: 'var(--app-text-subtle)' }}
                >
                  Territory distribution
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('crosstab-analytics')}
              className="text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
              style={{ color: 'var(--app-primary)' }}
            >
              <span>Pivot</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          <div className="p-4 flex-1 flex flex-col justify-between">
            {townWiseSales.length === 0 ? (
              <div
                className="py-10 text-center text-xs"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                No town-wise sales in selected period.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {townWiseSales.map((town) => {
                  const pct = Math.max(4, Math.round((town.totalSales / maxTownVal) * 100));
                  const share =
                    totalTownSales > 0 ? ((town.totalSales / totalTownSales) * 100).toFixed(1) : '0.0';
                  return (
                    <div key={town.townName} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span
                          className="font-semibold truncate"
                          style={{ color: 'var(--app-text)' }}
                        >
                          {town.townName}
                        </span>
                        <span
                          className="font-mono text-[11px] font-bold tabular-nums shrink-0"
                          style={{ color: 'var(--app-primary)' }}
                        >
                          {formatPKR(town.totalSales)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div
                          className="flex-1 h-2 rounded-full overflow-hidden"
                          style={{ background: 'var(--app-preset-track)' }}
                        >
                          <div
                            className={`h-full rounded-full ${transitionCls}`}
                            style={{
                              width: `${pct}%`,
                              background:
                                'linear-gradient(to right, var(--app-primary), var(--app-primary-2))',
                            }}
                          />
                        </div>
                        <span
                          className="text-[10px] font-mono w-16 text-right tabular-nums"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {share}% · {town.invoiceCount}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 4. Sales vs Returns */}
        <div className={panelClass} style={panelStyle}>
          <div
            className="px-4 py-3 border-b flex items-center justify-between"
            style={panelHeaderStyle}
          >
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
                <RotateCcw className="w-4 h-4" />
              </span>
              <div>
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Sales vs Returns
                </h3>
                <p
                  className="text-[10px] font-mono"
                  style={{ color: 'var(--app-text-subtle)' }}
                >
                  Period Returns: {formatPKR(Number(cards.periodSalesReturns || 0))}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('sales-return-register')}
              className="text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
              style={{ color: 'var(--app-primary)' }}
            >
              <span>Returns</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          <div className="p-4 flex-1 flex flex-col justify-between">
            {salesVsReturnsSeries.length === 0 ? (
              <div
                className="py-10 text-center text-xs"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                No sales or return records available.
              </div>
            ) : (
              <>
                {hoveredSvrIdx !== null && salesVsReturnsSeries[hoveredSvrIdx] && (
                  <div
                    className="mb-2 px-2.5 py-1 rounded-lg border flex items-center justify-between text-[11px] font-mono"
                    style={{
                      background: 'var(--app-surface-alt)',
                      borderColor: 'var(--app-border)',
                    }}
                  >
                    <span style={{ color: 'var(--app-text)' }}>
                      {salesVsReturnsSeries[hoveredSvrIdx].label}
                    </span>
                    <span className="font-semibold" style={{ color: 'var(--app-primary)' }}>
                      S: {formatShortCurrency(salesVsReturnsSeries[hoveredSvrIdx].sales)}
                    </span>
                    <span className="font-semibold text-rose-700">
                      R: {formatShortCurrency(salesVsReturnsSeries[hoveredSvrIdx].returns)}
                    </span>
                  </div>
                )}
                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {salesVsReturnsSeries.slice(-8).map((row, idx) => {
                    const sPct =
                      row.sales > 0 ? Math.max(4, Math.round((row.sales / maxSvRVal) * 100)) : 0;
                    const rPct =
                      row.returns > 0 ? Math.max(4, Math.round((row.returns / maxSvRVal) * 100)) : 0;
                    return (
                      <div
                        key={row.label}
                        onMouseEnter={() => setHoveredSvrIdx(idx)}
                        onMouseLeave={() => setHoveredSvrIdx(null)}
                        className="space-y-1 cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span
                            className="font-semibold"
                            style={{ color: 'var(--app-text)' }}
                          >
                            {row.label}
                          </span>
                          <span className="tabular-nums" style={{ color: 'var(--app-text-subtle)' }}>
                            <span className="font-semibold" style={{ color: 'var(--app-primary)' }}>
                              {formatPKR(row.sales)}
                            </span>
                            {' · '}
                            <span className="font-semibold text-rose-700">
                              -{formatPKR(row.returns)}
                            </span>
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div
                            className="w-full h-1.5 rounded-full overflow-hidden"
                            style={{ background: 'var(--app-preset-track)' }}
                          >
                            <div
                              className={`h-full rounded-full ${transitionCls}`}
                              style={{
                                width: `${sPct}%`,
                                background:
                                  'linear-gradient(to right, var(--app-primary), var(--app-primary-2))',
                              }}
                            />
                          </div>
                          {row.returns > 0 && (
                            <div
                              className="w-full h-1.5 rounded-full overflow-hidden"
                              style={{ background: 'var(--app-preset-track)' }}
                            >
                              <div
                                className={`h-full bg-gradient-to-r from-rose-600 to-amber-500 rounded-full ${transitionCls}`}
                                style={{ width: `${rPct}%` }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        {/* 5. Top 10 Selling Items */}
        <div className={panelClass} style={panelStyle}>
          <div
            className="px-4 py-3 border-b flex items-center justify-between"
            style={panelHeaderStyle}
          >
            <div className="flex items-center gap-2">
              <span
                className="w-7 h-7 rounded-lg border flex items-center justify-center"
                style={{
                  background: 'var(--app-secondary-soft)',
                  borderColor: 'var(--app-border-strong)',
                  color: 'var(--app-secondary)',
                }}
              >
                <Award className="w-4 h-4" />
              </span>
              <div>
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--app-text)' }}
                >
                  Top 10 Selling Items
                </h3>
                <p
                  className="text-[10px] font-mono"
                  style={{ color: 'var(--app-text-subtle)' }}
                >
                  By net sales revenue
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('sales-item-wise')}
              className="text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
              style={{ color: 'var(--app-primary)' }}
            >
              <span>Report</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          <div className="p-4 flex-1 flex flex-col justify-between">
            {topSellingItems.length === 0 ? (
              <div
                className="py-10 text-center text-xs"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                No item sales in selected period.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {topSellingItems.map((item, idx) => {
                  const pct = Math.max(4, Math.round((item.netRevenue / maxTopItemVal) * 100));
                  return (
                    <div key={`${item.itemId}-${idx}`} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span
                          className="font-medium truncate"
                          style={{ color: 'var(--app-text)' }}
                        >
                          <span
                            className="font-mono font-bold mr-1.5"
                            style={{ color: 'var(--app-primary)' }}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {item.itemName}
                        </span>
                        <span
                          className="font-mono font-bold tabular-nums shrink-0"
                          style={{ color: 'var(--app-text)' }}
                        >
                          {formatPKR(item.netRevenue)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div
                          className="flex-1 h-1.5 rounded-full overflow-hidden"
                          style={{ background: 'var(--app-preset-track)' }}
                        >
                          <div
                            className={`h-full rounded-full ${transitionCls}`}
                            style={{
                              width: `${pct}%`,
                              background:
                                'linear-gradient(to right, var(--app-secondary), var(--app-primary))',
                            }}
                          />
                        </div>
                        <span
                          className="text-[10px] font-mono shrink-0 tabular-nums"
                          style={{ color: 'var(--app-text-subtle)' }}
                        >
                          {item.unitsSold} u
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ROW 3: Monthly Profit Trend (Rendered STRICTLY when reliable cost data exists) */}
      {hasReliableMonthlyProfit && (
        <div className={panelClass} style={panelStyle}>
          <div
            className="px-4 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
            style={panelHeaderStyle}
          >
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </span>
              <div>
                <h3
                  className="text-sm font-bold tracking-tight"
                  style={{ color: 'var(--app-text)' }}
                >
                  Monthly Profit Trend & Verified Gross Margin
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--app-text-subtle)' }}>
                  Derived strictly from recorded batch/item purchase cost, net taxable sales, and returns
                </p>
              </div>
            </div>

            <div
              className="flex items-center p-0.5 rounded-lg border"
              style={{
                background: 'var(--app-preset-track)',
                borderColor: 'var(--app-border)',
              }}
            >
              {(
                [
                  { id: 'monthly', label: 'Monthly Profit' },
                  { id: 'daily', label: 'Daily Profit' },
                  { id: 'byAccount', label: 'Account-wise' },
                  { id: 'byItem', label: 'Item-wise' },
                ] as Array<{ id: ProfitChartMode; label: string }>
              ).map((m) => {
                const active = profitMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setProfitMode(m.id);
                      setHoveredProfitIdx(null);
                    }}
                    style={
                      active
                        ? {
                            background: 'var(--app-surface)',
                            color: 'var(--app-primary)',
                            boxShadow: '0 1px 2px rgba(15,23,42,0.08)',
                          }
                        : { color: 'var(--app-text-muted)' }
                    }
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${transitionCls}`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 space-y-4">
            {/* Period Verified KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div
                className="p-3 rounded-xl border"
                style={{
                  background: 'var(--app-surface-alt)',
                  borderColor: 'var(--app-border)',
                }}
              >
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--app-text-subtle)' }}
                >
                  Period Net Revenue
                </span>
                <div
                  className="text-sm font-bold font-mono mt-1 tabular-nums"
                  style={{ color: 'var(--app-text)' }}
                >
                  {formatPKR(Number(cards.periodNetRevenue || 0))}
                </div>
              </div>
              <div
                className="p-3 rounded-xl border"
                style={{
                  background: 'var(--app-surface-alt)',
                  borderColor: 'var(--app-border)',
                }}
              >
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--app-text-subtle)' }}
                >
                  Verified COGS
                </span>
                <div
                  className="text-sm font-bold font-mono mt-1 tabular-nums"
                  style={{ color: 'var(--app-secondary)' }}
                >
                  {formatPKR(Number(cards.periodCostOfGoods || 0))}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                  Verified Gross Profit
                </span>
                <div className="text-sm font-extrabold font-mono text-emerald-800 mt-1 tabular-nums">
                  {formatPKR(Number(cards.periodGrossProfit || 0))}
                </div>
              </div>
              <div
                className="p-3 rounded-xl border"
                style={{
                  background: 'var(--app-primary-soft)',
                  borderColor: 'var(--app-primary-border)',
                }}
              >
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--app-primary)' }}
                >
                  Gross Margin %
                </span>
                <div
                  className="text-sm font-bold font-mono mt-1 tabular-nums"
                  style={{ color: 'var(--app-primary)' }}
                >
                  {Number(cards.periodNetRevenue || 0) > 0
                    ? `${((Number(cards.periodGrossProfit || 0) / Number(cards.periodNetRevenue || 1)) * 100).toFixed(2)}%`
                    : '0.00%'}
                </div>
              </div>
            </div>

            {profitSeries.length === 0 ? (
              <div
                className="py-8 text-center text-xs"
                style={{ color: 'var(--app-text-subtle)' }}
              >
                No profit records found for the selected period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr
                      className="border-b text-[10px] font-bold uppercase tracking-wider"
                      style={{
                        borderColor: 'var(--app-divider)',
                        background: 'var(--app-table-head-bg)',
                        color: 'var(--app-text-muted)',
                      }}
                    >
                      <th className="py-2 px-3">
                        {profitMode === 'byAccount'
                          ? 'Customer / Account'
                          : profitMode === 'byItem'
                          ? 'Medicine / Item'
                          : 'Period'}
                      </th>
                      <th className="py-2 px-3 text-right">Net Revenue</th>
                      <th className="py-2 px-3 text-right">Actual Cost</th>
                      <th className="py-2 px-3 text-right">Gross Profit</th>
                      <th className="py-2 px-3 text-right">Margin %</th>
                      <th className="py-2 px-3 w-44">Profit Depth</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profitSeries.map((row, idx) => {
                      const barPct = Math.max(
                        3,
                        Math.min(100, Math.round((Math.abs(row.grossProfit) / maxProfitVal) * 100))
                      );
                      const isHovered = hoveredProfitIdx === idx;
                      return (
                        <tr
                          key={`${row.label}-${idx}`}
                          onMouseEnter={() => setHoveredProfitIdx(idx)}
                          onMouseLeave={() => setHoveredProfitIdx(null)}
                          style={{
                            borderBottom: '1px solid var(--app-divider)',
                            background: isHovered ? 'var(--app-surface-hover)' : 'transparent',
                          }}
                          className={transitionCls}
                        >
                          <td className="py-2 px-3 font-semibold" style={{ color: 'var(--app-text)' }}>
                            <span className="truncate">{row.label}</span>
                            {(row.accountCode || row.itemCode) && (
                              <span
                                className="ml-2 font-mono text-[10px]"
                                style={{ color: 'var(--app-primary)' }}
                              >
                                · {row.accountCode || row.itemCode}
                              </span>
                            )}
                          </td>
                          <td
                            className="py-2 px-3 text-right font-mono tabular-nums"
                            style={{ color: 'var(--app-text-muted)' }}
                          >
                            {formatPKR(row.revenue)}
                          </td>
                          <td
                            className="py-2 px-3 text-right font-mono tabular-nums"
                            style={{ color: 'var(--app-text-subtle)' }}
                          >
                            {formatPKR(row.cost)}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono font-bold tabular-nums ${
                              row.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatPKR(row.grossProfit)}
                          </td>
                          <td
                            className="py-2 px-3 text-right font-mono font-semibold tabular-nums"
                            style={{ color: 'var(--app-primary)' }}
                          >
                            {row.marginPercent}%
                          </td>
                          <td className="py-2 px-3">
                            <div
                              className="w-full h-2 rounded-full overflow-hidden"
                              style={{ background: 'var(--app-preset-track)' }}
                            >
                              <div
                                className={`h-full rounded-full ${transitionCls}`}
                                style={{
                                  width: `${barPct}%`,
                                  background:
                                    row.grossProfit >= 0
                                      ? 'linear-gradient(to right, var(--app-primary), var(--app-primary-2))'
                                      : 'linear-gradient(to right, #e11d48, #f59e0b)',
                                }}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default DashboardCharts;
