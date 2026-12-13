import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Download,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { apiRequest, subscribeDataChanged } from '../lib/api';
import type {
  AnalyticsSeriesPoint,
  AnalyticsTimeframe,
  SellerAnalyticsReport,
} from '../types/marketplace';

interface SellerAnalyticsPanelProps {
  onNavigateTab: (tab: 'products' | 'orders' | 'payments' | 'feedback') => void;
  onExportSuccess?: (msg: string) => void;
}

type ChartMetric = 'netEarnings' | 'grossSales' | 'ordersCount';

function formatGhs(amount: number): string {
  return `GHS ${Number(amount || 0).toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCompactGhs(amount: number): string {
  if (amount >= 1_000_000) return `GHS ${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `GHS ${(amount / 1_000).toFixed(1)}k`;
  return `GHS ${Math.round(amount)}`;
}

function formatGrowthLabel(growth: number | null, comparisonNoun: string): {
  text: string;
  direction: 'up' | 'down' | 'flat';
} {
  if (growth === null) {
    return { text: `No prior ${comparisonNoun} data`, direction: 'flat' };
  }
  if (growth > 0) {
    return { text: `+${growth.toFixed(1)}% vs ${comparisonNoun}`, direction: 'up' };
  }
  if (growth < 0) {
    return { text: `${growth.toFixed(1)}% vs ${comparisonNoun}`, direction: 'down' };
  }
  return { text: `0.0% vs ${comparisonNoun}`, direction: 'flat' };
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function SellerAnalyticsPanel({
  onNavigateTab,
  onExportSuccess,
}: SellerAnalyticsPanelProps) {
  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>('daily');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getUTCFullYear());
  const [chartMetric, setChartMetric] = useState<ChartMetric>('netEarnings');
  const [liveSyncEnabled, setLiveSyncEnabled] = useState<boolean>(true);
  const [report, setReport] = useState<SellerAnalyticsReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchAnalytics = useCallback(
    async (opts?: { silent?: boolean }) => {
      const silent = Boolean(opts?.silent);
      if (!silent && !report) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      try {
        const params = new URLSearchParams({
          timeframe,
          year: String(selectedYear),
        });
        const data = await apiRequest<SellerAnalyticsReport>(
          `/api/seller/analytics?${params.toString()}`
        );
        if (!isMountedRef.current) return;
        setReport(data);
        setErrorMsg('');
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setErrorMsg(err?.message || 'Unable to load real-time analytics right now.');
      } finally {
        if (isMountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [timeframe, selectedYear]
  );

  // Initial load & when timeframe or year changes
  useEffect(() => {
    setHoveredIdx(null);
    fetchAnalytics();
  }, [fetchAnalytics]);

  // Real-time event subscription (refreshes immediately after any order/payment/product action)
  useEffect(() => {
    const unsubscribe = subscribeDataChanged(() => {
      fetchAnalytics({ silent: true });
    });
    return unsubscribe;
  }, [fetchAnalytics]);

  // Real-time 15-second live polling when Auto-Sync is enabled
  useEffect(() => {
    if (!liveSyncEnabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchAnalytics({ silent: true });
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [liveSyncEnabled, fetchAnalytics]);

  const series = report?.series || [];

  const getMetricValue = useCallback(
    (pt: AnalyticsSeriesPoint): number => {
      if (chartMetric === 'grossSales') return Number(pt.grossSales || 0);
      if (chartMetric === 'ordersCount') return Number(pt.ordersCount || 0);
      return Number(pt.netEarnings || 0);
    },
    [chartMetric]
  );

  const chartStats = useMemo(() => {
    const values = series.map(getMetricValue);
    const rawMax = Math.max(0, ...values);
    const maxVal = rawMax > 0 ? rawMax * 1.15 : chartMetric === 'ordersCount' ? 5 : 100;
    const totalSeriesGross = series.reduce((acc, s) => acc + Number(s.grossSales || 0), 0);
    const totalSeriesNet = series.reduce((acc, s) => acc + Number(s.netEarnings || 0), 0);
    const totalSeriesFees = series.reduce((acc, s) => acc + Number(s.platformFees || 0), 0);
    const totalSeriesOrders = series.reduce((acc, s) => acc + Number(s.ordersCount || 0), 0);
    const totalSeriesPaid = series.reduce((acc, s) => acc + Number(s.paidOrdersCount || 0), 0);
    return {
      maxVal,
      hasData: values.some((v) => v > 0),
      totalSeriesGross,
      totalSeriesNet,
      totalSeriesFees,
      totalSeriesOrders,
      totalSeriesPaid,
    };
  }, [series, getMetricValue, chartMetric]);

  const handleExportCsv = () => {
    if (!report) return;
    const rows: Array<Array<string | number>> = [];
    rows.push([
      `AIDOOMART Seller Strategic Analytics Report (${timeframe.toUpperCase()})`,
      `Year: ${report.selectedYear}`,
      `Generated: ${report.generatedAt}`,
    ]);
    rows.push([]);
    rows.push([
      'Period',
      'Orders Placed',
      'Confirmed Paid Orders',
      'Gross Sales (GHS)',
      'Net Seller Earnings 90% (GHS)',
      '10% Platform Fee (GHS)',
      'Average Order Value (GHS)',
    ]);
    for (const pt of report.series) {
      rows.push([
        pt.label,
        pt.ordersCount,
        pt.paidOrdersCount,
        pt.grossSales.toFixed(2),
        pt.netEarnings.toFixed(2),
        pt.platformFees.toFixed(2),
        pt.aov.toFixed(2),
      ]);
    }
    rows.push([]);
    rows.push([
      'Year-End Comparison',
      'Orders Placed',
      'Confirmed Paid Orders',
      'Cancelled Orders',
      'Gross Sales (GHS)',
      'Net Seller Earnings 90% (GHS)',
      '10% Platform Fee (GHS)',
      'Refunded (GHS)',
      'Completion Rate (%)',
      'Peak Month',
    ]);
    for (const yr of report.yearlyComparison) {
      rows.push([
        yr.year,
        yr.ordersCount,
        yr.paidOrdersCount,
        yr.cancelledOrdersCount,
        yr.grossSales.toFixed(2),
        yr.netEarnings.toFixed(2),
        yr.platformFees.toFixed(2),
        yr.refundedAmount.toFixed(2),
        yr.completionRate.toFixed(1),
        yr.bestMonthLabel || '—',
      ]);
    }
    rows.push([]);
    rows.push([
      'Top Product',
      'Category',
      'Units Sold',
      'Confirmed Orders',
      'Gross Sales (GHS)',
      'Net Seller Earnings 90% (GHS)',
      'Remaining Stock',
    ]);
    for (const tp of report.topProducts) {
      rows.push([
        tp.title,
        tp.categoryName,
        tp.unitsSold,
        tp.ordersCount,
        tp.grossSales.toFixed(2),
        tp.netEarnings.toFixed(2),
        tp.currentStock,
      ]);
    }

    const csvString = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aidomart-seller-analytics-${timeframe}-${report.selectedYear}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onExportSuccess?.(`Exported ${timeframe} strategic analytics report (CSV).`);
  };

  if (loading && !report) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="h-6 w-64 bg-slate-100 rounded animate-pulse" />
          <div className="h-9 w-72 bg-slate-100 rounded-lg animate-pulse" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="h-28 bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (errorMsg && !report) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
        <p className="text-sm font-semibold text-red-700">{errorMsg}</p>
        <button
          type="button"
          onClick={() => fetchAnalytics()}
          className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold whitespace-nowrap"
        >
          Retry Analytics Load
        </button>
      </div>
    );
  }

  if (!report) return null;

  const { summaries, operationalHealth, customerMetrics } = report;
  const activePoint = hoveredIdx !== null && series[hoveredIdx] ? series[hoveredIdx] : null;

  const svgWidth = 840;
  const svgHeight = 250;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;
  const count = Math.max(1, series.length);
  const slotW = plotW / count;
  const barW = Math.max(6, Math.min(34, slotW * 0.56));

  const trendPolylinePoints = series
    .map((pt, idx) => {
      const val = getMetricValue(pt);
      const x = padLeft + idx * slotW + slotW / 2;
      const y = padTop + plotH - (val / chartStats.maxVal) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const timeframeLabelMap: Record<AnalyticsTimeframe, string> = {
    daily: 'Daily Performance (Last 30 Days)',
    weekly: 'Weekly Performance (Last 12 Weeks)',
    monthly: 'Monthly Performance (Last 12 Months)',
    yearly: `Year-End Performance Statement (${report.selectedYear} Jan–Dec)`,
  };

  const periodCards: Array<{
    key: AnalyticsTimeframe;
    title: string;
    subtitle: string;
    summary: SellerAnalyticsReport['summaries']['daily'];
    comparisonNoun: string;
  }> = [
    {
      key: 'daily',
      title: 'Today (Daily)',
      subtitle: 'UTC / Ghana GMT',
      summary: summaries.daily,
      comparisonNoun: 'yesterday',
    },
    {
      key: 'weekly',
      title: 'This Week (Weekly)',
      subtitle: 'Mon – Sun',
      summary: summaries.weekly,
      comparisonNoun: 'last week',
    },
    {
      key: 'monthly',
      title: 'This Month (Monthly)',
      subtitle: 'Current calendar month',
      summary: summaries.monthly,
      comparisonNoun: 'last month',
    },
    {
      key: 'yearly',
      title: `Year ${report.selectedYear} (Annual)`,
      subtitle: 'Year-to-date & closing',
      summary: summaries.yearly,
      comparisonNoun: String(report.selectedYear - 1),
    },
  ];

  const selectedYearRow =
    report.yearlyComparison.find((y) => y.year === report.selectedYear) || report.yearlyComparison[0];

  const labelStep = series.length > 20 ? 5 : series.length > 10 ? 2 : 1;

  return (
    <div className="space-y-6">
      {/* Header & Strategic Controls Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#F97316] shrink-0" />
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A] [text-wrap:balance]">
                Real-Time Business Analytics &amp; Strategy
              </h2>
            </div>
            <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5">
                {liveSyncEnabled && (
                  <span
                    className="w-2 h-2 rounded-full bg-emerald-600 inline-block"
                    aria-hidden="true"
                  />
                )}
                <span>{liveSyncEnabled ? 'Live auto-refresh every 15s' : 'Auto-refresh paused'}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Updated {new Date(report.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
              <span aria-hidden="true">·</span>
              <span>90% Seller Net · 10% Platform Fee</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Timeframe Selector */}
            <div
              role="group"
              aria-label="Analytics timeframe"
              className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
            >
              {(
                [
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekly', label: 'Weekly' },
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'yearly', label: 'Yearly / Year-End' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimeframe(opt.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    timeframe === opt.id
                      ? 'bg-[#0B1F3A] text-white'
                      : 'text-slate-700 hover:text-[#0B1F3A] hover:bg-white/70'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Year Selector for Year-End Reporting */}
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 whitespace-nowrap shrink-0">
              <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="font-medium">Year:</span>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                aria-label="Select year for annual report"
                className="font-mono font-bold text-[#0B1F3A] bg-transparent focus:outline-none"
              >
                {report.availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => setLiveSyncEnabled((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                liveSyncEnabled
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {liveSyncEnabled ? 'Live Sync: On' : 'Live Sync: Paused'}
            </button>

            <button
              type="button"
              onClick={() => fetchAnalytics({ silent: true })}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1F3A] whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 4-Period Executive KPI Strip (Daily / Weekly / Monthly / Yearly) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          {periodCards.map((card) => {
            const isSelected = timeframe === card.key;
            const growth = formatGrowthLabel(card.summary.growthPercent, card.comparisonNoun);
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setTimeframe(card.key)}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  isSelected
                    ? 'border-[#0B1F3A] bg-slate-50/90'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0B1F3A]">{card.title}</span>
                  <span className="text-[11px] text-slate-500">{card.subtitle}</span>
                </div>
                <p className="mt-2 text-xl sm:text-2xl font-mono font-bold text-emerald-700 tabular-nums">
                  {formatGhs(card.summary.netEarnings)}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                  Net 90% · Gross {formatGhs(card.summary.grossSales)}
                </p>
                <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono tabular-nums text-slate-700">
                    {card.summary.paidOrdersCount}/{card.summary.ordersCount} paid
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 font-mono tabular-nums font-semibold ${
                      growth.direction === 'up'
                        ? 'text-emerald-700'
                        : growth.direction === 'down'
                        ? 'text-red-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {growth.direction === 'up' && <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />}
                    {growth.direction === 'down' && <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />}
                    <span>{growth.text}</span>
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Interactive Revenue & Orders Chart */}
        <div className="pt-2 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B1F3A]">
                {timeframeLabelMap[timeframe]}
              </h3>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                Window Totals: {formatGhs(chartStats.totalSeriesNet)} Net Seller Earnings ·{' '}
                {formatGhs(chartStats.totalSeriesGross)} Gross ·{' '}
                {chartStats.totalSeriesPaid} Confirmed / {chartStats.totalSeriesOrders} Total Orders
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 self-start">
              {(
                [
                  { id: 'netEarnings', label: 'Net Earnings (90%)' },
                  { id: 'grossSales', label: 'Gross Sales' },
                  { id: 'ordersCount', label: 'Order Volume' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setChartMetric(m.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    chartMetric === m.id
                      ? 'bg-white text-[#0B1F3A] border border-slate-200'
                      : 'text-slate-600 hover:text-[#0B1F3A]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {!chartStats.hasData ? (
            <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center space-y-3 bg-slate-50/60">
              <p className="font-display text-sm font-bold text-[#0B1F3A]">
                No confirmed sales recorded in this {timeframe} window yet
              </p>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                As soon as buyers place orders and you confirm payments, your daily, weekly, monthly,
                and annual revenue trends will appear here in real time.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigateTab('products')}
                  className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold whitespace-nowrap"
                >
                  Manage Catalog
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('orders')}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold whitespace-nowrap"
                >
                  Review Orders
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Hover / Active Point Summary Bar */}
              <div className="min-h-[38px] px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                {activePoint ? (
                  <>
                    <span className="font-bold text-[#0B1F3A]">{activePoint.label}</span>
                    <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-slate-700">
                      <span>
                        Net 90%: <strong className="text-emerald-700">{formatGhs(activePoint.netEarnings)}</strong>
                      </span>
                      <span>
                        Gross: <strong>{formatGhs(activePoint.grossSales)}</strong>
                      </span>
                      <span>
                        10% Fee: <strong>{formatGhs(activePoint.platformFees)}</strong>
                      </span>
                      <span>
                        Orders: <strong>{activePoint.paidOrdersCount}/{activePoint.ordersCount}</strong>
                      </span>
                      <span>
                        AOV: <strong>{formatGhs(activePoint.aov)}</strong>
                      </span>
                    </div>
                  </>
                ) : (
                  <span className="text-slate-500">
                    Hover or tap any bar to inspect exact revenue, platform fee, order count, and average order value.
                  </span>
                )}
              </div>

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                  className="w-full min-w-[540px] h-auto select-none"
                  role="img"
                  aria-label={timeframeLabelMap[timeframe]}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  {/* Horizontal Grid Lines + Y-Axis Labels */}
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = padTop + plotH - ratio * plotH;
                    const tickVal = chartStats.maxVal * ratio;
                    const label =
                      chartMetric === 'ordersCount'
                        ? String(Math.round(tickVal))
                        : formatCompactGhs(tickVal);
                    return (
                      <g key={ratio}>
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={svgWidth - padRight}
                          y2={y}
                          stroke="#E2E8F0"
                          strokeDasharray={ratio === 0 ? undefined : '3 3'}
                          strokeWidth={1}
                        />
                        <text
                          x={padLeft - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          fontSize="10"
                          fill="#64748B"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Bars */}
                  {series.map((pt, idx) => {
                    const val = getMetricValue(pt);
                    const barH = (val / chartStats.maxVal) * plotH;
                    const slotX = padLeft + idx * slotW;
                    const x = slotX + (slotW - barW) / 2;
                    const y = padTop + plotH - barH;
                    const isHover = hoveredIdx === idx;
                    const barFill =
                      chartMetric === 'netEarnings'
                        ? isHover
                          ? '#047857'
                          : '#10B981'
                        : chartMetric === 'grossSales'
                        ? isHover
                          ? '#0B1F3A'
                          : '#1E3A5F'
                        : isHover
                        ? '#EA580C'
                        : '#F97316';
                    return (
                      <g
                        key={pt.key}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onClick={() => setHoveredIdx(idx)}
                        className="cursor-pointer"
                      >
                        {/* Full-height invisible hover column */}
                        <rect
                          x={slotX}
                          y={padTop}
                          width={slotW}
                          height={plotH}
                          fill={isHover ? 'rgba(15, 23, 42, 0.04)' : 'transparent'}
                        />
                        <rect
                          x={x}
                          y={Math.max(padTop, y)}
                          width={barW}
                          height={Math.max(val > 0 ? 3 : 0, barH)}
                          rx={3}
                          fill={barFill}
                        />
                        {(idx % labelStep === 0 || idx === series.length - 1) && (
                          <text
                            x={slotX + slotW / 2}
                            y={svgHeight - 10}
                            textAnchor="middle"
                            fontSize="10"
                            fill={isHover ? '#0B1F3A' : '#64748B'}
                            fontWeight={isHover ? '700' : '500'}
                          >
                            {pt.shortLabel}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Trend Polyline Overlay */}
                  <polyline
                    fill="none"
                    stroke="#0B1F3A"
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={trendPolylinePoints}
                    pointerEvents="none"
                    opacity={0.75}
                  />
                  {series.map((pt, idx) => {
                    const val = getMetricValue(pt);
                    const cx = padLeft + idx * slotW + slotW / 2;
                    const cy = padTop + plotH - (val / chartStats.maxVal) * plotH;
                    const isHover = hoveredIdx === idx;
                    if (!isHover && val <= 0) return null;
                    return (
                      <circle
                        key={`dot-${pt.key}`}
                        cx={cx}
                        cy={cy}
                        r={isHover ? 4.5 : 2.5}
                        fill={isHover ? '#F97316' : '#0B1F3A'}
                        stroke="#FFFFFF"
                        strokeWidth={1.5}
                        pointerEvents="none"
                      />
                    );
                  })}
                </svg>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Strategic Insights + Customer & Operational Health Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Strategic Executive Briefings */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h3 className="font-display text-base font-bold text-[#0B1F3A]">
              Strategic Business Signals
            </h3>
            <span className="text-xs text-slate-500">Live database calculation</span>
          </div>

          {report.strategicInsights.length === 0 ? (
            <p className="text-sm text-slate-500">
              Publish products and fulfill customer orders to unlock live period comparisons,
              repeat-buyer retention rates, and inventory restock signals.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm text-slate-700">
              {report.strategicInsights.map((insight, idx) => (
                <li key={idx} className="py-2.5 flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-[#F97316] mt-0.5 tabular-nums">
                    0{idx + 1}.
                  </span>
                  <span className="leading-relaxed">{insight}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Period Breakdown Table for Current Timeframe */}
          <div className="pt-2">
            <h4 className="font-display text-sm font-bold text-[#0B1F3A] mb-2.5">
              {timeframe === 'yearly'
                ? `${report.selectedYear} Month-by-Month Year-End Ledger (Jan–Dec)`
                : `${timeframe.charAt(0).toUpperCase() + timeframe.slice(1)} Period Breakdown`}
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-72">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Period</th>
                    <th className="px-3 py-2 font-semibold text-right">Orders</th>
                    <th className="px-3 py-2 font-semibold text-right">Paid</th>
                    <th className="px-3 py-2 font-semibold text-right">Gross (GHS)</th>
                    <th className="px-3 py-2 font-semibold text-right">Net 90% (GHS)</th>
                    <th className="px-3 py-2 font-semibold text-right">10% Fee</th>
                    <th className="px-3 py-2 font-semibold text-right">AOV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {[...series].reverse().map((pt) => (
                    <tr key={pt.key} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-sans font-medium text-slate-800 whitespace-nowrap">
                        {pt.label}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700">{pt.ordersCount}</td>
                      <td className="px-3 py-2 text-right text-slate-700">{pt.paidOrdersCount}</td>
                      <td className="px-3 py-2 text-right text-[#0B1F3A]">
                        {pt.grossSales.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-700">
                        {pt.netEarnings.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-600">
                        {pt.platformFees.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-600">{pt.aov.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Customer Retention, Fulfillment & Operational Health */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <h3 className="font-display text-base font-bold text-[#0B1F3A]">
              Customer &amp; Operational Health
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">All-time lifetime conversion &amp; retention</p>
          </div>

          <dl className="divide-y divide-slate-100 text-xs">
            <div className="py-2.5 flex items-center justify-between gap-2">
              <dt className="text-slate-600">All-Time Net Earnings (90%)</dt>
              <dd className="font-mono font-bold text-emerald-700 tabular-nums">
                {formatGhs(summaries.allTime.netEarnings)}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <dt className="text-slate-600">Average Order Value (AOV)</dt>
              <dd className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                {formatGhs(summaries.allTime.aov)}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <dt className="text-slate-600">Unique / Repeat Buyers</dt>
              <dd className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                {customerMetrics.uniqueBuyers} / {customerMetrics.repeatBuyers} ({customerMetrics.repeatRatePercent}%)
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <dt className="text-slate-600">Payment Confirmation Rate</dt>
              <dd className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                {operationalHealth.paymentConfirmationRate}%
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <dt className="text-slate-600">Order Completion Rate</dt>
              <dd className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                {operationalHealth.orderCompletionRate}%
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <dt className="text-slate-600">Refund Rate / Cancelled</dt>
              <dd className="font-mono font-bold text-slate-700 tabular-nums">
                {operationalHealth.refundRate}% · {operationalHealth.cancelledOrdersCount} cancelled
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <dt className="text-slate-600">Storefront Rating</dt>
              <dd className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                {customerMetrics.totalReviews > 0
                  ? `${customerMetrics.averageRating.toFixed(1)} / 5 (${customerMetrics.totalReviews} reviews)`
                  : 'No reviews yet'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <dt className="text-slate-600">Stock Alerts (Low / Out)</dt>
              <dd
                className={`font-mono font-bold tabular-nums ${
                  operationalHealth.outOfStockCount > 0
                    ? 'text-red-700'
                    : operationalHealth.lowStockCount > 0
                    ? 'text-amber-700'
                    : 'text-emerald-700'
                }`}
              >
                {operationalHealth.lowStockCount} low · {operationalHealth.outOfStockCount} out
              </dd>
            </div>
          </dl>

          {/* Fulfillment Channel Split */}
          <div className="pt-2 border-t border-slate-200 space-y-2.5">
            <h4 className="font-display text-xs font-bold text-[#0B1F3A]">Fulfillment Channel Split</h4>
            {report.fulfillmentBreakdown.length === 0 ? (
              <p className="text-xs text-slate-500">No fulfillment history yet.</p>
            ) : (
              <div className="space-y-2">
                {report.fulfillmentBreakdown.map((fb) => (
                  <div key={fb.method} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-slate-700">{fb.method}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {fb.ordersCount} orders ({fb.sharePercent}%) · {formatGhs(fb.grossSales)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0B1F3A] rounded-full"
                        style={{ width: `${Math.min(100, Math.max(2, fb.sharePercent))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Year-End Executive Closing Ledger & Multi-Year Comparison */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#0B1F3A]">
              Year-End Financial Summary &amp; Multi-Year Comparison
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Annual closing figures for strategic tax, inventory, and profit planning
            </p>
          </div>
          {selectedYearRow && (
            <span className="text-xs font-mono tabular-nums text-slate-700">
              {selectedYearRow.year} Net: <strong className="text-emerald-700">{formatGhs(selectedYearRow.netEarnings)}</strong>
              {selectedYearRow.bestMonthLabel ? ` · Best Month: ${selectedYearRow.bestMonthLabel}` : ''}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Year</th>
                <th className="px-3 py-2.5 font-semibold text-right">Orders</th>
                <th className="px-3 py-2.5 font-semibold text-right">Paid</th>
                <th className="px-3 py-2.5 font-semibold text-right">Cancelled</th>
                <th className="px-3 py-2.5 font-semibold text-right">Gross Sales</th>
                <th className="px-3 py-2.5 font-semibold text-right">Your Net (90%)</th>
                <th className="px-3 py-2.5 font-semibold text-right">10% Fee</th>
                <th className="px-3 py-2.5 font-semibold text-right">Refunded</th>
                <th className="px-3 py-2.5 font-semibold text-right">AOV</th>
                <th className="px-3 py-2.5 font-semibold">Peak Month</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {report.yearlyComparison.map((yr) => (
                <tr
                  key={yr.year}
                  className={yr.year === report.selectedYear ? 'bg-slate-50 font-semibold' : 'hover:bg-slate-50/70'}
                >
                  <td className="px-3 py-2.5 font-bold text-[#0B1F3A]">{yr.year}</td>
                  <td className="px-3 py-2.5 text-right">{yr.ordersCount}</td>
                  <td className="px-3 py-2.5 text-right">{yr.paidOrdersCount}</td>
                  <td className="px-3 py-2.5 text-right text-slate-500">{yr.cancelledOrdersCount}</td>
                  <td className="px-3 py-2.5 text-right text-[#0B1F3A]">
                    GHS {yr.grossSales.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold text-emerald-700">
                    GHS {yr.netEarnings.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-600">
                    GHS {yr.platformFees.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-red-700">
                    GHS {yr.refundedAmount.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right">GHS {yr.aov.toFixed(2)}</td>
                  <td className="px-3 py-2.5 font-sans text-slate-700">
                    {yr.bestMonthLabel
                      ? `${yr.bestMonthLabel} (GHS ${yr.bestMonthNetEarnings.toFixed(2)})`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top Products & Category Performance + Recent Real-Time Order Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h3 className="font-display text-base font-bold text-[#0B1F3A]">
              Top-Performing Products &amp; Stock Watch
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('products')}
              className="text-xs font-semibold text-[#F97316] hover:underline whitespace-nowrap"
            >
              Manage Products
            </button>
          </div>

          {report.topProducts.length === 0 ? (
            <p className="text-xs text-slate-500">No products in catalog yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Product</th>
                    <th className="px-3 py-2 font-semibold">Category</th>
                    <th className="px-3 py-2 font-semibold text-right">Units Sold</th>
                    <th className="px-3 py-2 font-semibold text-right">Gross (GHS)</th>
                    <th className="px-3 py-2 font-semibold text-right">Net 90% (GHS)</th>
                    <th className="px-3 py-2 font-semibold text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.topProducts.map((tp) => (
                    <tr key={tp.productId} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-medium text-[#0B1F3A] max-w-[200px] truncate">
                        {tp.title}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{tp.categoryName}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {tp.unitsSold}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#0B1F3A]">
                        {tp.grossSales.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {tp.netEarnings.toFixed(2)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${
                          tp.currentStock <= 0
                            ? 'text-red-700'
                            : tp.currentStock <= 5
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {tp.currentStock <= 0
                          ? 'Out of stock'
                          : tp.currentStock <= 5
                          ? `${tp.currentStock} left (Low)`
                          : tp.currentStock}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Category Mix + Live Order Feed */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#0B1F3A] border-b border-slate-200 pb-2.5">
              Category Revenue Mix
            </h3>
            {report.categoryPerformance.length === 0 ? (
              <p className="text-xs text-slate-500">Confirmed category sales will appear here.</p>
            ) : (
              <div className="space-y-2.5">
                {report.categoryPerformance.map((cat) => (
                  <div key={cat.categoryName} className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-slate-800 truncate">{cat.categoryName}</span>
                      <span className="font-mono tabular-nums text-slate-600 shrink-0">
                        {cat.sharePercent}% · {formatGhs(cat.netEarnings)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#F97316] rounded-full"
                        style={{ width: `${Math.min(100, Math.max(2, cat.sharePercent))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-sm font-bold text-[#0B1F3A]">Recent Order Activity</h4>
              <button
                type="button"
                onClick={() => onNavigateTab('orders')}
                className="text-xs font-semibold text-[#F97316] hover:underline whitespace-nowrap"
              >
                All Orders
              </button>
            </div>
            {report.recentTransactions.length === 0 ? (
              <p className="text-xs text-slate-500">No recent transactions yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {report.recentTransactions.slice(0, 5).map((tx) => (
                  <li key={tx.orderId} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-[#0B1F3A] truncate">
                        {tx.orderReference} · {tx.buyerFirstName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {tx.paymentStatus} · {tx.orderStatus}
                      </p>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-emerald-700 shrink-0">
                      {formatGhs(tx.netEarnings)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
