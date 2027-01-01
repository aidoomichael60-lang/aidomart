import React, { useCallback, useEffect, useState } from 'react';
import { Eye, RefreshCw, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface DelegatedAdminSummary {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
  accountStatus: string;
  createdAt: string;
  stats: {
    totalActions: number;
    sellersApproved: number;
    sellersRejectedOrSuspended: number;
    sellersInfoRequested: number;
    documentsViewed: number;
    productsModerated: number;
    refundsDecided: number;
    promotionsManaged: number;
    userStatusChanges: number;
    lastLoginAt: string | null;
    lastActionAt: string | null;
  };
}

interface OversightLogEntry {
  id: number;
  actorUserId: number | null;
  actorName: string;
  actorEmail: string;
  actorIsMainAdmin: boolean;
  category: string;
  actionType: string;
  targetType: string;
  targetId: string;
  summary: string;
  details: string;
  ipAddress: string;
  createdAt: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  all: 'All Actions',
  login: 'Sign-Ins',
  sellers: 'Seller Approvals & Reviews',
  documents: 'Documents Viewed',
  products: 'Product Moderation',
  promotions: 'Promotions & Discounts',
  refunds: 'Refund Decisions',
  users: 'User Status Changes',
  categories: 'Categories',
  complaints: 'Complaints',
  content: 'Content & Policies',
  settings: 'Settings',
};

function categoryBadgeClasses(category: string): string {
  switch (category) {
    case 'sellers':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'documents':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'login':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'products':
      return 'bg-purple-50 text-purple-800 border-purple-200';
    case 'refunds':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'promotions':
      return 'bg-orange-50 text-[#9A3412] border-orange-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export function AdminOversightPanel() {
  const [delegatedAdmins, setDelegatedAdmins] = useState<DelegatedAdminSummary[]>([]);
  const [logs, setLogs] = useState<OversightLogEntry[]>([]);
  const [selectedAdminId, setSelectedAdminId] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [includeMain, setIncludeMain] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const loadOversight = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (selectedAdminId !== 'all') qs.set('adminId', selectedAdminId);
      if (selectedCategory !== 'all') qs.set('category', selectedCategory);
      if (includeMain) qs.set('includeMain', '1');
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const res = await apiRequest<{
        delegatedAdmins: DelegatedAdminSummary[];
        logs: OversightLogEntry[];
      }>(`/api/admin/oversight${query}`);
      setDelegatedAdmins(res.delegatedAdmins || []);
      setLogs(res.logs || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load activity records.');
    } finally {
      setLoading(false);
    }
  }, [selectedAdminId, selectedCategory, includeMain]);

  useEffect(() => {
    loadOversight();
  }, [loadOversight]);

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#0B1F3A] flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#F97316]" />
              <span>Private Admin Activity Log</span>
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Visible strictly to your Main Administrator account. Delegated administrators have no access to this page or any record of its existence.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
              Owner Only
            </span>
            <button
              type="button"
              onClick={loadOversight}
              disabled={loading}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1F3A]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Per-Delegated-Admin Summary Cards */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-bold text-[#0B1F3A]">
            Delegated Administrator Summaries ({delegatedAdmins.length})
          </h3>
          {delegatedAdmins.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              No delegated administrator accounts exist yet. Once you create one in the <strong>Accounts</strong> tab, every sign-in, seller approval, document view, product action, refund ruling, and setting change they make will appear here automatically.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {delegatedAdmins.map((adm) => {
                const isSelected = selectedAdminId === String(adm.id);
                return (
                  <button
                    key={adm.id}
                    type="button"
                    onClick={() => setSelectedAdminId(isSelected ? 'all' : String(adm.id))}
                    className={`text-left rounded-xl border p-4 space-y-3 transition-colors ${
                      isSelected
                        ? 'border-[#0B1F3A] bg-slate-50 ring-1 ring-[#0B1F3A]'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-[#0B1F3A] break-words">{adm.fullName}</p>
                        <p className="text-xs text-slate-600 break-all">{adm.email}</p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                          adm.accountStatus === 'Active'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        {adm.accountStatus}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-[11px]">
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                        <p className="text-slate-500">Approved</p>
                        <p className="font-mono font-bold text-emerald-700 text-sm tabular-nums">
                          {adm.stats.sellersApproved}
                        </p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                        <p className="text-slate-500">Rejected</p>
                        <p className="font-mono font-bold text-red-700 text-sm tabular-nums">
                          {adm.stats.sellersRejectedOrSuspended}
                        </p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                        <p className="text-slate-500">Docs Seen</p>
                        <p className="font-mono font-bold text-amber-700 text-sm tabular-nums">
                          {adm.stats.documentsViewed}
                        </p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                        <p className="text-slate-500">Products</p>
                        <p className="font-mono font-bold text-[#0B1F3A] text-sm tabular-nums">
                          {adm.stats.productsModerated}
                        </p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                        <p className="text-slate-500">Total</p>
                        <p className="font-mono font-bold text-[#0B1F3A] text-sm tabular-nums">
                          {adm.stats.totalActions}
                        </p>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 tabular-nums">
                      Last sign-in:{' '}
                      {adm.stats.lastLoginAt
                        ? new Date(
                            adm.stats.lastLoginAt.includes('T')
                              ? adm.stats.lastLoginAt
                              : `${adm.stats.lastLoginAt.replace(' ', 'T')}Z`
                          ).toLocaleString()
                        : 'Never'}
                      {' · '}
                      Refunds: {adm.stats.refundsDecided} · Promos: {adm.stats.promotionsManaged}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-slate-200">
          <select
            value={selectedAdminId}
            onChange={(e) => setSelectedAdminId(e.target.value)}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
          >
            <option value="all">All Delegated Admins</option>
            {delegatedAdmins.map((adm) => (
              <option key={adm.id} value={String(adm.id)}>
                {adm.fullName} ({adm.email})
              </option>
            ))}
          </select>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
          >
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer sm:ml-auto">
            <input
              type="checkbox"
              checked={includeMain}
              onChange={(e) => setIncludeMain(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Include my own actions</span>
          </label>
        </div>

        {/* Timeline */}
        {loading ? (
          <p className="text-xs text-slate-500 py-6 text-center">Loading activity records...</p>
        ) : logs.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center bg-slate-50 border border-slate-200 rounded-lg">
            No matching administrator actions recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs max-h-[560px] overflow-y-auto">
            {logs.map((log) => {
              const dateStr = log.createdAt.includes('T')
                ? log.createdAt
                : `${log.createdAt.replace(' ', 'T')}Z`;
              return (
                <div key={log.id} className="p-3.5 sm:p-4 bg-white space-y-1.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-bold text-[#0B1F3A] break-words">{log.summary}</p>
                      <p className="text-[11px] text-slate-600 break-all">
                        <strong>{log.actorName || 'Admin'}</strong> ({log.actorEmail})
                        {log.actorIsMainAdmin ? ' · Main Admin' : ' · Delegated Admin'}
                        {log.ipAddress ? ` · IP ${log.ipAddress}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${categoryBadgeClasses(
                          log.category
                        )}`}
                      >
                        {CATEGORY_LABELS[log.category] || log.category}
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums whitespace-nowrap">
                        {new Date(dateStr).toLocaleString()}
                      </span>
                    </div>
                  </div>
                  {log.details && (
                    <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 break-words">
                      {log.details}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
