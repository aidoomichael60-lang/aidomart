import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  MessageSquareText,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PublicFeedbackReview } from '../types/marketplace';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { SafeAssetImage } from '../components/SafeAssetImage';
import { ReportReviewButton } from '../components/ReportReviewButton';

interface CustomerFeedbackPageProps {
  onNavigate: (path: string) => void;
}

export function CustomerFeedbackPage({ onNavigate }: CustomerFeedbackPageProps) {
  const [reviews, setReviews] = useState<PublicFeedbackReview[]>([]);
  const [totalReviews, setTotalReviews] = useState(0);
  const [averageRating, setAverageRating] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiRequest<{
      totalReviews: number;
      averageRating: number | null;
      reviews: PublicFeedbackReview[];
    }>('/api/marketplace/feedback')
      .then((res) => {
        setReviews(res.reviews || []);
        setTotalReviews(Number(res.totalReviews || 0));
        setAverageRating(res.averageRating ?? null);
      })
      .catch((err: any) => {
        setError(err?.message || 'Unable to load verified customer reviews right now.');
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="w-full max-w-full overflow-x-clip">
      <section className="bg-[#0B1F3A] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-4">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-[#F97316]">
            Verified Purchase Reviews
          </span>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold">
            Customer Feedback &amp; Ratings
          </h1>
          <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
            Every review displayed on AIDOOMART is submitted directly by buyers who completed a verified order on the marketplace—never fabricated or anonymous filler testimonials.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/shop')}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Browse Products &amp; Reviews</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/buyer-dashboard?tab=orders')}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
            >
              <span>Leave a Review on Completed Orders</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* How Review Integrity Works */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-semibold text-slate-500">Published Verified Reviews</p>
            <p className="font-display text-2xl font-mono font-bold text-[#0B1F3A] mt-1 tabular-nums">
              {loading ? '...' : totalReviews}
            </p>
            <p className="text-xs text-slate-600 mt-1">
              Submitted exclusively from completed buyer orders
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-semibold text-slate-500">Average Marketplace Rating</p>
            <p className="font-display text-2xl font-mono font-bold text-[#F97316] mt-1 tabular-nums flex items-center gap-1.5">
              <Star className="w-5 h-5 fill-[#F97316] text-[#F97316]" />
              <span>{loading ? '...' : averageRating !== null ? `${averageRating} / 5.0` : 'No ratings yet'}</span>
            </p>
            <p className="text-xs text-slate-600 mt-1">
              Calculated automatically from genuine database ratings
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="w-4 h-4" />
              <span>Privacy &amp; Authenticity Protected</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Only buyers with Completed orders can rate a purchased item. Private customer emails and phone numbers are never exposed publicly.
            </p>
          </div>
        </section>

        {/* Reviews Feed */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-44 rounded-xl bg-slate-200 animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-5 text-sm">
            {error}
          </div>
        ) : reviews.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 text-center space-y-3 max-w-2xl mx-auto">
            <MessageSquareText className="w-10 h-10 text-slate-300 mx-auto" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A]">
              Customer Reviews Are Collected Through Completed Purchases
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              AIDOOMART never displays fabricated testimonials or invented buyer names. Verified customer feedback appears here automatically as shoppers complete their orders and submit product reviews on the product review system.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('/shop')}
                className="px-4 py-2.5 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold hover:bg-[#122E53]"
              >
                Explore Products
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/sellers')}
                className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-[#0B1F3A] text-xs font-semibold hover:bg-slate-50"
              >
                View Approved Sellers
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A]">
              Recent Verified Buyer Feedback
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {reviews.map((rev) => (
                <article
                  key={rev.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-display text-sm font-bold text-[#0B1F3A]">
                          {rev.buyerDisplayName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Verified Purchase · {new Date(rev.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        aria-label={`${rev.rating} out of 5 stars`}
                      >
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`w-4 h-4 ${
                              star <= rev.rating
                                ? 'fill-[#F97316] text-[#F97316]'
                                : 'text-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <p className="text-sm text-slate-700 leading-relaxed break-words">
                      &ldquo;{rev.comment}&rdquo;
                    </p>

                    {rev.sellerResponse && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                        <span className="font-semibold text-[#0B1F3A]">Seller Response: </span>
                        <span>{rev.sellerResponse}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/product/${rev.productId}`)}
                      className="flex items-center gap-2.5 min-w-0 text-left group"
                    >
                      {rev.productImage ? (
                        <SafeAssetImage
                          src={rev.productImage}
                          alt={rev.productTitle}
                          compact
                          className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                          <ShoppingBag className="w-4 h-4 text-slate-400" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0B1F3A] group-hover:text-[#F97316] truncate">
                          {rev.productTitle}
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] text-slate-500 inline-flex items-center gap-1 truncate">
                            <Store className="w-3 h-3 shrink-0" />
                            <span>{rev.sellerBusinessName}</span>
                          </span>
                          {rev.sellerVerified && <VerifiedBadge />}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-3 shrink-0">
                      <ReportReviewButton reviewId={rev.id} />
                      <button
                        type="button"
                        onClick={() => onNavigate(`/product/${rev.productId}`)}
                        className="text-xs font-semibold text-[#F97316] hover:underline shrink-0"
                      >
                        View Item
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
