import React, { useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';

const DELETION_REASONS = [
  'Delivery was too slow or had issues',
  'Product quality or seller experience',
  'Prices or delivery fees were too high',
  'Payment or checkout trouble',
  'Privacy or security concerns',
  'Creating a different account',
  'No longer need the account',
  'Other',
] as const;

interface DeleteAccountCardProps {
  role: 'buyer' | 'seller';
  onDeleted: () => Promise<void> | void;
}

export function DeleteAccountCard({ role, onDeleted }: DeleteAccountCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const resetForm = () => {
    setReason('');
    setDetails('');
    setConfirmText('');
    setError('');
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!reason) {
      setError('Please select a reason for closing your account.');
      return;
    }
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Please type DELETE to confirm.');
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/auth/delete-account', {
        method: 'POST',
        body: {
          confirmText: confirmText.trim().toUpperCase(),
          reason,
          details: details.trim(),
        },
      });
      await onDeleted();
    } catch (err: any) {
      setError(err?.message || 'Could not delete your account right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-red-200 rounded-xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="font-display text-base font-bold text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Delete Account</span>
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Permanently close your {role} account and remove your personal profile, login credentials, sessions, notifications, and saved items.
            {role === 'seller' && ' Your storefront and published listings will be taken offline immediately.'}
          </p>
        </div>

        {!expanded && (
          <button
            type="button"
            onClick={() => {
              setExpanded(true);
              resetForm();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete My Account</span>
          </button>
        )}
      </div>

      {expanded && (
        <form onSubmit={handleDelete} className="pt-3 border-t border-red-100 space-y-3">
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
            <p className="font-semibold">This action cannot be undone.</p>
            <p>
              All active orders must be completed or cancelled first. Anonymized order receipts may be retained solely as required for accounting and legal obligations.
            </p>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Why are you leaving? *
              </label>
              <select
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full max-w-md px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                <option value="">Select a reason...</option>
                {DELETION_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                How can we improve? (Optional)
              </label>
              <textarea
                rows={2}
                maxLength={300}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Share any delivery, pricing, or service issues so we can fix them..."
                className="w-full max-w-md px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Saved anonymously without your name, email address, or phone number.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Type <span className="font-mono text-red-700">DELETE</span> to confirm
            </label>
            <input
              type="text"
              autoComplete="off"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              className="w-full max-w-xs px-3 py-2 border border-red-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>

          {error && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-lg">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={submitting || !reason || confirmText.trim().toUpperCase() !== 'DELETE'}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{submitting ? 'Deleting Account...' : 'Permanently Delete Account'}</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setExpanded(false);
                resetForm();
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
