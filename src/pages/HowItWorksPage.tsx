import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  MapPin,
  MessageSquare,
  PackageCheck,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  UserPlus,
} from 'lucide-react';

interface HowItWorksPageProps {
  onNavigate: (path: string) => void;
}

const BUYER_STEPS = [
  {
    step: '01',
    title: 'Visit AIDOOMART',
    description:
      'Explore product categories, featured listings, and approved seller storefronts publicly without creating an account first.',
  },
  {
    step: '02',
    title: 'Create a Buyer Account',
    description:
      'Register with your full name, email address, optional phone number, and password, then verify your email with the 6-digit code sent to you.',
  },
  {
    step: '03',
    title: 'Browse Available Products',
    description:
      'Use instant search, category filters, and price sorting to discover authentic items listed directly by independent sellers.',
  },
  {
    step: '04',
    title: 'View Product Details & Seller Profiles',
    description:
      'Inspect product photos, stock counts, available sizes or colors, seller business information, operating city, and verified seller badges.',
  },
  {
    step: '05',
    title: 'Add Products to Your Cart',
    description:
      'Select your preferred variation and quantity and add items to your cart. Cart availability checks run automatically before checkout.',
  },
  {
    step: '06',
    title: 'Proceed to Checkout',
    description:
      'Choose Delivery or Seller Pickup, enter your phone number and delivery address, and apply any valid seller promotional code. Carts spanning multiple sellers split cleanly into separate seller orders.',
  },
  {
    step: '07',
    title: 'Complete Payment',
    description:
      'Pay in GHS using the online Mobile Money (MTN MoMo, Telecel Cash, AT Money) or Card checkout methods active on the platform, backed by server-side transaction verification.',
  },
  {
    step: '08',
    title: 'Receive Order Confirmation & Updates',
    description:
      'Receive a unique order reference (e.g., AM-XXXX), email notifications, and in-app status updates as the seller confirms and prepares your items.',
  },
  {
    step: '09',
    title: 'Track Your Order',
    description:
      'Follow milestone updates via the Track Order page or your Buyer Dashboard, including live 3D motorbike GPS tracking when the seller activates a rider link, plus a 6-digit Handover PIN.',
  },
  {
    step: '10',
    title: 'Communicate with the Seller',
    description:
      'Message the seller directly from product pages or Order Details—or call their published business contact—to coordinate pickup or delivery.',
  },
  {
    step: '11',
    title: 'Submit Verified Reviews & Feedback',
    description:
      'Once your order reaches Completed status, submit a 1–5 star rating and genuine written review to help future shoppers.',
  },
];

const SELLER_STEPS = [
  {
    step: '01',
    title: 'Create a Seller Account',
    description:
      'Choose "Seller Account" on the registration page and verify your email address with your 6-digit verification code.',
  },
  {
    step: '02',
    title: 'Submit Business & Personal Details',
    description:
      'Provide your legal name, trading/business name, contact phone, business description, product categories, and accept the Seller Platform Agreement.',
  },
  {
    step: '03',
    title: 'Upload Verification Information & Documents',
    description:
      'Inside your Seller Dashboard, upload supporting identification or business verification documents and business/storefront photos.',
  },
  {
    step: '04',
    title: 'Provide Accurate Operating Location',
    description:
      'Enter your city/region, physical business or dispatch address, and clear delivery or pickup notes for customers.',
  },
  {
    step: '05',
    title: 'Submit Application for Admin Review',
    description:
      'Submit your completed onboarding profile so the AIDOOMART Administrator can audit your information and documents.',
  },
  {
    step: '06',
    title: 'Wait for Mandatory Admin Approval',
    description:
      'Your storefront remains private until approved. You cannot list products publicly until an Administrator reviews and approves your account.',
  },
  {
    step: '07',
    title: 'Activate Your Seller Storefront Profile',
    description:
      'Once approved, your storefront becomes visible in the Approved Sellers directory and you can link your settlement Mobile Money or bank payout details.',
  },
  {
    step: '08',
    title: 'Upload & Manage Products',
    description:
      'Publish authentic products with clear titles, GHS prices, stock levels, sizes/colors, and real product photos, and optionally create seller promo codes.',
  },
  {
    step: '09',
    title: 'Receive & Manage Customer Orders',
    description:
      'View incoming orders in your Seller Dashboard, confirm payment status, update fulfillment stages, and verify customer 6-digit Handover PINs.',
  },
  {
    step: '10',
    title: 'Communicate with Buyers',
    description:
      'Respond promptly to buyer messages regarding product questions, variations, pickup readiness, or delivery timing.',
  },
  {
    step: '11',
    title: 'Process Orders & Arrange Fulfillment',
    description:
      'Pack orders carefully, coordinate customer pickup or dispatch via your rider/courier, and optionally share the one-time Rider GPS trip link.',
  },
  {
    step: '12',
    title: 'Receive Settlement According to Platform Terms',
    description:
      'Earn 90% of order product revenue with a flat 10% AIDOOMART platform commission (e.g., GHS 90.00 seller share and GHS 10.00 commission on a GHS 100.00 sale before any applicable provider transfer charges).',
  },
];

export function HowItWorksPage({ onNavigate }: HowItWorksPageProps) {
  return (
    <div className="w-full max-w-full overflow-x-clip">
      {/* Header */}
      <section className="bg-[#0B1F3A] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-4">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-[#F97316]">
            Marketplace Guide
          </span>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold max-w-3xl [text-wrap:balance]">
            How AIDOOMART Works for Buyers &amp; Sellers
          </h1>
          <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
            From discovering approved storefronts to mandatory seller onboarding, online payment verification, live delivery tracking, and 10% commission settlement—every step is built for clarity.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/shop')}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-semibold transition-colors"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Start Shopping</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/register?role=seller')}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2.5 rounded-lg bg-white text-[#0B1F3A] hover:bg-slate-100 text-xs sm:text-sm font-semibold transition-colors"
            >
              <Store className="w-4 h-4 text-[#F97316]" />
              <span>Become a Seller</span>
            </button>
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-12">
        {/* Buyer Journey */}
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#F97316]">
                For Shoppers
              </span>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A] mt-0.5">
                Buyer Process (11 Steps)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/register?role=buyer')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B1F3A] hover:text-[#F97316] self-start sm:self-auto"
            >
              <UserPlus className="w-4 h-4 text-[#F97316]" />
              <span>Create Buyer Account</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {BUYER_STEPS.map((item) => (
              <div
                key={item.step}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 hover:border-slate-300 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold px-2.5 py-1 rounded bg-orange-50 text-[#F97316] border border-orange-200">
                    Step {item.step}
                  </span>
                </div>
                <h3 className="font-display text-base font-bold text-[#0B1F3A] pt-1">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Mandatory Approval Highlight */}
        <section className="bg-amber-50 border border-amber-200 rounded-xl p-5 sm:p-6 flex items-start gap-3.5">
          <ShieldAlert className="w-6 h-6 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-[#0B1F3A]">
              Mandatory Seller Verification &amp; Approval Policy
            </h3>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
              Sellers cannot publish products immediately upon signup. Every seller must submit business/operating details and supporting verification documents for AIDOOMART Administrator review and approval first. This protects buyers from unvetted listings.
            </p>
          </div>
        </section>

        {/* Seller Journey */}
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#F97316]">
                For Businesses &amp; Merchants
              </span>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A] mt-0.5">
                Seller Process (12 Steps)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/register?role=seller')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B1F3A] hover:text-[#F97316] self-start sm:self-auto"
            >
              <Store className="w-4 h-4 text-[#F97316]" />
              <span>Apply as a Seller</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {SELLER_STEPS.map((item) => (
              <div
                key={item.step}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 hover:border-slate-300 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold px-2.5 py-1 rounded bg-[#0B1F3A] text-white">
                    Step {item.step}
                  </span>
                </div>
                <h3 className="font-display text-base font-bold text-[#0B1F3A] pt-1">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Commission & Transaction Breakdown */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5 text-[#F97316]" />
            <h2 className="font-display text-xl font-bold text-[#0B1F3A]">
              How Marketplace Payments &amp; 10% Commission Work
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs font-semibold text-slate-500">Example Customer Payment</p>
              <p className="font-display text-2xl font-mono font-bold text-[#0B1F3A] mt-1 tabular-nums">
                GHS 100.00
              </p>
              <p className="text-xs text-slate-600 mt-1">
                Verified order total paid by buyer in Ghana Cedis
              </p>
            </div>
            <div className="p-4 rounded-xl bg-orange-50 border border-orange-200">
              <p className="text-xs font-semibold text-orange-800">AIDOOMART Platform Commission (10%)</p>
              <p className="font-display text-2xl font-mono font-bold text-[#F97316] mt-1 tabular-nums">
                GHS 10.00
              </p>
              <p className="text-xs text-slate-700 mt-1">
                Covers marketplace operations, vetting, order tools, and support
              </p>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
              <p className="text-xs font-semibold text-emerald-800">Seller Share (90%)</p>
              <p className="font-display text-2xl font-mono font-bold text-emerald-700 mt-1 tabular-nums">
                GHS 90.00
              </p>
              <p className="text-xs text-slate-700 mt-1">
                Allocated to the seller before any applicable provider settlement charges
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs text-slate-600">
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>Supported currencies: Ghana Cedis (GHS) via Mobile Money &amp; Card</span>
            </div>
            <div className="flex items-start gap-2">
              <PackageCheck className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
              <span>6-digit Handover PIN &amp; staged refund review protect every order</span>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#0B1F3A] shrink-0 mt-0.5" />
              <span>Real-time tracking milestones + live 3D motorbike GPS when active</span>
            </div>
          </div>
        </section>

        {/* Quick Next Steps */}
        <section className="flex flex-wrap items-center justify-between gap-4 bg-slate-100 border border-slate-200 rounded-xl p-5 sm:p-6">
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-[#0B1F3A]">
              Need more details on policies, refunds, or support?
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              Browse our full FAQ, customer feedback, or reach our administrator directly.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('/faq')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-xs font-semibold"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>View FAQ</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/customer-feedback')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0B1F3A] text-xs font-semibold"
            >
              <Star className="w-3.5 h-3.5 text-[#F97316]" />
              <span>Customer Feedback</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/contact')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0B1F3A] text-xs font-semibold"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#F97316]" />
              <span>Contact Us</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
