import React, { useState } from 'react';
import { Calendar, Edit3, PauseCircle, PlayCircle, Plus, Sparkles, Trash2, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { PromoTagGraphic } from './PromoTagGraphic';
import { OCCASION_CAMPAIGN_OPTIONS, getCampaignTheme } from '../utils/campaignTheme';

export interface PlatformCampaignItem {
  id: number;
  title: string;
  campaignType: string;
  discountPercent: number;
  audience: 'new_buyers' | 'all_buyers';
  newAccountDays: number;
  maxOrdersPerBuyer: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  effectiveStatus: 'Scheduled' | 'Active' | 'Expired' | 'Deactivated';
  createdAt: string;
  updatedAt: string;
}

interface AdminPlatformCampaignsPanelProps {
  campaigns: PlatformCampaignItem[];
  onChanged: (nextCampaigns: PlatformCampaignItem[], message: string) => void;
  onError: (message: string) => void;
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminPlatformCampaignsPanel({
  campaigns,
  onChanged,
  onError,
}: AdminPlatformCampaignsPanelProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [campaignType, setCampaignType] = useState('Newcomer Welcome');
  const [discountPercent, setDiscountPercent] = useState('10');
  const [audience, setAudience] = useState<'new_buyers' | 'all_buyers'>('new_buyers');
  const [newAccountDays, setNewAccountDays] = useState('30');
  const [minOrderAmount, setMinOrderAmount] = useState('');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCampaignType('Newcomer Welcome');
    setDiscountPercent('10');
    setAudience('new_buyers');
    setNewAccountDays('30');
    setMinOrderAmount('');
    setMaxDiscountAmount('');
    setStartsAt('');
    setExpiresAt('');
    setIsActive(true);
  };

  const handleEdit = (c: PlatformCampaignItem) => {
    setEditingId(c.id);
    setTitle(c.title);
    setCampaignType(c.campaignType || 'Newcomer Welcome');
    setDiscountPercent(String(c.discountPercent));
    setAudience(c.audience);
    setNewAccountDays(String(c.newAccountDays ?? 30));
    setMinOrderAmount(c.minOrderAmount && c.minOrderAmount > 0 ? String(c.minOrderAmount) : '');
    setMaxDiscountAmount(c.maxDiscountAmount && c.maxDiscountAmount > 0 ? String(c.maxDiscountAmount) : '');
    setStartsAt(toDatetimeLocalValue(c.startsAt));
    setExpiresAt(toDatetimeLocalValue(c.expiresAt));
    setIsActive(c.isActive);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(discountPercent);
    if (!Number.isFinite(pct) || pct < 1 || pct > 90) {
      onError('Discount percentage must be between 1% and 90%.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        campaignType: campaignType.trim(),
        discountPercent: pct,
        audience,
        newAccountDays: audience === 'new_buyers' ? Number(newAccountDays) : 0,
        minOrderAmount: minOrderAmount.trim() ? Number(minOrderAmount) : 0,
        maxDiscountAmount: maxDiscountAmount.trim() ? Number(maxDiscountAmount) : 0,
        startsAt: startsAt ? new Date(startsAt).toISOString() : '',
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : '',
        isActive,
      };

      const res = editingId
        ? await apiRequest<{ message: string; campaigns: PlatformCampaignItem[] }>(
            `/api/admin/platform-campaigns/${editingId}`,
            { method: 'PUT', body: payload }
          )
        : await apiRequest<{ message: string; campaigns: PlatformCampaignItem[] }>(
            '/api/admin/platform-campaigns',
            { method: 'POST', body: payload }
          );

      resetForm();
      onChanged(res.campaigns || [], res.message);
    } catch (err: any) {
      onError(err?.message || 'Could not save discount campaign.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (c: PlatformCampaignItem) => {
    setBusyId(c.id);
    try {
      const res = await apiRequest<{ message: string; campaigns: PlatformCampaignItem[] }>(
        `/api/admin/platform-campaigns/${c.id}/toggle`,
        { method: 'PATCH', body: { isActive: !c.isActive } }
      );
      onChanged(res.campaigns || [], res.message);
    } catch (err: any) {
      onError(err?.message || 'Could not update campaign status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyId(id);
    try {
      const res = await apiRequest<{ message: string; campaigns: PlatformCampaignItem[] }>(
        `/api/admin/platform-campaigns/${id}`,
        { method: 'DELETE' }
      );
      setConfirmDeleteId(null);
      if (editingId === id) resetForm();
      onChanged(res.campaigns || [], res.message);
    } catch (err: any) {
      onError(err?.message || 'Could not delete campaign.');
    } finally {
      setBusyId(null);
    }
  };

  const statusBadge = (status: PlatformCampaignItem['effectiveStatus']) => {
    if (status === 'Active') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'Scheduled') return 'bg-blue-50 text-blue-700 border-blue-200';
    if (status === 'Expired') return 'bg-slate-100 text-slate-600 border-slate-300';
    return 'bg-amber-50 text-amber-800 border-amber-200';
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-base font-bold text-[#0B1F3A] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#F97316]" />
            <span>Platform Newcomer &amp; Occasion Discounts</span>
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Set automatic percentage discounts across AIDOOMART with no promo code needed. Newcomer discounts stay hidden from returning buyers and apply automatically at checkout only for eligible new accounts.
          </p>
        </div>
        <span className="px-2.5 py-1 rounded bg-orange-50 border border-orange-200 text-[#9A3412] text-[11px] font-semibold shrink-0 self-start">
          Auto-Applied · No Code
        </span>
      </div>

      <form onSubmit={handleSubmit} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Campaign Name
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={audience === 'new_buyers' ? 'e.g. Welcome Sale' : 'e.g. Christmas Special'}
              className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Discount (%)
            </label>
            <input
              type="number"
              required
              min={1}
              max={90}
              step="0.5"
              value={discountPercent}
              onChange={(e) => setDiscountPercent(e.target.value)}
              className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Occasion / Type
            </label>
            <select
              value={campaignType}
              onChange={(e) => setCampaignType(e.target.value)}
              className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
            >
              {OCCASION_CAMPAIGN_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setAudience('new_buyers');
              if (campaignType === 'General Site Sale') setCampaignType('Newcomer Welcome');
            }}
            className={`text-left p-3 rounded-lg border transition-colors ${
              audience === 'new_buyers'
                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            <p className="text-xs font-bold flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              <span>New Buyers Only</span>
            </p>
            <p className={`text-[11px] mt-0.5 ${audience === 'new_buyers' ? 'text-slate-200' : 'text-slate-500'}`}>
              Hidden from returning shoppers and guests. Automatically unlocks for eligible newly registered buyers.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setAudience('all_buyers');
              if (campaignType === 'Newcomer Welcome') setCampaignType('Holiday / Seasonal');
            }}
            className={`text-left p-3 rounded-lg border transition-colors ${
              audience === 'all_buyers'
                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            <p className="text-xs font-bold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>All Shoppers (Occasion Sale)</span>
            </p>
            <p className={`text-[11px] mt-0.5 ${audience === 'all_buyers' ? 'text-slate-200' : 'text-slate-500'}`}>
              Visible and auto-applied for everyone during holidays, flash sales, and special events.
            </p>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {audience === 'new_buyers' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                New Account Window (1st order only)
              </label>
              <select
                value={newAccountDays}
                onChange={(e) => setNewAccountDays(e.target.value)}
                className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
              >
                <option value="7">First 7 days after signup</option>
                <option value="14">First 14 days after signup</option>
                <option value="30">First 30 days after signup (Default)</option>
                <option value="60">First 60 days after signup</option>
                <option value="0">Any time before 1st order</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Min. Order Spend (GHS, optional)
            </label>
            <input
              type="number"
              min={0}
              max={1000000}
              step="1"
              value={minOrderAmount}
              onChange={(e) => setMinOrderAmount(e.target.value)}
              placeholder="0 = no minimum"
              className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Max Discount Cap (GHS, optional)
            </label>
            <input
              type="number"
              min={0}
              max={1000000}
              step="1"
              value={maxDiscountAmount}
              onChange={(e) => setMaxDiscountAmount(e.target.value)}
              placeholder="0 = no cap"
              className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Start Date (optional)
            </label>
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              End Date (optional)
            </label>
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
            />
          </div>
        </div>

        {/* Live Celebration Preview */}
        {(() => {
          const previewTheme = getCampaignTheme(campaignType, title);
          const isDark = previewTheme.id === 'newyear' || previewTheme.id === 'blackfriday';
          return (
            <div className={`rounded-xl border p-3 flex items-center gap-3 ${previewTheme.bannerClass}`}>
              <PromoTagGraphic
                discountPercent={Math.max(1, Math.min(90, Number(discountPercent) || 10))}
                campaignType={campaignType}
                title={title}
                size="md"
                className="shrink-0"
              />
              <div className="min-w-0">
                <p className={`text-[11px] font-semibold ${isDark ? 'text-amber-200/90' : 'text-slate-500'}`}>
                  Live Celebration Preview · {previewTheme.label}
                </p>
                <p className={`text-xs sm:text-sm font-bold truncate ${previewTheme.titleTextClass}`}>
                  {Number(discountPercent) || 10}% OFF · {title.trim() || previewTheme.shortSaleLabel}
                </p>
                <p className={`text-[11px] truncate ${isDark ? 'text-slate-200' : 'text-slate-600'}`}>
                  {audience === 'new_buyers'
                    ? `1st order only · ${Number(newAccountDays) === 0 ? 'Any time before 1st order' : `Within ${newAccountDays} days of signup`}`
                    : 'All shoppers'}
                  {Number(minOrderAmount) > 0 ? ` · Min GHS ${Number(minOrderAmount).toFixed(0)}` : ''}
                  {Number(maxDiscountAmount) > 0 ? ` · Up to GHS ${Number(maxDiscountAmount).toFixed(0)} off` : ''}
                </p>
              </div>
            </div>
          );
        })()}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Active immediately</span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[38px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
              >
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? 'Saving...'
                  : editingId
                    ? 'Save Campaign Changes'
                    : 'Launch Automatic Discount'}
              </span>
            </button>
          </div>
        </div>
        <p className="text-[11px] text-slate-500">
          When a product also has a seller sale, private code, or bulk discount, checkout automatically applies only the single highest discount (never stacked).
        </p>
      </form>

      <div className="space-y-2">
        <h3 className="text-xs font-bold text-[#0B1F3A]">
          Saved Platform Campaigns ({campaigns.length})
        </h3>
        {campaigns.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            No platform-wide newcomer or occasion discounts yet. Create one above to run automatic site-wide savings.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {campaigns.map((c) => {
              const isBusy = busyId === c.id;
              return (
                <div
                  key={c.id}
                  className="p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {(() => {
                        const rowTheme = getCampaignTheme(c.campaignType, c.title);
                        return (
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${rowTheme.chipClass}`}>
                            {rowTheme.badgeTag}
                          </span>
                        );
                      })()}
                      <span className="font-bold text-sm text-[#0B1F3A]">{c.title}</span>
                      <span className="px-2 py-0.5 rounded bg-orange-50 border border-orange-200 text-[#EA580C] font-mono font-bold text-[11px]">
                        -{c.discountPercent}% OFF
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadge(
                          c.effectiveStatus
                        )}`}
                      >
                        {c.effectiveStatus}
                      </span>
                    </div>
                    <p className="text-slate-600">
                      {c.campaignType} ·{' '}
                      {c.audience === 'new_buyers'
                        ? `New buyers · 1st order only (${
                            c.newAccountDays === 0
                              ? 'any time before 1st order'
                              : `${c.newAccountDays}-day window`
                          })`
                        : 'All shoppers'}
                      {c.minOrderAmount && c.minOrderAmount > 0 ? ` · Min GHS ${c.minOrderAmount.toFixed(2)}` : ''}
                      {c.maxDiscountAmount && c.maxDiscountAmount > 0 ? ` · Max off GHS ${c.maxDiscountAmount.toFixed(2)}` : ''}
                    </p>
                    {(c.startsAt || c.expiresAt) && (
                      <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        <span>
                          {c.startsAt ? `From ${new Date(c.startsAt).toLocaleString()}` : 'Starts immediately'}
                          {c.expiresAt ? ` · Ends ${new Date(c.expiresAt).toLocaleString()}` : ' · No end date'}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleEdit(c)}
                      className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggle(c)}
                      className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0B1F3A] font-semibold"
                    >
                      {c.isActive ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Resume</span>
                        </>
                      )}
                    </button>
                    {confirmDeleteId === c.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(c.id)}
                          className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[34px] px-2 py-1.5 rounded-lg border border-slate-300 text-slate-600 font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(c.id)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
