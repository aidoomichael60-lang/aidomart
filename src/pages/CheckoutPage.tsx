import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, Lock, Tag, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { trackBeginCheckout, trackPurchase } from '../lib/analytics';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

interface CheckoutPageProps {
  onNavigate: (path: string) => void;
}

interface AppliedPromoInfo {
  promoCodeId: number;
  code: string;
  title: string;
  campaignType: string;
  discountPercent: number;
  firstTimeOnly: boolean;
  isAutomatic?: boolean;
  appliesTo: 'all' | 'selected';
  sellerId: number;
  sellerBusinessName: string;
  affectedProductIds: number[];
  totalDiscount: number;
}

interface EvaluatedLineItem {
  productId: number;
  title: string;
  quantity: number;
  unitPrice: number;
  originalLineTotal: number;
  appliedPromoCode: string | null;
  appliedPromoTitle: string | null;
  discountSource?: 'promo' | 'auto_sale' | 'platform_campaign' | 'quantity_tier' | null;
  discountPercent: number;
  discountAmount: number;
  finalLineTotal: number;
}

export function CheckoutPage({ onNavigate }: CheckoutPageProps) {
  const { user } = useAuth();
  const {
    items,
    subtotal,
    clearCart,
    unavailableCount,
    cartNotice,
    removeUnavailableItems,
    refreshAvailability,
  } = useCart();

  const beginCheckoutTrackedRef = useRef(false);
  const submittingOrderRef = useRef(false);
  const payingOrderRef = useRef<number | null>(null);
  const idempotencyKeyRef = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    refreshAvailability();
  }, [refreshAvailability]);

  // Reset stuck payment button state when returning via browser Back (bfcache)
  useEffect(() => {
    const handlePageShow = () => {
      payingOrderRef.current = null;
      setPayingOrderId(null);
      submittingOrderRef.current = false;
      setSubmitting(false);
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  useEffect(() => {
    if (!beginCheckoutTrackedRef.current && items.length > 0) {
      beginCheckoutTrackedRef.current = true;
      trackBeginCheckout(items, subtotal);
    }
  }, [items, subtotal]);

  const [fulfillmentMethod, setFulfillmentMethod] = useState<'Delivery' | 'Pickup'>('Delivery');
  const [buyerPhone, setBuyerPhone] = useState(user?.phone || '');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');

  const [promoInput, setPromoInput] = useState('');
  const [appliedCodes, setAppliedCodes] = useState<string[]>([]);
  const [appliedPromos, setAppliedPromos] = useState<AppliedPromoInfo[]>([]);
  const [evaluatedItems, setEvaluatedItems] = useState<EvaluatedLineItem[]>([]);
  const [serverTotals, setServerTotals] = useState<{
    subtotalAmount: number;
    discountAmount: number;
    finalTotalAmount: number;
  } | null>(null);
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [promoError, setPromoError] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [payingOrderId, setPayingOrderId] = useState<number | null>(null);
  const [paystackError, setPaystackError] = useState('');
  const [checkoutUrlsByOrder, setCheckoutUrlsByOrder] = useState<Record<number, string>>({});
  const [hasAvailablePromo, setHasAvailablePromo] = useState(false);
  const [createdOrders, setCreatedOrders] = useState<
    Array<{
      orderId: number;
      orderReference: string;
      sellerBusinessName: string;
      totalAmount: number;
      paystackReady?: boolean;
    }>
  >([]);

  const cartProductIdsKey = useMemo(
    () => Array.from(new Set(items.map((it) => it.product.id))).sort((a, b) => a - b).join(','),
    [items]
  );

  useEffect(() => {
    if (!cartProductIdsKey) {
      setHasAvailablePromo(false);
      return;
    }
    let active = true;
    const productIds = cartProductIdsKey.split(',').map((id) => Number(id)).filter((n) => n > 0);
    apiRequest<{ hasAvailablePromo: boolean }>('/api/marketplace/promo/availability', {
      method: 'POST',
      body: { productIds },
    })
      .then((res) => {
        if (active) {
          setHasAvailablePromo(Boolean(res.hasAvailablePromo));
        }
      })
      .catch(() => {
        if (active) setHasAvailablePromo(false);
      });
    return () => {
      active = false;
    };
  }, [cartProductIdsKey, user?.id]);

  const sellerGroups = useMemo(() => {
    const map = new Map<number, { sellerName: string; items: typeof items; total: number }>();
    for (const it of items) {
      const sid = it.product.sellerId;
      const existing = map.get(sid) || {
        sellerName: it.product.seller?.businessName || 'Independent Seller',
        items: [],
        total: 0,
      };
      existing.items.push(it);
      existing.total += it.product.price * it.quantity;
      map.set(sid, existing);
    }
    return Array.from(map.entries());
  }, [items]);

  const revalidateCodes = useCallback(
    async (codesToCheck: string[], quiet = false) => {
      if (codesToCheck.length === 0 || items.length === 0) {
        setAppliedPromos([]);
        setEvaluatedItems([]);
        setServerTotals(null);
        return true;
      }

      setValidatingPromo(true);
      try {
        const res = await apiRequest<{
          valid: boolean;
          appliedPromos: AppliedPromoInfo[];
          items: EvaluatedLineItem[];
          subtotalAmount: number;
          discountAmount: number;
          finalTotalAmount: number;
        }>('/api/marketplace/promo/validate', {
          method: 'POST',
          body: {
            codes: codesToCheck,
            items: items.map((it) => ({
              productId: it.product.id,
              quantity: it.quantity,
              selectedVariation: it.selectedVariation,
            })),
          },
        });
        setAppliedPromos(res.appliedPromos || []);
        setEvaluatedItems(res.items || []);
        setServerTotals({
          subtotalAmount: res.subtotalAmount,
          discountAmount: res.discountAmount,
          finalTotalAmount: res.finalTotalAmount,
        });
        if (!quiet) setPromoError('');
        return true;
      } catch (err: any) {
        if (!quiet) {
          setPromoError(err?.message || 'This promotional code is invalid or does not apply.');
        }
        return false;
      } finally {
        setValidatingPromo(false);
      }
    },
    [items]
  );

  const evaluatePricing = useCallback(
    async (codesToCheck: string[]) => {
      if (items.length === 0) {
        setAppliedPromos([]);
        setEvaluatedItems([]);
        setServerTotals(null);
        return;
      }
      try {
        const res = await apiRequest<{
          appliedPromos: AppliedPromoInfo[];
          items: EvaluatedLineItem[];
          subtotalAmount: number;
          discountAmount: number;
          finalTotalAmount: number;
        }>('/api/marketplace/pricing/evaluate', {
          method: 'POST',
          body: {
            codes: codesToCheck,
            items: items.map((it) => ({
              productId: it.product.id,
              quantity: it.quantity,
              selectedVariation: it.selectedVariation,
            })),
          },
        });
        setAppliedPromos(res.appliedPromos || []);
        setEvaluatedItems(res.items || []);
        setServerTotals({
          subtotalAmount: res.subtotalAmount,
          discountAmount: res.discountAmount,
          finalTotalAmount: res.finalTotalAmount,
        });
      } catch {
        // fallback gracefully if transient error
      }
    },
    [items]
  );

  // Re-evaluate automatic bulk quantity tiers and any applied promo codes whenever cart or codes change
  useEffect(() => {
    evaluatePricing(appliedCodes);
  }, [items, appliedCodes, evaluatePricing]);

  const evaluatedByProductId = useMemo(() => {
    const map = new Map<number, EvaluatedLineItem>();
    for (const ev of evaluatedItems) {
      map.set(ev.productId, ev);
    }
    return map;
  }, [evaluatedItems]);

  const bulkSavingsTotal = useMemo(() => {
    return Number(
      evaluatedItems
        .filter((ev) => ev.discountSource === 'quantity_tier' && ev.discountAmount > 0)
        .reduce((sum, ev) => sum + Number(ev.discountAmount || 0), 0)
        .toFixed(2)
    );
  }, [evaluatedItems]);

  const manualAppliedPromos = useMemo(
    () => appliedPromos.filter((ap) => !ap.isAutomatic),
    [appliedPromos]
  );

  const displaySubtotal = serverTotals ? serverTotals.subtotalAmount : subtotal;
  const discountAmount = serverTotals ? serverTotals.discountAmount : 0;
  const finalTotal = serverTotals ? serverTotals.finalTotalAmount : subtotal;

  const handleValidatePromo = async () => {
    setPromoError('');
    const candidate = promoInput.trim().toUpperCase();
    if (!candidate) {
      setPromoError('Please enter a promotional code.');
      return;
    }
    if (appliedCodes.includes(candidate)) {
      setPromoError(`Promotional code "${candidate}" has already been applied.`);
      return;
    }
    const nextCodes = [...appliedCodes, candidate];
    const ok = await revalidateCodes(nextCodes, false);
    if (ok) {
      setAppliedCodes(nextCodes);
      setPromoInput('');
    }
  };

  const handleRemovePromoCode = async (codeToRemove: string) => {
    setPromoError('');
    const nextCodes = appliedCodes.filter((c) => c !== codeToRemove);
    setAppliedCodes(nextCodes);
    await evaluatePricing(nextCodes);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingOrderRef.current) return;
    submittingOrderRef.current = true;
    setError('');
    setSubmitting(true);
    try {
      const payloadItems = items.map((it) => ({
        productId: it.product.id,
        quantity: it.quantity,
        selectedVariation: it.selectedVariation,
      }));
      const sig = JSON.stringify({
        items: payloadItems,
        fulfillmentMethod,
        buyerPhone: buyerPhone.trim(),
        deliveryAddress: deliveryAddress.trim(),
        deliveryNotes: deliveryNotes.trim(),
        promoCodes: appliedCodes,
      });
      if (!idempotencyKeyRef.current || idempotencyKeyRef.current.sig !== sig) {
        const rand =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
        idempotencyKeyRef.current = { sig, key: `chk_${rand}` };
      }

      const res = await apiRequest<{
        message: string;
        orders: Array<{
          orderId: number;
          orderReference: string;
          sellerBusinessName: string;
          totalAmount: number;
          paystackReady?: boolean;
        }>;
      }>('/api/orders/checkout', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': idempotencyKeyRef.current.key },
        body: {
          items: payloadItems,
          fulfillmentMethod,
          buyerPhone,
          deliveryAddress,
          deliveryNotes,
          promoCodes: appliedCodes,
          idempotencyKey: idempotencyKeyRef.current.key,
        },
      });
      const placed = res.orders || [];
      setCreatedOrders(placed);
      if (placed.length > 0) {
        const totalPaid = placed.reduce(
          (sum, o) => sum + Number(o.totalAmount || 0),
          0
        );
        trackPurchase({
          transactionId: placed.map((o) => o.orderReference).join(','),
          value: totalPaid,
          coupon: appliedCodes.join(', ') || undefined,
          items: items.map((it) => ({
            id: it.product.id,
            title: it.product.title,
            price: it.product.price,
            quantity: it.quantity,
          })),
        });
      }
      idempotencyKeyRef.current = null;
      clearCart();
    } catch (err: any) {
      setError(err.message || 'Unable to place order.');
    } finally {
      submittingOrderRef.current = false;
      setSubmitting(false);
    }
  };

  const handlePayWithPaystack = async (orderId: number) => {
    if (payingOrderRef.current !== null) return;
    payingOrderRef.current = orderId;
    setPaystackError('');
    setPayingOrderId(orderId);
    try {
      const res = await apiRequest<{
        authorizationUrl: string;
        reference: string;
      }>('/api/payments/paystack/initialize', {
        method: 'POST',
        body: { orderId },
      });
      setCheckoutUrlsByOrder((prev) => ({ ...prev, [orderId]: res.authorizationUrl }));
      const inIframe = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();
      if (inIframe) {
        try {
          window.top?.location.assign(res.authorizationUrl);
        } catch {
          payingOrderRef.current = null;
          setPayingOrderId(null);
        }
      } else {
        window.location.assign(res.authorizationUrl);
      }
    } catch (err: any) {
      setPaystackError(err?.message || 'Unable to start online checkout.');
      payingOrderRef.current = null;
      setPayingOrderId(null);
    }
  };

  if (createdOrders.length > 0) {
    return (
      <div className="max-w-3xl mx-auto px-3 sm:px-6 py-8 sm:py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
                Order Created — Complete Online Payment
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                Pay securely with Mobile Money or Card below. After entering your MoMo PIN, click{' '}
                <strong>I Have Made Payment — Check Status</strong> inside Order Details so your seller can confirm receipt.
              </p>
            </div>
          </div>

          {paystackError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {paystackError}
            </div>
          )}

          <div className="space-y-4">
            {createdOrders.map((ord) => {
              const directUrl = checkoutUrlsByOrder[ord.orderId];
              return (
                <div
                  key={ord.orderId}
                  className="p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-3.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-slate-600 break-words">
                        Seller: <span className="font-semibold text-[#0B1F3A]">{ord.sellerBusinessName}</span>
                      </p>
                      <p className="font-mono text-base font-bold text-[#0B1F3A] break-all">
                        Code: {ord.orderReference}
                      </p>
                    </div>
                    <p className="text-base font-mono font-bold text-[#F97316] tabular-nums sm:text-right shrink-0">
                      Total: GHS {Number(ord.totalAmount).toFixed(2)}
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 pt-2 border-t border-slate-200">
                    {ord.paystackReady ? (
                      <button
                        type="button"
                        disabled={payingOrderId === ord.orderId}
                        onClick={() => handlePayWithPaystack(ord.orderId)}
                        className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto min-h-[42px] px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>
                          {payingOrderId === ord.orderId
                            ? 'Connecting Checkout...'
                            : 'Pay Online Now (MoMo / Card)'}
                        </span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center justify-center w-full sm:w-auto min-h-[42px] px-3 py-2 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-semibold">
                        Seller Payout Linking Pending
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate(`/buyer-dashboard/orders/${ord.orderId}`)}
                      className="inline-flex items-center justify-center w-full sm:w-auto min-h-[42px] px-4 py-2.5 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-xs font-semibold whitespace-nowrap"
                    >
                      Order Details &amp; Check Status
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/track-order?code=${encodeURIComponent(ord.orderReference)}`)}
                      className="inline-flex items-center justify-center w-full sm:w-auto min-h-[42px] px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold whitespace-nowrap"
                    >
                      Track Order
                    </button>
                  </div>

                  {directUrl && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                      <span>Payment session ready. If not redirected automatically:</span>
                      <a
                        href={directUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold underline text-emerald-800 hover:text-emerald-950"
                      >
                        Open Secure Payment Page &rarr;
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <p className="text-xs text-slate-600">
            Pay securely via Mobile Money or Card. Once your payment is verified, the seller confirms receipt to release your Delivery PIN.
          </p>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-3 sm:px-6 py-12 sm:py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#0B1F3A]">Your Cart is Empty</h1>
        <p className="text-sm text-slate-600">Add published seller products to proceed to checkout.</p>
        <button
          type="button"
          onClick={() => onNavigate('/shop')}
          className="min-h-[42px] px-5 py-2.5 rounded-lg bg-[#0B1F3A] text-white text-sm font-semibold"
        >
          Browse Shop
        </button>
      </div>
    );
  }

  if (!user || user.role !== 'buyer') {
    return (
      <div className="max-w-xl mx-auto px-3 sm:px-6 py-10 sm:py-16">
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 text-center space-y-4">
          <Lock className="w-8 h-8 text-[#F97316] mx-auto" />
          <h1 className="font-display text-xl font-bold text-[#0B1F3A]">
            Buyer Account Required for Checkout
          </h1>
          <p className="text-sm text-slate-600">
            {user
              ? 'You are currently signed in as a Seller/Admin. Please sign in with a Buyer account to place marketplace orders.'
              : 'Please sign in or register a verified Buyer account to complete online checkout and track your orders.'}
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-2.5 sm:gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="min-h-[42px] px-4 py-2.5 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold"
            >
              Sign In as Buyer
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/register?role=buyer')}
              className="min-h-[42px] px-4 py-2.5 rounded-lg bg-[#F97316] text-white text-xs font-semibold"
            >
              Register Buyer Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-10">
      <h1 className="font-display text-xl sm:text-3xl font-bold text-[#0B1F3A] mb-5 sm:mb-8">
        Checkout
      </h1>

      {(unavailableCount > 0 || cartNotice) && (
        <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs sm:text-sm text-amber-950 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="font-medium">
              {cartNotice || 'One or more items in your cart are sold out or no longer available.'}
            </p>
          </div>
          {unavailableCount > 0 && (
            <button
              type="button"
              onClick={removeUnavailableItems}
              className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
            >
              Remove {unavailableCount} Unavailable {unavailableCount === 1 ? 'Item' : 'Items'}
            </button>
          )}
        </div>
      )}

      <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
        <div className="lg:col-span-7 min-w-0 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
            Delivery & Pickup Details
          </h2>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setFulfillmentMethod('Delivery')}
              className={`min-w-0 py-2.5 px-3 sm:px-4 rounded-lg border text-sm font-semibold transition-colors ${
                fulfillmentMethod === 'Delivery'
                  ? 'border-[#0B1F3A] bg-[#0B1F3A] text-white'
                  : 'border-slate-300 text-slate-700 bg-white'
              }`}
            >
              Delivery
            </button>
            <button
              type="button"
              onClick={() => setFulfillmentMethod('Pickup')}
              className={`min-w-0 py-2.5 px-3 sm:px-4 rounded-lg border text-sm font-semibold transition-colors ${
                fulfillmentMethod === 'Pickup'
                  ? 'border-[#0B1F3A] bg-[#0B1F3A] text-white'
                  : 'border-slate-300 text-slate-700 bg-white'
              }`}
            >
              Seller Pickup
            </button>
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Contact Telephone Number *
            </label>
            <input
              type="tel"
              required
              value={buyerPhone}
              onChange={(e) => setBuyerPhone(e.target.value)}
              placeholder="e.g. 0200000000"
              className="w-full min-w-0 px-3.5 py-2.5 border border-slate-300 rounded-lg text-base sm:text-sm"
            />
          </div>

          {fulfillmentMethod === 'Delivery' && (
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Delivery Address & Landmark *
              </label>
              <input
                type="text"
                required
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="House number, street, area, city"
                className="w-full min-w-0 px-3.5 py-2.5 border border-slate-300 rounded-lg text-base sm:text-sm"
              />
            </div>
          )}

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Additional Delivery or Pickup Notes
            </label>
            <textarea
              rows={2}
              value={deliveryNotes}
              onChange={(e) => setDeliveryNotes(e.target.value)}
              placeholder="Preferred time or instructions for the seller..."
              className="w-full min-w-0 px-3.5 py-2.5 border border-slate-300 rounded-lg text-base sm:text-sm"
            />
          </div>

          {sellerGroups.length > 1 && (
            <div className="p-3.5 rounded-lg bg-orange-50 border border-orange-200 text-xs text-slate-800 break-words">
              Your cart includes items from <strong>{sellerGroups.length} different sellers</strong>. AIDOOMART will create a separate seller-specific order and unique tracking code for each seller so each store can confirm and fulfill your items independently.
            </div>
          )}
        </div>

        <div className="lg:col-span-5 min-w-0 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-[#0B1F3A]">Order Summary</h2>

          <div className="space-y-4 divide-y divide-slate-100">
            {sellerGroups.map(([sellerId, group]) => (
              <div key={sellerId} className="pt-3 first:pt-0 space-y-2.5 min-w-0">
                <p className="text-xs font-semibold text-[#0B1F3A] break-words">
                  Seller: {group.sellerName}
                </p>
                {group.items.map((it) => {
                  const isUnavailable = Boolean(it.unavailableReason) || it.product.stock <= 0;
                  const ev = evaluatedByProductId.get(it.product.id);
                  const origTotal = Number((it.product.price * it.quantity).toFixed(2));
                  const hasPromo = Boolean(ev && ev.discountAmount > 0);
                  const lineFinal = hasPromo && ev ? ev.finalLineTotal : origTotal;

                  return (
                    <div
                      key={`${it.product.id}-${it.selectedVariation}`}
                      className={`rounded-lg p-2 -mx-2 space-y-1 text-xs min-w-0 ${
                        isUnavailable
                          ? 'text-red-700 bg-red-50'
                          : hasPromo
                            ? 'bg-emerald-50/50 border border-emerald-200/80 text-slate-800'
                            : 'text-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <span className="min-w-0 flex-1 break-words font-medium">
                          {it.product.title}
                          {it.selectedVariation ? ` (${it.selectedVariation})` : ''} × {it.quantity}
                          {isUnavailable ? ` — ${it.unavailableReason || 'No longer available'}` : ''}
                        </span>
                        <div className="text-right shrink-0 whitespace-nowrap font-mono tabular-nums">
                          {isUnavailable ? (
                            'Unavailable'
                          ) : hasPromo ? (
                            <div>
                              <span className="line-through text-slate-400 mr-1.5 text-[11px]">
                                GHS {origTotal.toFixed(2)}
                              </span>
                              <span className="font-bold text-emerald-700">
                                GHS {lineFinal.toFixed(2)}
                              </span>
                            </div>
                          ) : (
                            <span>GHS {origTotal.toFixed(2)}</span>
                          )}
                        </div>
                      </div>

                      {!isUnavailable && (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          {hasPromo && ev ? (
                            <>
                              <span className="font-semibold text-emerald-700 min-w-0">
                                {ev.discountSource === 'quantity_tier'
                                  ? `Bulk Tier (${ev.quantity}+ units): ${ev.discountPercent}% OFF`
                                  : ev.discountSource === 'platform_campaign'
                                    ? `${ev.appliedPromoTitle || 'Special Sale'} (${ev.discountPercent}% OFF · Auto-applied)`
                                    : ev.discountSource === 'auto_sale'
                                      ? `General Sale (${ev.discountPercent}% OFF · Auto-applied)`
                                      : `Promo ${ev.appliedPromoCode}: ${ev.discountPercent}% OFF`}
                              </span>
                              <span className="font-mono text-emerald-700 tabular-nums shrink-0">
                                -GHS {ev.discountAmount.toFixed(2)}
                              </span>
                            </>
                          ) : appliedPromos.length > 0 ? (
                            <span className="text-slate-500">
                              No promotional discount (original price applies)
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Seller-Controlled Private Promo Code Entry — only rendered when a private code promo applies to cart */}
          {(hasAvailablePromo || manualAppliedPromos.length > 0) && (
            <div className="pt-4 border-t border-slate-200 space-y-2.5 min-w-0">
              <label htmlFor="checkout-promo-input" className="block text-xs font-semibold text-slate-700">
                Have a Private Promo Code?
              </label>
              <div className="flex gap-2 min-w-0">
                <div className="relative flex-1 min-w-0">
                  <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="checkout-promo-input"
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleValidatePromo();
                      }
                    }}
                    placeholder="Enter Private Code"
                    className="w-full min-w-0 pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-base sm:text-xs font-mono uppercase"
                  />
                </div>
                <button
                  type="button"
                  disabled={validatingPromo}
                  onClick={handleValidatePromo}
                  className="shrink-0 px-3.5 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap"
                >
                  {validatingPromo ? 'Checking...' : 'Apply'}
                </button>
              </div>
              {promoError && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5 break-words">
                  {promoError}
                </p>
              )}

              {manualAppliedPromos.length > 0 && (
                <div className="space-y-1.5">
                  {manualAppliedPromos.map((ap) => (
                    <div
                      key={ap.promoCodeId}
                      className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs text-emerald-800"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold">{ap.code}</span>
                        <span className="ml-1.5 font-semibold">({ap.discountPercent}% off)</span>
                        <span className="block text-[11px] text-emerald-700 truncate">
                          {ap.title} · {ap.sellerBusinessName} · -GHS {ap.totalDiscount.toFixed(2)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemovePromoCode(ap.code)}
                        aria-label={`Remove promo code ${ap.code}`}
                        className="p-1 rounded hover:bg-emerald-100 text-emerald-700 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 space-y-2 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Items Subtotal</span>
              <span className="font-mono tabular-nums">GHS {displaySubtotal.toFixed(2)}</span>
            </div>
            {appliedPromos.map((ap) => (
              <div key={`${ap.isAutomatic ? 'auto' : 'code'}-${ap.promoCodeId}`} className="flex justify-between gap-2 text-emerald-700 text-xs">
                <span className="min-w-0">
                  {ap.isAutomatic
                    ? `${ap.title} (${ap.discountPercent}% off · Auto-applied)`
                    : `Discount (${ap.code} · ${ap.discountPercent}% off)`}
                </span>
                <span className="font-mono tabular-nums shrink-0">-GHS {ap.totalDiscount.toFixed(2)}</span>
              </div>
            ))}
            {bulkSavingsTotal > 0 && (
              <div className="flex justify-between text-emerald-700 text-xs">
                <span>Bulk Quantity Tier Discount</span>
                <span className="font-mono tabular-nums">-GHS {bulkSavingsTotal.toFixed(2)}</span>
              </div>
            )}
            {discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Total Deducted</span>
                <span className="font-mono tabular-nums">-GHS {discountAmount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-base text-[#0B1F3A] pt-2 border-t border-slate-100">
              <span>Total</span>
              <span className="font-mono tabular-nums">GHS {finalTotal.toFixed(2)}</span>
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 p-3 rounded-lg">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || unavailableCount > 0 || subtotal <= 0}
            className="w-full min-h-[44px] py-3 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
          >
            {submitting
              ? 'Creating Order...'
              : unavailableCount > 0
                ? 'Remove Unavailable Items to Continue'
                : 'Place Order & Proceed to Online Payment'}
          </button>
        </div>
      </form>
    </div>
  );
}
