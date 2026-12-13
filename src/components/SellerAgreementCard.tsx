import React from 'react';
import { CheckCircle2, FileCheck2 } from 'lucide-react';
import { PLATFORM_FEE_PERCENT, SELLER_AGREEMENT_VERSION } from '../types/marketplace';

interface SellerAgreementCardProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  acceptedAlready?: boolean;
  acceptedAt?: string | null;
  acceptedVersion?: string;
  disabled?: boolean;
  onAcceptSubmit?: () => void;
  submitting?: boolean;
  actionLabel?: string;
}

export function SellerAgreementCard({
  checked,
  onChange,
  acceptedAlready = false,
  acceptedAt = null,
  acceptedVersion = SELLER_AGREEMENT_VERSION,
  disabled = false,
  onAcceptSubmit,
  submitting = false,
  actionLabel = 'Accept Seller Agreement',
}: SellerAgreementCardProps) {
  if (acceptedAlready) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#0B1F3A]">
              AIDOOMART Seller Platform Agreement Active (v{acceptedVersion || SELLER_AGREEMENT_VERSION})
            </p>
            <p className="text-emerald-800 mt-0.5 tabular-nums">
              {PLATFORM_FEE_PERCENT}% flat platform commission · {100 - PLATFORM_FEE_PERCENT}% automated seller payout
              {acceptedAt ? ` · Signed ${new Date(acceptedAt).toLocaleString()}` : ''}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-300 bg-slate-50 p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileCheck2 className="w-4 h-4 text-[#F97316] shrink-0" />
          <h3 className="font-display text-sm font-bold text-[#0B1F3A]">
            AIDOOMART Seller Platform Agreement (v{SELLER_AGREEMENT_VERSION})
          </h3>
        </div>
        <span className="px-2 py-0.5 rounded bg-orange-100 text-[#F97316] text-[11px] font-bold tabular-nums shrink-0">
          {PLATFORM_FEE_PERCENT}% Commission
        </span>
      </div>

      <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3.5 text-xs text-slate-700 space-y-2 leading-relaxed">
        <p>
          <strong>1. Flat {PLATFORM_FEE_PERCENT}% Marketplace Commission &amp; Split Payouts:</strong> By selling on AIDOOMART, you authorize AIDOOMART to deduct a flat{' '}
          <strong className="tabular-nums">{PLATFORM_FEE_PERCENT}%</strong> platform fee from every completed order, with{' '}
          <strong className="tabular-nums">{100 - PLATFORM_FEE_PERCENT}%</strong> settled directly to your verified Ghana Mobile Money or bank account via automated split payouts.
        </p>
        <p>
          <strong>2. Verified Settlement Account &amp; Compliance:</strong> You confirm that the Mobile Money or bank account linked to your automated payout profile belongs legitimately to you or your registered business and matches your submitted seller identity records.
        </p>
        <p>
          <strong>3. Staged Refund Policy &amp; Buyer Protection:</strong> Buyers may submit refund claims backed by a valid reason and explanation. You agree to review claims promptly (approve or dispute with evidence). Disputed claims escalate to AIDOOMART Administrators, whose refund rulings—including automated online payment reversals—are binding.
        </p>
        <p>
          <strong>4. Real Dispatch &amp; Delivery Confirmation PIN:</strong> All dispatched orders require genuine courier/rider details and a waybill/tracking number. Completion requires verification using the buyer&apos;s 6-digit Delivery Confirmation PIN or direct buyer confirmation.
        </p>
        <p>
          <strong>5. Authentic Listings:</strong> Counterfeit, prohibited, or misrepresented merchandise may result in product removal, held payouts, or account suspension.
        </p>
      </div>

      <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer select-none">
        <input
          type="checkbox"
          disabled={disabled}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#F97316] focus:ring-[#F97316]"
        />
        <span>
          I have read and agree to the <strong>AIDOOMART Seller Platform Agreement</strong>, including the{' '}
          <strong className="tabular-nums">{PLATFORM_FEE_PERCENT}% flat platform commission</strong>, automated split payout rules, staged refund arbitration, and delivery PIN verification.
        </span>
      </label>

      {onAcceptSubmit && (
        <button
          type="button"
          disabled={disabled || submitting || !checked}
          onClick={onAcceptSubmit}
          className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] disabled:opacity-50 text-white text-xs font-semibold transition-colors"
        >
          {submitting ? 'Recording Acceptance...' : actionLabel}
        </button>
      )}
    </div>
  );
}
