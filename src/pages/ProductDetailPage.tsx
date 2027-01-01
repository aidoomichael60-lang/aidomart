import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Gift, Heart, Layers, MapPin, MessageSquare, MoonStar, PartyPopper, Pencil, Send, ShoppingCart, Snowflake, Sparkles, Star, Store, X, Zap, ZoomIn } from 'lucide-react';
import { apiRequest, subscribeDataChanged } from '../lib/api';
import { trackViewItem } from '../lib/analytics';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import type { Product, ProductReview } from '../types/marketplace';
import { SafeAssetImage } from '../components/SafeAssetImage';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { PromoTagGraphic } from '../components/PromoTagGraphic';
import { getCampaignTheme } from '../utils/campaignTheme';
import { WhatsAppIcon, buildWhatsAppShareMessageUrl, buildWhatsAppUrl } from '../components/WhatsAppIcon';
import { ReportReviewButton } from '../components/ReportReviewButton';

interface ProductDetailPageProps {
  productId: number;
  onNavigate: (path: string) => void;
}

export function ProductDetailPage({ productId, onNavigate }: ProductDetailPageProps) {
  const { user } = useAuth();
  const { addToCart } = useCart();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const [wishlistBusy, setWishlistBusy] = useState(false);

  const [product, setProduct] = useState<Product | null>(null);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [eligibleOrderId, setEligibleOrderId] = useState<number | null>(null);
  const [selectedImage, setSelectedImage] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [selectedSize, setSelectedSize] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [selectedVariation, setSelectedVariation] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const lastViewedProductId = useRef<number | null>(null);

  const colorSwatchClass = (colorName: string) => {
    const c = colorName.trim().toLowerCase();
    if (c.includes('black')) return 'bg-slate-900 border-slate-900';
    if (c.includes('white') || c.includes('ivory')) return 'bg-white border-slate-300';
    if (c.includes('navy')) return 'bg-blue-950 border-blue-950';
    if (c.includes('blue')) return 'bg-blue-600 border-blue-600';
    if (c.includes('red')) return 'bg-red-600 border-red-600';
    if (c.includes('maroon') || c.includes('burgundy') || c.includes('wine')) return 'bg-rose-900 border-rose-900';
    if (c.includes('green') || c.includes('olive')) return 'bg-emerald-600 border-emerald-600';
    if (c.includes('yellow')) return 'bg-amber-400 border-amber-500';
    if (c.includes('gold')) return 'bg-yellow-500 border-yellow-600';
    if (c.includes('orange')) return 'bg-orange-500 border-orange-500';
    if (c.includes('pink') || c.includes('rose')) return 'bg-pink-500 border-pink-500';
    if (c.includes('purple') || c.includes('violet')) return 'bg-purple-600 border-purple-600';
    if (c.includes('brown') || c.includes('tan') || c.includes('coffee')) return 'bg-amber-800 border-amber-800';
    if (c.includes('beige') || c.includes('cream') || c.includes('khaki')) return 'bg-amber-100 border-amber-300';
    if (c.includes('grey') || c.includes('gray') || c.includes('silver')) return 'bg-slate-400 border-slate-500';
    return '';
  };

  // Review submission state (for eligible verified purchases)
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [reviewMsg, setReviewMsg] = useState('');
  const [reviewErr, setReviewErr] = useState('');

  // Quick Buyer -> Seller message state
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatFeedback, setChatFeedback] = useState('');
  const [chatErr, setChatErr] = useState('');

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  const loadProduct = useCallback(async () => {
    setLoading((prev) => (product ? prev : true));
    setError('');
    try {
      const data = await apiRequest<{
        product: Product;
        reviews: ProductReview[];
        eligibleOrderId: number | null;
      }>(`/api/marketplace/products/${productId}`);
      setProduct(data.product);
      if (data.product && lastViewedProductId.current !== data.product.id) {
        lastViewedProductId.current = data.product.id;
        trackViewItem(data.product);
      }
      setReviews(data.reviews || []);
      setEligibleOrderId(data.eligibleOrderId);
      const sizes = data.product.sizes || [];
      const colors = data.product.colors || [];
      setSelectedSize((curr) => (curr && sizes.includes(curr) ? curr : sizes[0] || ''));
      setSelectedColor((curr) => (curr && colors.includes(curr) ? curr : colors[0] || ''));
      setSelectedVariation((curr) =>
        curr && data.product.variations.includes(curr)
          ? curr
          : data.product.variations[0] || ''
      );
    } catch (err: any) {
      setError(err.message || 'Product not found.');
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    setSelectedImage(0);
    setLoading(true);
    loadProduct();
  }, [loadProduct, productId, user?.id]);

  useEffect(() => {
    return subscribeDataChanged(() => {
      loadProduct();
    });
  }, [loadProduct]);

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eligibleOrderId || !product) return;
    setReviewMsg('');
    setReviewErr('');
    try {
      const res = await apiRequest<{ message: string }>('/api/buyer/reviews', {
        method: 'POST',
        body: { orderId: eligibleOrderId, productId: product.id, rating, comment },
      });
      setReviewMsg(res.message);
      setComment('');
      await loadProduct();
    } catch (err: any) {
      setReviewErr(err.message || 'Could not submit review.');
    }
  };

  const handleSendQuickMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product?.seller || !chatText.trim()) return;
    setChatSending(true);
    setChatErr('');
    setChatFeedback('');
    try {
      await apiRequest('/api/buyer/messages', {
        method: 'POST',
        body: {
          sellerId: product.seller.userId,
          productId: product.id,
          message: chatText.trim(),
        },
      });
      setChatText('');
      setChatFeedback('Message sent to seller! You can continue chatting in Buyer Dashboard → Messages.');
    } catch (err: any) {
      setChatErr(err.message || 'Could not send message.');
    } finally {
      setChatSending(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="h-96 bg-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#0B1F3A]">Product Unavailable</h1>
        <p className="text-sm text-slate-600">{error}</p>
        <button
          type="button"
          onClick={() => onNavigate('/shop')}
          className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-sm font-semibold"
        >
          Return to Shop
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-10 space-y-8 sm:space-y-12">
      <button
        type="button"
        onClick={() => onNavigate('/shop')}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#0B1F3A]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Shop</span>
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
        {/* Product Gallery */}
        <div className="lg:col-span-7 min-w-0 space-y-2.5 sm:space-y-3">
          <div className="relative h-56 sm:h-80 lg:h-[420px] w-full bg-white border border-slate-200 rounded-xl overflow-hidden group">
            <SafeAssetImage
              src={product.images[selectedImage] || ''}
              alt={product.title}
              fallbackTitle={product.title}
              fallbackSubtitle={product.categoryName}
              className="w-full h-full object-cover"
            />
            {product.activePromo && (
              <PromoTagGraphic
                discountPercent={product.activePromo.discountPercent}
                campaignType={product.activePromo.campaignType}
                title={product.activePromo.title}
                size="lg"
                className="absolute top-3 left-3 z-10"
              />
            )}
            {product.images.length > 0 && (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label="View product photo full size"
                className="absolute inset-0 flex items-end justify-end p-3 bg-black/0 hover:bg-black/15 transition-colors"
              >
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/75 text-white text-xs font-semibold shadow-sm">
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>View full size{product.images.length > 1 ? ` (${selectedImage + 1}/${product.images.length})` : ''}</span>
                </span>
              </button>
            )}
          </div>
          {product.images.length > 1 && (
            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {product.images.map((img, i) => (
                <button
                  key={`${img}-${i}`}
                  type="button"
                  onClick={() => setSelectedImage(i)}
                  className={`h-14 sm:h-16 rounded-lg overflow-hidden border-2 ${
                    i === selectedImage ? 'border-[#F97316]' : 'border-slate-200'
                  }`}
                >
                  <SafeAssetImage src={img} alt={`${product.title} ${i + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Purchase & Seller Module */}
        <div className="lg:col-span-5 min-w-0 space-y-5 sm:space-y-6 bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{product.categoryName}</span>
              <span aria-hidden="true">·</span>
              <span>{product.stock > 0 ? `${product.stock} available` : 'Out of stock'}</span>
              {product.reviewCount ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {product.ratingAvg} / 5 ({product.reviewCount} reviews)
                  </span>
                </>
              ) : null}
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A] mt-2 break-words">
              {product.title}
            </h1>
            {product.activePromo ? (() => {
              const promoTheme = getCampaignTheme(product.activePromo.campaignType, product.activePromo.title);
              const isDarkBanner = promoTheme.id === 'newyear' || promoTheme.id === 'blackfriday';
              const BannerIcon =
                promoTheme.id === 'christmas'
                  ? Snowflake
                  : promoTheme.id === 'valentine'
                    ? Heart
                    : promoTheme.id === 'eid'
                      ? MoonStar
                      : promoTheme.id === 'flash' || promoTheme.id === 'blackfriday'
                        ? Zap
                        : promoTheme.id === 'welcome' || promoTheme.id === 'special'
                          ? Gift
                          : promoTheme.id === 'ghana'
                            ? Star
                            : PartyPopper;
              const ruleNotes = [
                product.activePromo.minOrderAmount && product.activePromo.minOrderAmount > 0
                  ? `Min order GHS ${product.activePromo.minOrderAmount.toFixed(2)}`
                  : null,
                product.activePromo.maxDiscountAmount && product.activePromo.maxDiscountAmount > 0
                  ? `Up to GHS ${product.activePromo.maxDiscountAmount.toFixed(2)} off`
                  : null,
              ].filter(Boolean);

              return (
                <div className="mt-2.5 sm:mt-3 space-y-2.5">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="text-xl sm:text-2xl font-mono font-bold text-[#EA580C] tabular-nums">
                      GHS {product.activePromo.discountedPrice.toFixed(2)}
                    </span>
                    <span className="text-sm sm:text-base font-mono text-slate-400 line-through tabular-nums">
                      GHS {product.price.toFixed(2)}
                    </span>
                  </div>

                  <div className={`relative overflow-hidden rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${promoTheme.bannerClass}`}>
                    {/* Occasion-colored celebratory dots */}
                    <span aria-hidden="true" className="w-2 h-2 rounded-full absolute top-2 right-16 pointer-events-none opacity-80" style={{ backgroundColor: promoTheme.confettiColors[0] }} />
                    <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full absolute bottom-2 right-28 pointer-events-none opacity-80" style={{ backgroundColor: promoTheme.confettiColors[1] }} />
                    <span aria-hidden="true" className="w-2 h-2 rounded-sm rotate-45 absolute top-2.5 left-[55%] pointer-events-none opacity-70" style={{ backgroundColor: promoTheme.confettiColors[2] }} />

                    <div className="flex items-start gap-2.5 min-w-0 relative z-10">
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 shadow-sm ${promoTheme.iconBoxClass}`}>
                        <BannerIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className={`inline-flex flex-wrap items-center gap-1.5 text-xs sm:text-sm font-extrabold ${promoTheme.titleTextClass}`}>
                          <Sparkles className="w-3.5 h-3.5 shrink-0 opacity-90" />
                          <span>
                            {product.activePromo.discountPercent}% OFF · {product.activePromo.title}
                          </span>
                        </p>
                        <p className={`text-[11px] sm:text-xs mt-0.5 ${isDarkBanner ? 'text-slate-200' : 'text-slate-700'}`}>
                          {promoTheme.tagline}
                        </p>
                        {ruleNotes.length > 0 && (
                          <p className={`text-[11px] mt-1 font-medium ${isDarkBanner ? 'text-amber-200/90' : 'text-slate-600'}`}>
                            {ruleNotes.join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>
                    <span className={`relative z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-mono font-extrabold shrink-0 shadow-sm ${promoTheme.chipClass}`}>
                      <span>{promoTheme.badgeTag}</span>
                      <span>-{product.activePromo.discountPercent}%</span>
                    </span>
                  </div>
                </div>
              );
            })() : (
              <p className="text-xl sm:text-2xl font-mono font-bold text-[#0B1F3A] tabular-nums mt-2.5 sm:mt-3">
                GHS {product.price.toFixed(2)}
              </p>
            )}
          </div>

          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
            {product.description}
          </p>

          {product.sizes && product.sizes.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Select Size{selectedSize ? `: ${selectedSize}` : ''}
              </label>
              <div className="flex flex-wrap gap-2">
                {product.sizes.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setSelectedSize(sz)}
                    className={`min-w-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      selectedSize === sz
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-slate-700 border-slate-300 hover:border-slate-400'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
          )}

          {product.colors && product.colors.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Select Color{selectedColor ? `: ${selectedColor}` : ''}
              </label>
              <div className="flex flex-wrap gap-2">
                {product.colors.map((clr) => {
                  const swatch = colorSwatchClass(clr);
                  return (
                    <button
                      key={clr}
                      type="button"
                      onClick={() => setSelectedColor(clr)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        selectedColor === clr
                          ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-slate-400'
                      }`}
                    >
                      {swatch && <span className={`w-3 h-3 rounded-full border shrink-0 ${swatch}`} />}
                      <span>{clr}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {product.variations.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Select Option / Edition{selectedVariation ? `: ${selectedVariation}` : ''}
              </label>
              <div className="flex flex-wrap gap-2">
                {product.variations.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setSelectedVariation(v)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      selectedVariation === v
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-slate-700 border-slate-300 hover:border-slate-400'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Bulk / Wholesale Quantity Tier Discounts */}
          {product.quantityTiers && product.quantityTiers.length > 0 && (() => {
            const sortedTiers = [...product.quantityTiers].sort((a, b) => a.minQty - b.minQty);
            const activeTier = [...sortedTiers]
              .reverse()
              .find((t) => quantity >= t.minQty) || null;
            const promoPct = product.activePromo?.discountPercent || 0;
            const tierPct = activeTier?.discountPercent || 0;
            const bestPct = Math.max(promoPct, tierPct);
            const effectiveUnitPrice =
              bestPct > 0
                ? Number((product.price * (1 - bestPct / 100)).toFixed(2))
                : product.price;

            return (
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B1F3A]">
                    <Layers className="w-3.5 h-3.5 text-[#F97316]" />
                    <span>Bulk Quantity Discounts</span>
                  </p>
                  <span className="text-[11px] font-mono font-semibold text-emerald-700 tabular-nums">
                    {activeTier
                      ? `${activeTier.discountPercent}% bulk rate active`
                      : 'Tap a tier to apply'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {sortedTiers.map((tier) => {
                    const tierUnitPrice = Number(
                      (product.price * (1 - tier.discountPercent / 100)).toFixed(2)
                    );
                    const isSelected = activeTier?.minQty === tier.minQty;
                    const disabled = product.stock > 0 && tier.minQty > product.stock;
                    return (
                      <button
                        key={tier.minQty}
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          setQuantity(Math.max(1, Math.min(product.stock || tier.minQty, tier.minQty)))
                        }
                        className={`text-left px-3 py-2 rounded-lg border transition-colors disabled:opacity-50 ${
                          isSelected
                            ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                            : 'bg-white text-slate-800 border-slate-200 hover:border-[#F97316]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-xs font-bold">
                          <span>{tier.minQty}+ units</span>
                          <span className={isSelected ? 'text-orange-300' : 'text-[#EA580C]'}>
                            -{tier.discountPercent}%
                          </span>
                        </div>
                        <p
                          className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                            isSelected ? 'text-slate-200' : 'text-slate-500'
                          }`}
                        >
                          GHS {tierUnitPrice.toFixed(2)} / unit
                        </p>
                      </button>
                    );
                  })}
                </div>
                {quantity > 1 && bestPct > 0 && (
                  <p className="text-[11px] text-slate-600 tabular-nums">
                    Estimated total for {quantity} units:{' '}
                    <strong className="font-mono text-[#0B1F3A]">
                      GHS {(effectiveUnitPrice * quantity).toFixed(2)}
                    </strong>{' '}
                    ({tierPct > promoPct ? `${tierPct}% bulk tier applied` : `${promoPct}% promo applied — highest single discount applies`})
                  </p>
                )}
              </div>
            );
          })()}

          <div className="space-y-2.5">
            <div className="flex items-end gap-3 min-w-0">
              <div className="shrink-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity</label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, product.stock)}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Math.min(product.stock || 1, Number(e.target.value) || 1)))}
                  className="w-20 min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums"
                />
              </div>

              <button
                type="button"
                disabled={product.stock <= 0}
                onClick={() => {
                  const combinedSelection = [
                    selectedSize ? `Size: ${selectedSize}` : '',
                    selectedColor ? `Color: ${selectedColor}` : '',
                    selectedVariation || '',
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  addToCart(product, quantity, combinedSelection);
                }}
                className="flex-1 min-w-0 min-h-[44px] py-3 px-4 sm:px-5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ShoppingCart className="w-4 h-4 shrink-0" />
                <span>{product.stock > 0 ? 'Add to Cart' : 'Out of Stock'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(!user || user.role === 'buyer') && (
                <button
                  type="button"
                  disabled={wishlistBusy}
                  onClick={async () => {
                    if (!user) {
                      onNavigate('/login');
                      return;
                    }
                    setWishlistBusy(true);
                    try {
                      await toggleWishlist(product.id);
                    } finally {
                      setWishlistBusy(false);
                    }
                  }}
                  className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    isWishlisted(product.id)
                      ? 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${isWishlisted(product.id) ? 'fill-current text-rose-600' : ''}`} />
                  <span>{isWishlisted(product.id) ? 'Saved in Wishlist' : 'Save for Price Drops'}</span>
                </button>
              )}

              <a
                href={buildWhatsAppShareMessageUrl(
                  product.activePromo
                    ? `SALE! Check out "${product.title}" on AIDOOMART for GHS ${product.activePromo.discountedPrice.toFixed(2)} (${product.activePromo.discountPercent}% OFF — applied automatically, no code needed!): ${window.location.origin}/product/${product.id}`
                    : `Check out "${product.title}" on AIDOOMART for GHS ${product.price.toFixed(2)}: ${window.location.origin}/product/${product.id}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>Share Product on WhatsApp</span>
              </a>
            </div>
          </div>

          {user?.role === 'seller' && user.id === product.sellerId && (
            <div className="p-3 rounded-lg bg-orange-50 border border-orange-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-800">
                You own this published product.
              </span>
              <button
                type="button"
                onClick={() => onNavigate(`/seller-dashboard?tab=products&editProduct=${product.id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-xs font-semibold transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit in Dashboard</span>
              </button>
            </div>
          )}

          {/* Seller Profile Box */}
          {product.seller && (
            <div className="pt-5 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">Sold By</span>
                {product.seller.verifiedBadge && <VerifiedBadge />}
              </div>
              <button
                type="button"
                onClick={() => onNavigate(`/seller/${product.seller!.userId}`)}
                className="flex items-center gap-2.5 text-left group w-full"
              >
                {product.seller.storefrontImage ? (
                  <SafeAssetImage
                    src={product.seller.storefrontImage}
                    alt={product.seller.businessName}
                    compact
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#0B1F3A] text-white flex items-center justify-center shrink-0">
                    <Store className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-sm font-bold text-[#0B1F3A] group-hover:text-[#F97316] transition-colors truncate">
                    {product.seller.businessName}
                  </h2>
                  {product.seller.locationCity && (
                    <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{product.seller.locationCity}</span>
                    </p>
                  )}
                </div>
              </button>
              {product.seller.description && (
                <p className="text-xs text-slate-600 line-clamp-2">{product.seller.description}</p>
              )}
              {product.seller.deliveryPickupNotes && (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                  <strong className="text-slate-800">Delivery & Pickup:</strong>{' '}
                  {product.seller.deliveryPickupNotes}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      onNavigate('/login');
                      return;
                    }
                    if (user.role === 'buyer') {
                      setChatOpen((o) => !o);
                    } else {
                      onNavigate(`/seller/${product.seller!.userId}`);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[42px] py-2 px-3 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-xs font-semibold transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{user?.role === 'buyer' ? 'Message Seller' : 'Sign In to Chat Seller'}</span>
                </button>

                {buildWhatsAppUrl(
                  product.seller.phone,
                  `Hello ${product.seller.businessName}, I am interested in "${product.title}" on AIDOOMART.`
                ) && (
                  <a
                    href={
                      buildWhatsAppUrl(
                        product.seller.phone,
                        `Hello ${product.seller.businessName}, I am interested in "${product.title}" on AIDOOMART.`
                      )!
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] py-2 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors"
                  >
                    <WhatsAppIcon className="w-4 h-4 shrink-0" />
                    <span>WhatsApp Seller</span>
                  </a>
                )}
              </div>

              {chatOpen && user?.role === 'buyer' && (
                <form
                  onSubmit={handleSendQuickMessage}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5"
                >
                  <label className="block text-[11px] font-semibold text-[#0B1F3A]">
                    Ask {product.seller.businessName} about {product.title}
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Ask about size, stock, delivery, or pickup..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                  />
                  {chatErr && <p className="text-[11px] text-red-600">{chatErr}</p>}
                  {chatFeedback && (
                    <div className="text-[11px] text-emerald-700 space-y-1">
                      <p>{chatFeedback}</p>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/buyer-dashboard?tab=messages&sellerId=${product.seller!.userId}`)
                        }
                        className="font-semibold underline text-[#0B1F3A]"
                      >
                        Open Full Chat Thread
                      </button>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(`/buyer-dashboard?tab=messages&sellerId=${product.seller!.userId}`)
                      }
                      className="text-[11px] font-semibold text-[#0B1F3A] hover:text-[#F97316]"
                    >
                      View all messages
                    </button>
                    <button
                      type="submit"
                      disabled={chatSending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold disabled:opacity-60"
                    >
                      <Send className="w-3 h-3" />
                      <span>{chatSending ? 'Sending...' : 'Send'}</span>
                    </button>
                  </div>
                </form>
              )}

              <button
                type="button"
                onClick={() => onNavigate(`/seller/${product.seller!.userId}`)}
                className="w-full min-h-[40px] py-2 px-4 rounded-lg border border-[#0B1F3A] text-[#0B1F3A] hover:bg-[#0B1F3A] hover:text-white text-xs font-semibold transition-colors"
              >
                Visit Seller Storefront & View All Products
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Verified-Purchase Customer Reviews */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5 sm:space-y-6">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A]">
            Verified Customer Reviews
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Only buyers with a completed order for this item can submit a review.
          </p>
        </div>

        {eligibleOrderId && (
          <form onSubmit={submitReview} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">
              Leave a Verified Purchase Review
            </h3>
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-700">Rating:</label>
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} Star{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              required
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share your genuine experience with this product..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            />
            {reviewErr && <p className="text-xs text-red-600">{reviewErr}</p>}
            {reviewMsg && <p className="text-xs text-emerald-700">{reviewMsg}</p>}
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold hover:bg-[#122E53]"
            >
              Submit Verified Review
            </button>
          </form>
        )}

        {reviews.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">
            No verified customer reviews have been submitted for this product yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {reviews.map((rev) => (
              <div key={rev.id} className="py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-slate-900">{rev.buyerName}</span>
                    <span className="text-xs text-slate-500">· Verified Purchase</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1 text-[#F97316]">
                      {Array.from({ length: rev.rating }).map((_, idx) => (
                        <Star key={idx} className="w-3.5 h-3.5 fill-current" />
                      ))}
                    </div>
                    <ReportReviewButton reviewId={rev.id} />
                  </div>
                </div>
                <p className="text-sm text-slate-700">{rev.comment}</p>
                {rev.sellerResponse && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700">
                    <strong className="text-[#0B1F3A]">Seller Reply:</strong> {rev.sellerResponse}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Full-Size Image Lightbox */}
      {lightboxOpen && product.images.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-w-4xl w-full bg-slate-900 rounded-2xl overflow-hidden border border-slate-700 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 text-white">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{product.title}</p>
                <p className="text-[11px] text-slate-400">
                  Image {selectedImage + 1} of {product.images.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800"
                aria-label="Close image preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="relative bg-black flex items-center justify-center max-h-[75vh] min-h-[280px]">
              <SafeAssetImage
                src={product.images[selectedImage] || ''}
                alt={`${product.title} full view`}
                className="max-h-[75vh] w-auto max-w-full object-contain"
              />
              {product.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedImage((idx) => (idx - 1 + product.images.length) % product.images.length)
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center"
                    aria-label="Previous product image"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedImage((idx) => (idx + 1) % product.images.length)
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center"
                    aria-label="Next product image"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
