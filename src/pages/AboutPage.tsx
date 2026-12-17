import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Layers,
  ShieldCheck,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PublicSiteInfo } from '../types/marketplace';

interface AboutPageProps {
  onNavigate: (path: string) => void;
}

export function AboutPage({ onNavigate }: AboutPageProps) {
  const [siteInfo, setSiteInfo] = useState<PublicSiteInfo | null>(null);

  useEffect(() => {
    apiRequest<PublicSiteInfo>('/api/marketplace/site-info')
      .then(setSiteInfo)
      .catch(() => {});
  }, []);

  return (
    <div className="w-full max-w-full overflow-x-clip">
      {/* Hero Banner */}
      <section className="bg-[#0B1F3A] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-16 space-y-5">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-[#F97316]">
            About AIDOOMART
          </span>
          <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold leading-tight max-w-3xl [text-wrap:balance]">
            A transparent multi-vendor marketplace built for independent sellers and confident shoppers
          </h1>
          <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
            AIDOOMART connects buyers directly with approved independent businesses and individual sellers through structured storefronts, clear order tracking, and accountable platform governance.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/shop')}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold transition-colors"
            >
              <span>Start Shopping</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/register?role=seller')}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-white text-[#0B1F3A] hover:bg-slate-100 text-sm font-semibold transition-colors"
            >
              <Store className="w-4 h-4 text-[#F97316]" />
              <span>Become a Seller</span>
            </button>
          </div>
        </div>
      </section>

      {/* Live Marketplace Transparency Metrics (Real DB numbers only) */}
      {siteInfo && (
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs font-semibold text-slate-500">Marketplace Model</p>
              <p className="font-display text-lg font-bold text-[#0B1F3A] mt-1">
                Multi-Vendor Platform
              </p>
              <p className="text-xs text-slate-600 mt-1">
                Independent merchants &amp; buyer storefronts under one platform
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs font-semibold text-slate-500">Approved Seller Storefronts</p>
              <p className="font-display text-lg font-mono font-bold text-[#0B1F3A] mt-1 tabular-nums">
                {siteInfo.stats.approvedSellers} Active Storefront
                {siteInfo.stats.approvedSellers === 1 ? '' : 's'}
              </p>
              <p className="text-xs text-slate-600 mt-1">
                {siteInfo.stats.publishedProducts} published product listing
                {siteInfo.stats.publishedProducts === 1 ? '' : 's'} live
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs font-semibold text-slate-500">Seller Commission Rate</p>
              <p className="font-display text-lg font-mono font-bold text-[#F97316] mt-1 tabular-nums">
                {siteInfo.commissionPercent}% Platform Fee / {100 - siteInfo.commissionPercent}% Seller Share
              </p>
              <p className="text-xs text-slate-600 mt-1">
                On a GHS 100 order: GHS 10 commission, GHS 90 seller share
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Main Content */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-10">
        {/* 1 & 2. What AIDOOMART Is & Why It Was Established */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2.5">
              <Layers className="w-5 h-5 text-[#F97316] shrink-0" />
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A]">
                What AIDOOMART Is
              </h2>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              AIDOOMART is a multi-vendor online e-commerce marketplace serving buyers and independent businesses across Ghana. Unlike a conventional single-store online shop that stocks and sells only its own inventory, AIDOOMART provides a shared digital marketplace where multiple approved businesses and independent sellers operate their own storefronts.
            </p>
            <p className="text-sm text-slate-700 leading-relaxed">
              Each independent seller controls their own products, Ghana Cedi (GHS) pricing, stock availability, promotional codes, and delivery or customer pickup fulfillment, while AIDOOMART maintains seller vetting, unified checkout, tracking tools, and dispute resolution.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2.5">
              <Compass className="w-5 h-5 text-[#F97316] shrink-0" />
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A]">
                Why It Was Established &amp; The Problem We Solve
              </h2>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              Independent merchants and small businesses often struggle with the high technical cost of building a reliable e-commerce website, organizing orders, and proving trustworthiness to new online shoppers. At the same time, buyers shopping through scattered social-media posts often face unverified sellers, unclear order statuses, and no formal dispute process.
            </p>
            <p className="text-sm text-slate-700 leading-relaxed">
              AIDOOMART solves both challenges by uniting buyers and admin-vetted sellers in one structured marketplace—combining storefront discovery, order tracking references, buyer-seller chat, verified post-purchase reviews, and administrator arbitration.
            </p>
          </div>
        </section>

        {/* 3. How AIDOOMART Supports Sellers & Connects Buyers */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="max-w-2xl">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
              How Our Marketplace Operating Model Works
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Clear rules govern onboarding, storefront publishing, orders, and settlements so both buyers and sellers know what to expect.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <ShieldCheck className="w-5 h-5 text-[#F97316]" />
              <h3 className="font-display text-base font-bold text-[#0B1F3A]">
                Mandatory Seller Vetting
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Every seller applies with legal and trading details, physical operating location, business photos, and verification documents. No seller can publish items until an AIDOOMART Administrator approves their application.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <Users className="w-5 h-5 text-[#F97316]" />
              <h3 className="font-display text-base font-bold text-[#0B1F3A]">
                Direct Buyer–Seller Connection
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Buyers browse verified storefronts, compare items across categories, message sellers directly on the platform, and place multi-item orders that automatically split cleanly per seller with dedicated tracking codes.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <Truck className="w-5 h-5 text-[#F97316]" />
              <h3 className="font-display text-base font-bold text-[#0B1F3A]">
                Accountable Fulfillment &amp; Refunds
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Sellers handle dispatch or storefront pickup using structured tracking milestones, optional live rider GPS sharing, a 6-digit buyer Handover PIN, and a staged refund arbitration workflow.
              </p>
            </div>
          </div>
        </section>

        {/* 4. Commission & Commitment */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-[#0B1F3A]">
              Our Commitment to Transparency &amp; Trust
            </h2>
            <ul className="space-y-3 text-sm text-slate-700">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-1" />
                <span>
                  <strong>Honest Catalogs Only:</strong> AIDOOMART displays only products listed by approved sellers, backed by automated screening against duplicate or prohibited items.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-1" />
                <span>
                  <strong>Verified Purchase Reviews:</strong> Public ratings and reviews come exclusively from completed buyer orders—never fabricated testimonials.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-1" />
                <span>
                  <strong>Transparent 10% Commission:</strong> Sellers retain 90% of product order value before applicable payment provider charges (for example, GHS 90.00 out of a GHS 100.00 sale, with GHS 10.00 platform fee).
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-1" />
                <span>
                  <strong>Clear Legal &amp; Support Channels:</strong> All policies, FAQs, and administrator contact details are publicly accessible without requiring an account.
                </span>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-5 bg-[#0B1F3A] text-white rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#F97316]">
                Future Vision
              </span>
              <h2 className="font-display text-xl font-bold">
                Growing Reliable Online Commerce
              </h2>
              <p className="text-sm text-slate-200 leading-relaxed">
                Our vision is to equip legitimate businesses and independent sellers across Ghana with reliable online storefront, payment, and tracking tools while giving shoppers a transparent, accountable marketplace for everyday goods.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 pt-2 border-t border-white/15">
              <button
                type="button"
                onClick={() => onNavigate('/how-it-works')}
                className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold transition-colors"
              >
                See How It Works
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/faq')}
                className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
              >
                Read FAQ
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/contact')}
                className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
              >
                Contact Support
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
