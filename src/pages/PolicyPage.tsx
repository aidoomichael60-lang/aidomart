import React, { useEffect, useState } from 'react';
import { FileText, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PolicyDocument } from '../types/marketplace';

interface PolicyPageProps {
  slug: 'terms' | 'shipping-policy' | 'refund-policy' | 'privacy-policy' | 'seller-policy';
  onNavigate: (path: string) => void;
}

const POLICY_NAV: Array<{ slug: PolicyPageProps['slug']; label: string; path: string }> = [
  { slug: 'terms', label: 'Terms of Service', path: '/terms' },
  { slug: 'shipping-policy', label: 'Shipping & Delivery Policy', path: '/shipping-policy' },
  { slug: 'refund-policy', label: 'Refund & Cancellation Policy', path: '/refund-policy' },
  { slug: 'privacy-policy', label: 'Privacy Policy', path: '/privacy-policy' },
  { slug: 'seller-policy', label: 'Seller Policy', path: '/seller-policy' },
];

export function PolicyPage({ slug, onNavigate }: PolicyPageProps) {
  const [policy, setPolicy] = useState<PolicyDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    apiRequest<{ policy: PolicyDocument }>(`/api/marketplace/policies/${encodeURIComponent(slug)}`)
      .then((res) => setPolicy(res.policy))
      .catch((err: any) => setError(err?.message || 'Unable to load policy document.'))
      .finally(() => setLoading(false));
  }, [slug]);

  return (
    <div className="w-full max-w-full overflow-x-clip">
      <section className="bg-[#0B1F3A] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-3">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-[#F97316]">
            AIDOOMART Legal &amp; Compliance
          </span>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold">
            {policy?.title || POLICY_NAV.find((p) => p.slug === slug)?.label}
          </h1>
          {policy?.subtitle && (
            <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
              {policy.subtitle}
            </p>
          )}
          {policy?.lastUpdated && (
            <p className="text-xs text-slate-300">
              Last updated: <span className="font-semibold text-white">{policy.lastUpdated}</span>
            </p>
          )}
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Policy Navigation Sidebar */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 px-2 pb-1">
              Marketplace Policies
            </p>
            {POLICY_NAV.map((item) => {
              const active = item.slug === slug;
              return (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors ${
                    active
                      ? 'bg-[#0B1F3A] text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-[#0B1F3A]'
                  }`}
                >
                  <FileText className={`w-4 h-4 shrink-0 ${active ? 'text-[#F97316]' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 space-y-2 text-xs text-slate-700">
            <div className="flex items-center gap-2 font-bold text-[#0B1F3A]">
              <ShieldCheck className="w-4 h-4 text-[#F97316]" />
              <span>Questions about our policies?</span>
            </div>
            <p className="leading-relaxed">
              Visit our FAQ or contact the AIDOOMART Customer Support team directly for clarification.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('/faq')}
                className="px-3 py-1.5 rounded bg-white border border-slate-300 font-semibold text-[#0B1F3A]"
              >
                Read FAQ
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/contact')}
                className="px-3 py-1.5 rounded bg-[#F97316] text-white font-semibold"
              >
                Contact Support
              </button>
            </div>
          </div>
        </aside>

        {/* Policy Body */}
        <article className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-7">
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-24 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : error || !policy ? (
            <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error || 'Policy document could not be loaded.'}
            </div>
          ) : (
            policy.sections.map((section, idx) => (
              <section key={`${section.heading}-${idx}`} className="space-y-2.5 border-b border-slate-100 last:border-b-0 pb-6 last:pb-0">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#0B1F3A]">
                  {section.heading}
                </h2>
                {section.paragraphs.map((p, pIdx) => (
                  <p key={pIdx} className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {p}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {section.bullets.map((b, bIdx) => (
                      <li key={bIdx}>{b}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))
          )}
        </article>
      </div>
    </div>
  );
}
