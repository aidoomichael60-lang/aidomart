import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CreditCard,
  HelpCircle,
  Search,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { FaqEntry } from '../types/marketplace';

interface FaqPageProps {
  onNavigate: (path: string) => void;
}

type CategoryFilter = 'all' | 'buyer' | 'seller' | 'payment';

const CATEGORY_META: Record<'buyer' | 'seller' | 'payment', { label: string; badgeClass: string }> = {
  buyer: {
    label: 'Buyer Questions',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  seller: {
    label: 'Seller Questions',
    badgeClass: 'bg-orange-50 text-[#F97316] border-orange-200',
  },
  payment: {
    label: 'Payment Questions',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};

export function FaqPage({ onNavigate }: FaqPageProps) {
  const [faqs, setFaqs] = useState<FaqEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [openIds, setOpenIds] = useState<Record<number, boolean>>({});

  useEffect(() => {
    setLoading(true);
    apiRequest<{ faqs: FaqEntry[] }>('/api/marketplace/faqs')
      .then((res) => {
        const list = res.faqs || [];
        setFaqs(list);
        // Open first item of each category by default for effortless scanning
        const initialOpen: Record<number, boolean> = {};
        for (const cat of ['buyer', 'seller', 'payment'] as const) {
          const first = list.find((f) => f.category === cat);
          if (first) initialOpen[first.id] = true;
        }
        setOpenIds(initialOpen);
      })
      .catch((err: any) => {
        setError(err?.message || 'Unable to load frequently asked questions right now.');
      })
      .finally(() => setLoading(false));
  }, []);

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return faqs.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      return f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q);
    });
  }, [faqs, categoryFilter, searchQuery]);

  const groupedFaqs = useMemo(() => {
    const order: Array<'buyer' | 'seller' | 'payment'> = ['buyer', 'seller', 'payment'];
    return order
      .map((cat) => ({
        category: cat,
        items: filteredFaqs.filter((f) => f.category === cat),
      }))
      .filter((g) => g.items.length > 0);
  }, [filteredFaqs]);

  const toggleItem = (id: number) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAllVisible = () => {
    const next: Record<number, boolean> = { ...openIds };
    for (const item of filteredFaqs) next[item.id] = true;
    setOpenIds(next);
  };

  const collapseAllVisible = () => {
    const next: Record<number, boolean> = { ...openIds };
    for (const item of filteredFaqs) next[item.id] = false;
    setOpenIds(next);
  };

  return (
    <div className="w-full max-w-full overflow-x-clip">
      <section className="bg-[#0B1F3A] text-white border-b border-white/10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-4">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-[#F97316]">
            Help Center
          </span>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold">
            Frequently Asked Questions
          </h1>
          <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
            Clear, accurate answers covering shopping on AIDOOMART, seller registration and approval, the 10% platform commission, online payments, tracking, and refunds.
          </p>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Search & Category Controls */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search buyer, seller, or payment questions..."
              className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F97316]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  categoryFilter === 'all'
                    ? 'bg-[#0B1F3A] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All ({faqs.length})
              </button>
              <button
                type="button"
                onClick={() => setCategoryFilter('buyer')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  categoryFilter === 'buyer'
                    ? 'bg-[#0B1F3A] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#F97316]" />
                <span>Buyer Questions</span>
              </button>
              <button
                type="button"
                onClick={() => setCategoryFilter('seller')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  categoryFilter === 'seller'
                    ? 'bg-[#0B1F3A] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Store className="w-3.5 h-3.5 text-[#F97316]" />
                <span>Seller Questions</span>
              </button>
              <button
                type="button"
                onClick={() => setCategoryFilter('payment')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  categoryFilter === 'payment'
                    ? 'bg-[#0B1F3A] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 text-[#F97316]" />
                <span>Payment Questions</span>
              </button>
            </div>

            {filteredFaqs.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={expandAllVisible}
                  className="font-semibold text-[#0B1F3A] hover:text-[#F97316]"
                >
                  Expand all
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={collapseAllVisible}
                  className="font-semibold text-slate-600 hover:text-[#0B1F3A]"
                >
                  Collapse all
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Commission Quick Callout */}
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-slate-800">
            <strong className="text-[#0B1F3A]">Transparent 10% Commission Rule:</strong> For every GHS 100.00 product sale, AIDOOMART takes GHS 10.00 (10%) commission and allocates GHS 90.00 (90%) to the seller before applicable provider charges.
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/seller-policy')}
            className="shrink-0 px-3.5 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold hover:bg-[#122E53]"
          >
            Seller Policy
          </button>
        </div>

        {/* FAQ Groups */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-16 bg-slate-200 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-5 text-sm">
            {error}
          </div>
        ) : groupedFaqs.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
            <HelpCircle className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-[#0B1F3A]">No matching questions found</p>
            <p className="text-xs text-slate-600">
              Try clearing your search filter or reach our support team directly on the Contact page.
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {groupedFaqs.map((group) => {
              const meta = CATEGORY_META[group.category];
              return (
                <section key={group.category} className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded border ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      ({group.items.length})
                    </span>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
                    {group.items.map((item) => {
                      const isOpen = Boolean(openIds[item.id]);
                      return (
                        <div key={item.id} className="transition-colors">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => toggleItem(item.id)}
                            className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                          >
                            <span className="font-display text-sm sm:text-base font-bold text-[#0B1F3A]">
                              {item.question}
                            </span>
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4 text-[#F97316] shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                          </button>
                          {isOpen && (
                            <div className="px-5 pb-4 text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line border-t border-slate-100 pt-3 bg-slate-50/60">
                              {item.answer}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {/* Still Have Questions CTA */}
        <section className="bg-[#0B1F3A] text-white rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold">Still need help with an order or seller application?</h2>
            <p className="text-xs sm:text-sm text-slate-200">
              Send a message directly to the AIDOOMART Customer Support team or review our legal policies.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/contact')}
              className="px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold"
            >
              Contact Support
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/refund-policy')}
              className="px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
            >
              Refund Policy
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
