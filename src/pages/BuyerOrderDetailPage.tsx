import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  CreditCard,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  RotateCcw,
  ShieldCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import { apiRequest, subscribeDataChanged } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { VALID_REFUND_REASONS, type Order } from '../types/marketplace';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { SafeAssetImage } from '../components/SafeAssetImage';
import { WhatsAppIcon, buildWhatsAppUrl } from '../components/WhatsAppIcon';

interface BuyerOrderDetailPageProps {
  orderId: number;
  onNavigate: (path: string) => void;
}

export function BuyerOrderDetailPage({ orderId, onNavigate }: BuyerOrderDetailPageProps) {
  const { user } = useAuth();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedRef, setCopiedRef] = useState(false);

  // Payment report form
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportMethod, setReportMethod] = useState('');
  const [reportAmount, setReportAmount] = useState('');
  const [reportTxRef, setReportTxRef] = useState('');
  const [reportPaidAt, setReportPaidAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [reportNotes, setReportNotes] = useState('');
  const [reportMsg, setReportMsg] = useState('');
  const [reportErr, setReportErr] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Buyer Cancel, Delivery Confirm & Staged Refund forms
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundReasonCategory, setRefundReasonCategory] = useState<string>(VALID_REFUND_REASONS[0]);
  const [refundReasonDetails, setRefundReasonDetails] = useState('');
  const [refundDetails, setRefundDetails] = useState('');
  const [requestingRefund, setRequestingRefund] = useState(false);
  const [withdrawingRefund, setWithdrawingRefund] = useState(false);
  const [confirmingDelivery, setConfirmingDelivery] = useState(false);
  const [copiedPin, setCopiedPin] = useState(false);
  const [payingPaystack, setPayingPaystack] = useState(false);
  const [paystackVerifyMsg, setPaystackVerifyMsg] = useState('');
  const [paystackVerifyErr, setPaystackVerifyErr] = useState('');
  const [orderActionMsg, setOrderActionMsg] = useState('');
  const [orderActionErr, setOrderActionErr] = useState('');

  const loadOrder = useCallback(async (silent = false) => {
    if (!Number.isFinite(orderId) || orderId <= 0) {
      setError('Invalid order ID.');
      setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
    }
    setError('');
    try {
      const res = await apiRequest<{ order: Order }>(`/api/buyer/orders/${orderId}`);
      setOrder(res.order);
    } catch (err: any) {
      setError(err.message || 'Could not load order details.');
      setOrder(null);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (user?.role === 'buyer') {
      loadOrder(false);
      return subscribeDataChanged(() => {
        loadOrder(true);
      });
    }
    setLoading(false);
    return undefined;
  }, [user?.id, user?.role, loadOrder]);

  useEffect(() => {
    if (user?.role !== 'buyer') return;
    const params = new URLSearchParams(window.location.search);
    const ref = (
      params.get('payRef') ||
      params.get('paystackRef') ||
      params.get('reference') ||
      params.get('trxref') ||
      ''
    ).trim();
    if (!ref) return;

    let active = true;
    setPaystackVerifyErr('');
    apiRequest<{
      verified: boolean;
      alreadyConfirmed?: boolean;
      orderReference: string;
      grossAmount: number;
      channel?: string;
      message: string;
    }>(`/api/payments/paystack/verify/${encodeURIComponent(ref)}`)
      .then(async (res) => {
        if (!active) return;
        setPaystackVerifyMsg(
          res.message ||
            `Online payment verified for order ${res.orderReference} (GHS ${Number(res.grossAmount || 0).toFixed(2)}).`
        );
        window.history.replaceState({}, '', window.location.pathname);
        await loadOrder(true);
      })
      .catch((err: any) => {
        if (!active) return;
        setPaystackVerifyErr(err?.message || 'Could not verify online payment callback.');
      });

    return () => {
      active = false;
    };
  }, [user?.role, orderId, loadOrder]);

  if (!user || user.role !== 'buyer') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#0B1F3A]">Order Details</h1>
        <p className="text-sm text-slate-600">
          Please sign in with your Buyer account to view this order's information and payment instructions.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/login')}
          className="px-5 py-2.5 rounded-lg bg-[#0B1F3A] text-white text-sm font-semibold"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-8 space-y-4">
        <button
          type="button"
          onClick={() => onNavigate('/buyer-dashboard?tab=orders')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B1F3A] hover:text-[#F97316]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to My Orders</span>
        </button>
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
          Loading order information...
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="max-w-3xl mx-auto px-3 sm:px-6 py-10 space-y-4">
        <button
          type="button"
          onClick={() => onNavigate('/buyer-dashboard?tab=orders')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B1F3A] hover:text-[#F97316]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to My Orders</span>
        </button>
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <p className="text-sm font-semibold text-red-700">{error || 'Order not found.'}</p>
          <button
            type="button"
            onClick={() => onNavigate('/buyer-dashboard?tab=orders')}
            className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold"
          >
            Return to My Orders
          </button>
        </div>
      </div>
    );
  }

  const openReportModal = (ord: Order) => {
    const methods: string[] = [];
    if (ord.sellerPaymentSettings?.momoEnabled) {
      methods.push(`Mobile Money (${ord.sellerPaymentSettings.momoProvider})`);
    }
    if (ord.sellerPaymentSettings?.bankEnabled) {
      methods.push(`Bank Transfer (${ord.sellerPaymentSettings.bankName})`);
    }
    setReportMethod(methods[0] || 'Mobile Money');
    setReportAmount(ord.totalAmount.toFixed(2));
    setReportTxRef('');
    setReportNotes('');
    setReportMsg('');
    setReportErr('');
    setShowReportForm(true);
  };

  const handleSubmitPaymentReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingReport(true);
    setReportMsg('');
    setReportErr('');
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/buyer/orders/${order.id}/report-payment`,
        {
          method: 'POST',
          body: {
            paymentMethod: reportMethod,
            amountReported: Number(reportAmount),
            transactionReference: reportTxRef,
            reportedPaidAt: new Date(reportPaidAt).toISOString(),
            buyerNotes: reportNotes,
          },
        }
      );
      setReportMsg(res.message);
      setShowReportForm(false);
      await loadOrder(true);
    } catch (err: any) {
      setReportErr(err.message || 'Could not report payment.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleCancelOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCancellingOrder(true);
    setOrderActionMsg('');
    setOrderActionErr('');
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/buyer/orders/${order.id}/cancel`,
        {
          method: 'POST',
          body: { reason: cancelReason },
        }
      );
      setOrderActionMsg(res.message);
      setShowCancelForm(false);
      setCancelReason('');
      await loadOrder(true);
    } catch (err: any) {
      setOrderActionErr(err.message || 'Could not cancel order.');
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleRequestRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderActionMsg('');
    setOrderActionErr('');
    if (refundReasonDetails.trim().length < 20) {
      setOrderActionErr('Please provide a detailed explanation (at least 20 characters).');
      return;
    }
    setRequestingRefund(true);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/buyer/orders/${order.id}/request-refund`,
        {
          method: 'POST',
          body: {
            reasonCategory: refundReasonCategory,
            reasonDetails: refundReasonDetails.trim(),
            refundDetails: refundDetails.trim(),
          },
        }
      );
      setOrderActionMsg(res.message);
      setShowRefundForm(false);
      setRefundReasonDetails('');
      setRefundDetails('');
      await loadOrder(true);
    } catch (err: any) {
      setOrderActionErr(err.message || 'Could not submit refund request.');
    } finally {
      setRequestingRefund(false);
    }
  };

  const handleWithdrawRefund = async (refundId: number) => {
    setWithdrawingRefund(true);
    setOrderActionMsg('');
    setOrderActionErr('');
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/buyer/refunds/${refundId}/cancel`,
        { method: 'POST', body: {} }
      );
      setOrderActionMsg(res.message);
      await loadOrder(true);
    } catch (err: any) {
      setOrderActionErr(err.message || 'Could not withdraw refund request.');
    } finally {
      setWithdrawingRefund(false);
    }
  };

  const handleConfirmDelivery = async () => {
    setConfirmingDelivery(true);
    setOrderActionMsg('');
    setOrderActionErr('');
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/buyer/orders/${order.id}/confirm-delivery`,
        { method: 'POST', body: {} }
      );
      setOrderActionMsg(res.message);
      await loadOrder(true);
    } catch (err: any) {
      setOrderActionErr(err.message || 'Could not confirm delivery.');
    } finally {
      setConfirmingDelivery(false);
    }
  };

  const handlePayWithPaystack = async () => {
    setPaystackVerifyErr('');
    setPayingPaystack(true);
    try {
      const res = await apiRequest<{ authorizationUrl: string }>('/api/payments/paystack/initialize', {
        method: 'POST',
        body: { orderId: order.id },
      });
      window.location.href = res.authorizationUrl;
    } catch (err: any) {
      setPaystackVerifyErr(err?.message || 'Unable to launch online payment.');
      setPayingPaystack(false);
    }
  };

  const handleCheckOnlinePaymentStatus = async (ref: string) => {
    setPaystackVerifyErr('');
    setPaystackVerifyMsg('');
    setPayingPaystack(true);
    try {
      const res = await apiRequest<{
        verified: boolean;
        orderReference: string;
        grossAmount: number;
        message: string;
      }>(`/api/payments/paystack/verify/${encodeURIComponent(ref)}`);
      setPaystackVerifyMsg(
        res.message ||
          `Online payment verified for order ${res.orderReference} (GHS ${Number(res.grossAmount || 0).toFixed(2)}).`
      );
      await loadOrder(true);
    } catch (err: any) {
      setPaystackVerifyErr(err?.message || 'Could not verify online payment status yet.');
    } finally {
      setPayingPaystack(false);
    }
  };

  const isPaystackPaid =
    order.payment?.paymentGateway === 'paystack' && order.payment?.status === 'Payment Confirmed';
  const canCancel =
    ['Pending Seller Confirmation', 'Confirmed', 'Processing'].includes(order.orderStatus) &&
    order.payment?.status !== 'Payment Confirmed';
  const hasActiveRefund =
    Boolean(order.refundRequest) &&
    !['Cancelled', 'Admin Rejected'].includes(order.refundRequest!.stage);
  const canRequestRefund =
    [
      'Payment Reported — Awaiting Seller Verification',
      'Payment Confirmed',
      'Payment Amount Mismatch',
      'Payment Under Review',
      'Payment Not Received',
    ].includes(order.payment?.status || '') && !hasActiveRefund;

  const whatsappUrl = buildWhatsAppUrl(
    order.sellerPhone,
    `Hello ${order.sellerBusinessName}, following up on AIDOOMART order ${order.orderReference}.`
  );

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
      {/* Top Breadcrumb Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/buyer-dashboard?tab=orders')}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1F3A] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to My Orders</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(`/track-order?code=${encodeURIComponent(order.orderReference)}`)}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold transition-colors"
        >
          <Truck className="w-4 h-4" />
          <span>Open Full Order Tracker</span>
        </button>
      </div>

      {/* Paystack Return Verification Banners */}
      {paystackVerifyMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{paystackVerifyMsg}</span>
        </div>
      )}
      {paystackVerifyErr && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700">
          {paystackVerifyErr}
        </div>
      )}

      {/* Order Header Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <Package className="w-3.5 h-3.5 text-[#F97316]" />
                Order Reference
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-xl sm:text-2xl font-bold text-[#0B1F3A] break-all">
                {order.orderReference}
              </h1>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(order.orderReference);
                  setCopiedRef(true);
                  setTimeout(() => setCopiedRef(false), 2000);
                }}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                <span>{copiedRef ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>
            <p className="text-xs text-slate-600 break-words">
              Placed {new Date(order.createdAt).toLocaleString()} · <strong>{order.fulfillmentMethod}</strong>
              {order.deliveryAddress ? ` · ${order.deliveryAddress}` : ''}
            </p>
            {order.deliveryNotes && (
              <p className="text-xs text-slate-500 break-words">Delivery Note: {order.deliveryNotes}</p>
            )}
          </div>

          <div className="md:text-right space-y-2 shrink-0">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Seller Store</p>
              <button
                type="button"
                onClick={() => onNavigate(`/seller/${order.sellerId}`)}
                className="text-sm font-bold text-[#0B1F3A] hover:text-[#F97316] break-words text-left md:text-right"
              >
                {order.sellerBusinessName}
              </button>
              {order.sellerVerifiedBadge && (
                <div className="mt-1 md:flex md:justify-end">
                  <VerifiedBadge />
                </div>
              )}
            </div>
            <div className="flex flex-wrap md:justify-end gap-2">
              <button
                type="button"
                onClick={() => onNavigate(`/buyer-dashboard?tab=messages&sellerId=${order.sellerId}`)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-xs font-semibold"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Message Seller</span>
              </button>
              {whatsappUrl && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold"
                >
                  <WhatsAppIcon className="w-4 h-4 shrink-0" />
                  <span>WhatsApp</span>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* 3 Status Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-[11px] font-semibold text-slate-500">Order Status</p>
            <p className="text-sm font-bold text-[#0B1F3A] mt-0.5">{order.orderStatus}</p>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-[11px] font-semibold text-slate-500">Delivery Tracking</p>
            <p className="text-sm font-bold text-[#0B1F3A] mt-0.5">{order.trackingStage || 'Order Placed'}</p>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-[11px] font-semibold text-slate-500">
              {order.payment?.paymentGateway === 'paystack' ? 'Online Payment' : 'Payment Status'}
            </p>
            <p className="text-sm font-bold text-[#F97316] mt-0.5">{order.payment?.status || 'Not Paid'}</p>
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Items, Tracking & Payment History */}
        <div className="lg:col-span-7 space-y-6 min-w-0">
          {/* Order Items */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A]">
              Order Items ({order.items.length})
            </h2>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {order.items.map((item) => {
                const hasItemDiscount = Number(item.discountAmount || 0) > 0;
                const finalItemTotal =
                  typeof item.finalLineTotal === 'number'
                    ? item.finalLineTotal
                    : Math.max(0, item.lineTotal - Number(item.discountAmount || 0));
                return (
                  <div key={item.id} className="p-3.5 flex items-center gap-3.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => item.productId && onNavigate(`/product/${item.productId}`)}
                      className="w-14 h-14 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0"
                    >
                      {item.productImage ? (
                        <SafeAssetImage
                          src={item.productImage}
                          alt={item.productTitle}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400">
                          Item
                        </div>
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => item.productId && onNavigate(`/product/${item.productId}`)}
                        className="text-sm font-semibold text-[#0B1F3A] hover:text-[#F97316] text-left break-words"
                      >
                        {item.productTitle}
                      </button>
                      {item.selectedVariation && (
                        <p className="text-xs text-slate-500 mt-0.5">Variation: {item.selectedVariation}</p>
                      )}
                      <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                        Qty: {item.quantity} × GHS {item.unitPrice.toFixed(2)}
                      </p>
                      {hasItemDiscount ? (
                        <p className="text-[11px] font-semibold text-emerald-700 mt-0.5 tabular-nums">
                          Promo {item.promoCodeUsed || ''} ({item.discountPercent}% off: -GHS{' '}
                          {Number(item.discountAmount).toFixed(2)})
                        </p>
                      ) : (
                        order.discountAmount > 0 && (
                          <p className="text-[11px] text-slate-500 mt-0.5">Standard price (no promo applied)</p>
                        )
                      )}
                    </div>
                    <div className="text-right shrink-0 whitespace-nowrap">
                      {hasItemDiscount && (
                        <span className="block font-mono text-[11px] text-slate-400 line-through tabular-nums">
                          GHS {item.lineTotal.toFixed(2)}
                        </span>
                      )}
                      <span className="font-mono text-sm font-bold text-[#0B1F3A] tabular-nums">
                        GHS {finalItemTotal.toFixed(2)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5 pt-1 text-xs text-slate-600">
              {order.discountAmount > 0 && (
                <>
                  <div className="flex justify-between">
                    <span>Original Subtotal</span>
                    <span className="font-mono tabular-nums">GHS {order.subtotalAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>
                      Promo Discount (
                      {order.promoCodeUsed
                        ? order.discountPercent > 0
                          ? `${order.promoCodeUsed} · ${order.discountPercent}%`
                          : order.promoCodeUsed
                        : `${order.discountPercent}%`}
                      )
                    </span>
                    <span className="font-mono tabular-nums">-GHS {order.discountAmount.toFixed(2)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between items-center text-sm sm:text-base font-bold text-[#0B1F3A] pt-2 border-t border-slate-200">
                <span>Exact Amount Payable</span>
                <span className="font-mono text-[#F97316] tabular-nums whitespace-nowrap">
                  GHS {order.totalAmount.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Seller Tracking & Delivery Progress */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#0B1F3A] flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#F97316]" />
                <span>Seller Tracking &amp; Delivery Progress</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate(`/track-order?code=${encodeURIComponent(order.orderReference)}`)}
                className="text-xs font-semibold text-[#F97316] hover:underline"
              >
                Full Tracker →
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              {order.trackingLocation && (
                <p className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                  <span>Location: {order.trackingLocation}</span>
                </p>
              )}
              {order.estimatedDelivery && (
                <p className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                  <span>ETA: {order.estimatedDelivery}</span>
                </p>
              )}
              {order.courierName && (
                <p className="flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                  <span>Courier: {order.courierName}</span>
                </p>
              )}
              {order.waybillNumber && (
                <p className="flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                  <span>
                    Waybill: <span className="font-mono font-semibold">{order.waybillNumber}</span>
                  </span>
                </p>
              )}
              {order.courierContact && (
                <p className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                  <span>Rider Contact: {order.courierContact}</span>
                </p>
              )}
              {order.trackingNote ? (
                <p className="sm:col-span-2 text-slate-600">{order.trackingNote}</p>
              ) : (
                !order.trackingLocation &&
                !order.estimatedDelivery &&
                !order.courierName &&
                !order.waybillNumber &&
                !order.courierContact && (
                  <p className="sm:col-span-2 text-slate-500">
                    Current stage: <strong>{order.trackingStage || 'Order Placed'}</strong>. Tracking notes from the seller will appear here.
                  </p>
                )
              )}
            </div>

            {order.orderStatus !== 'Cancelled' && (order.deliveryPin || order.deliveryConfirmedAt) && (
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-[#0B1F3A]">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Delivery Confirmation &amp; Handover PIN</span>
                  </div>
                  {order.deliveryConfirmedAt ? (
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[11px]">
                      Confirmed ({order.deliveryConfirmedBy === 'buyer' ? 'By Buyer' : 'Via PIN'})
                    </span>
                  ) : null}
                </div>

                {order.deliveryPin && !order.deliveryConfirmedAt && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                    <div>
                      <p className="text-[11px] text-slate-500">
                        Share this 6-digit PIN with the courier or seller only when you physically receive your order:
                      </p>
                      <p className="font-mono text-lg font-bold tracking-widest text-[#0B1F3A] tabular-nums mt-0.5">
                        {order.deliveryPin}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(order.deliveryPin || '');
                        setCopiedPin(true);
                        setTimeout(() => setCopiedPin(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ClipboardCopy className="w-3.5 h-3.5" />
                      <span>{copiedPin ? 'Copied' : 'Copy PIN'}</span>
                    </button>
                  </div>
                )}

                {order.deliveryConfirmedAt ? (
                  <p className="text-emerald-700 font-medium tabular-nums">
                    Delivery verified on {new Date(order.deliveryConfirmedAt).toLocaleString()}.
                  </p>
                ) : (
                  order.orderStatus !== 'Completed' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-slate-600">
                        Already received your item in good condition?
                      </span>
                      <button
                        type="button"
                        disabled={confirmingDelivery}
                        onClick={handleConfirmDelivery}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold"
                      >
                        {confirmingDelivery ? 'Confirming...' : 'Confirm Delivery Received'}
                      </button>
                    </div>
                  )
                )}
              </div>
            )}

            {order.trackingEvents && order.trackingEvents.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                {order.trackingEvents.map((ev) => (
                  <div key={ev.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3 min-w-0">
                    <div className="min-w-0 flex-1 break-words">
                      <span className="font-semibold text-[#0B1F3A]">
                        {ev.stage}
                        {ev.location ? ` · ${ev.location}` : ''}
                      </span>
                      {(ev.courierName || ev.waybillNumber) && (
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          {ev.courierName ? `Courier: ${ev.courierName}` : ''}
                          {ev.courierName && ev.waybillNumber ? ' · ' : ''}
                          {ev.waybillNumber ? (
                            <span>
                              Waybill: <span className="font-mono font-semibold">{ev.waybillNumber}</span>
                            </span>
                          ) : null}
                        </p>
                      )}
                      {ev.note && <p className="text-slate-600 mt-0.5 break-words">{ev.note}</p>}
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Payment History Log */}
          {order.payment?.history?.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-3">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">Payment History</h2>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                {order.payment.history.map((h) => (
                  <div key={h.id} className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-3">
                    <div className="min-w-0">
                      <span className="font-semibold text-[#0B1F3A]">{h.action}</span>
                      {h.notes && <p className="text-slate-600 mt-0.5 break-words">{h.notes}</p>}
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                      {new Date(h.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Online Checkout / Manual Payment, Delivery & Staged Refunds */}
        <div className="lg:col-span-5 space-y-6 min-w-0">
          {isPaystackPaid ? (
            <div className="bg-white border border-emerald-200 rounded-xl p-4 sm:p-6 space-y-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Online Payment Receipt
                </h2>
              </div>
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs space-y-1.5 text-slate-800">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Status</span>
                  <span className="font-bold text-emerald-800">{order.payment.status}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Amount Paid</span>
                  <span className="font-mono font-bold tabular-nums">
                    GHS {Number(order.payment.amountReported || order.totalAmount).toFixed(2)}
                  </span>
                </div>
                {order.payment.paystackChannel && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Channel</span>
                    <span className="font-semibold uppercase">{order.payment.paystackChannel}</span>
                  </div>
                )}
                {order.payment.paystackReference && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Payment Ref</span>
                    <span className="font-mono font-semibold break-all">{order.payment.paystackReference}</span>
                  </div>
                )}
                {order.payment.paystackPaidAt && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Paid At</span>
                    <span className="tabular-nums">
                      {new Date(order.payment.paystackPaidAt).toLocaleString()}
                    </span>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Verified automatically via AIDOOMART Secure Checkout (GHS). 90% settles directly to {order.sellerBusinessName} and 10% platform service commission.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              {order.sellerPaystackEnabled &&
                order.payment?.status !== 'Payment Confirmed' &&
                order.orderStatus !== 'Cancelled' && (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0B1F3A]">
                        Instant Online Checkout (GHS)
                      </span>
                      <span className="font-mono text-xs font-bold text-emerald-800 tabular-nums">
                        GHS {order.totalAmount.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-700 leading-relaxed">
                      Pay instantly with Visa/Mastercard or MTN/Telecel/AirtelTigo Mobile Money. Verified automatically in seconds.
                    </p>
                    <button
                      type="button"
                      disabled={payingPaystack}
                      onClick={handlePayWithPaystack}
                      className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>
                        {payingPaystack
                          ? 'Connecting Secure Checkout...'
                          : 'Pay Online Now (Card / MoMo)'}
                      </span>
                    </button>
                    {order.payment?.paystackReference && (
                      <button
                        type="button"
                        disabled={payingPaystack}
                        onClick={() => handleCheckOnlinePaymentStatus(order.payment.paystackReference!)}
                        className="w-full min-h-[36px] inline-flex items-center justify-center px-3 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 disabled:opacity-60 text-emerald-800 text-[11px] font-semibold transition-colors"
                      >
                        Already Paid? Verify Online Payment Status
                      </button>
                    )}
                  </div>
                )}

              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#F97316]" />
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  {order.sellerPaystackEnabled
                    ? 'Or Pay Manually to Seller'
                    : 'Direct Manual Payment Instructions'}
                </h2>
              </div>

              <p className="text-xs text-slate-700 leading-relaxed">
                Pay <strong>GHS {order.totalAmount.toFixed(2)}</strong> directly to{' '}
                <strong>{order.sellerBusinessName}</strong> using one of their configured methods below. Always enter{' '}
                <strong className="font-mono">{order.orderReference}</strong> as your payment reference/narration.
              </p>

              <div className="space-y-3">
                {order.sellerPaymentSettings?.momoEnabled && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1 min-w-0 break-words">
                    <p className="font-bold text-[#0B1F3A]">
                      Mobile Money ({order.sellerPaymentSettings.momoProvider})
                    </p>
                    <p>Account Name: {order.sellerPaymentSettings.momoAccountName}</p>
                    <p className="font-mono font-semibold tabular-nums break-all">
                      Number: {order.sellerPaymentSettings.momoNumber}
                    </p>
                    {order.sellerPaymentSettings.momoInstructions && (
                      <p className="text-slate-600 pt-1 break-words">
                        {order.sellerPaymentSettings.momoInstructions}
                      </p>
                    )}
                  </div>
                )}

                {order.sellerPaymentSettings?.bankEnabled && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1 min-w-0 break-words">
                    <p className="font-bold text-[#0B1F3A]">
                      Bank Transfer ({order.sellerPaymentSettings.bankName})
                    </p>
                    <p>Account Name: {order.sellerPaymentSettings.bankAccountName}</p>
                    <p className="font-mono font-semibold tabular-nums break-all">
                      Account No: {order.sellerPaymentSettings.bankAccountNumber}
                    </p>
                    {order.sellerPaymentSettings.bankBranch && (
                      <p>Branch: {order.sellerPaymentSettings.bankBranch}</p>
                    )}
                    {order.sellerPaymentSettings.bankInstructions && (
                      <p className="text-slate-600 pt-1 break-words">
                        {order.sellerPaymentSettings.bankInstructions}
                      </p>
                    )}
                  </div>
                )}

                {!order.sellerPaymentSettings?.momoEnabled && !order.sellerPaymentSettings?.bankEnabled && !order.sellerPaystackEnabled && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    This seller has not configured Mobile Money or Bank Transfer details yet. Please contact the seller before sending payment.
                  </p>
                )}
              </div>

              {order.payment?.sellerNotes && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  <strong>Seller Payment Note:</strong> {order.payment.sellerNotes}
                </div>
              )}

              {reportMsg && (
                <p className="text-xs text-emerald-700 font-medium bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                  {reportMsg}
                </p>
              )}

              {order.payment?.status !== 'Payment Confirmed' && order.orderStatus !== 'Cancelled' && (
                <div className="pt-1">
                  {!showReportForm ? (
                    <button
                      type="button"
                      onClick={() => openReportModal(order)}
                      className="w-full min-h-[42px] px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold transition-colors"
                    >
                      I Have Made Manual Payment
                    </button>
                  ) : (
                    <form
                      onSubmit={handleSubmitPaymentReport}
                      className="bg-slate-50 border border-slate-300 rounded-lg p-4 space-y-3"
                    >
                      <h3 className="text-xs font-bold text-[#0B1F3A]">
                        Report Manual Payment (Awaiting Seller Verification)
                      </h3>
                      <div className="space-y-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Payment Method Used *
                          </label>
                          <select
                            value={reportMethod}
                            onChange={(e) => setReportMethod(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                          >
                            {order.sellerPaymentSettings?.momoEnabled && (
                              <option value={`Mobile Money (${order.sellerPaymentSettings.momoProvider})`}>
                                Mobile Money ({order.sellerPaymentSettings.momoProvider})
                              </option>
                            )}
                            {order.sellerPaymentSettings?.bankEnabled && (
                              <option value={`Bank Transfer (${order.sellerPaymentSettings.bankName})`}>
                                Bank Transfer ({order.sellerPaymentSettings.bankName})
                              </option>
                            )}
                            {!order.sellerPaymentSettings?.momoEnabled &&
                              !order.sellerPaymentSettings?.bankEnabled && (
                                <option value="Mobile Money">Mobile Money / Direct Transfer</option>
                              )}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Amount Paid (GHS) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={reportAmount}
                            onChange={(e) => setReportAmount(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Transaction Reference / ID
                          </label>
                          <input
                            type="text"
                            value={reportTxRef}
                            onChange={(e) => setReportTxRef(e.target.value)}
                            placeholder="MoMo / Bank Transaction ID"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Date &amp; Time Paid
                          </label>
                          <input
                            type="datetime-local"
                            value={reportPaidAt}
                            onChange={(e) => setReportPaidAt(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Additional Notes
                          </label>
                          <input
                            type="text"
                            value={reportNotes}
                            onChange={(e) => setReportNotes(e.target.value)}
                            placeholder="Sender name or number used..."
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                          />
                        </div>
                      </div>
                      {reportErr && <p className="text-xs text-red-600">{reportErr}</p>}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={submittingReport}
                          className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold disabled:opacity-60"
                        >
                          {submittingReport ? 'Submitting...' : 'Submit Payment Report'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowReportForm(false)}
                          className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Staged Refund Status & Buyer Order Actions */}
          {(order.refundRequest ||
            order.payment?.status === 'Refund Pending' ||
            order.payment?.status === 'Refunded' ||
            canCancel ||
            canRequestRefund ||
            orderActionMsg ||
            orderActionErr) && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">Order Actions &amp; Refunds</h2>

              {order.refundRequest && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#0B1F3A]">
                      Refund Claim #{order.refundRequest.id}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                        order.refundRequest.stage === 'Refunded' ||
                        order.refundRequest.stage === 'Admin Approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : order.refundRequest.stage === 'Admin Rejected' ||
                              order.refundRequest.stage === 'Disputed'
                            ? 'bg-red-100 text-red-800'
                            : order.refundRequest.stage === 'Cancelled'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {order.refundRequest.stage === 'Processing Paystack Refund'
                        ? 'Processing Online Refund'
                        : order.refundRequest.stage}
                    </span>
                  </div>

                  <div className="space-y-1 text-slate-700">
                    <p>
                      <strong>Reason Category:</strong> {order.refundRequest.reasonCategory}
                    </p>
                    <p className="break-words">
                      <strong>Explanation:</strong> {order.refundRequest.reasonDetails}
                    </p>
                    <p className="tabular-nums">
                      <strong>Requested Amount:</strong> GHS{' '}
                      {Number(order.refundRequest.amountRequested).toFixed(2)} (
                      {(order.refundRequest.paymentGateway || order.payment?.paymentGateway) === 'paystack'
                        ? 'Online'
                        : 'Manual'}
                      )
                    </p>
                    {order.refundRequest.sellerResponseNote && (
                      <p className="break-words text-slate-800">
                        <strong>Seller Response:</strong> {order.refundRequest.sellerResponseNote}
                      </p>
                    )}
                    {order.refundRequest.adminDecisionNote && (
                      <p className="break-words text-[#0B1F3A]">
                        <strong>Admin Resolution:</strong> {order.refundRequest.adminDecisionNote}
                      </p>
                    )}
                    {order.refundRequest.paystackRefundId && (
                      <p className="font-mono text-emerald-700">
                        Online Refund ID: {order.refundRequest.paystackRefundId}
                        {order.refundRequest.paystackRefundStatus
                          ? ` (${order.refundRequest.paystackRefundStatus})`
                          : ''}
                      </p>
                    )}
                  </div>

                  {order.refundRequest.events && order.refundRequest.events.length > 0 && (
                    <div className="border-t border-slate-200 pt-2.5 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500">Refund Review Timeline</p>
                      {order.refundRequest.events.map((ev) => (
                        <div key={ev.id} className="flex items-start justify-between gap-2 text-[11px]">
                          <div className="min-w-0">
                            <span className="font-semibold text-[#0B1F3A]">{ev.stage}</span>
                            {ev.note ? <span className="text-slate-600"> — {ev.note}</span> : null}
                          </div>
                          <span className="text-slate-400 shrink-0 tabular-nums">
                            {new Date(ev.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {['Requested', 'Under Seller Review'].includes(order.refundRequest.stage) && (
                    <button
                      type="button"
                      disabled={withdrawingRefund}
                      onClick={() => handleWithdrawRefund(order.refundRequest!.id)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-60"
                    >
                      {withdrawingRefund ? 'Withdrawing...' : 'Withdraw Refund Request'}
                    </button>
                  )}
                </div>
              )}

              {!order.refundRequest && order.payment?.status === 'Refund Pending' && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950">
                  <strong>Refund Pending:</strong> Your refund request is awaiting review.
                </div>
              )}
              {!order.refundRequest && order.payment?.status === 'Refunded' && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-300 text-xs text-emerald-950">
                  <strong>Refunded:</strong> This payment has been refunded.
                </div>
              )}

              {(canCancel || canRequestRefund) && (
                <div className="flex flex-wrap gap-2">
                  {canCancel && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCancelForm((v) => !v);
                        setShowRefundForm(false);
                        setOrderActionErr('');
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel Order</span>
                    </button>
                  )}
                  {canRequestRefund && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowRefundForm((v) => !v);
                        setShowCancelForm(false);
                        setOrderActionErr('');
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-50 text-amber-900 text-xs font-semibold"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Request Staged Refund</span>
                    </button>
                  )}
                </div>
              )}

              {orderActionMsg && <p className="text-xs text-emerald-700 font-medium">{orderActionMsg}</p>}
              {orderActionErr && <p className="text-xs text-red-700 font-medium">{orderActionErr}</p>}

              {showCancelForm && canCancel && (
                <form
                  onSubmit={handleCancelOrder}
                  className="bg-slate-50 border border-red-200 rounded-lg p-3.5 space-y-3"
                >
                  <p className="text-xs font-bold text-red-800">Cancel Order {order.orderReference}</p>
                  <p className="text-[11px] text-slate-600">
                    Cancelling an unpaid order restores item stock automatically and notifies the seller.
                  </p>
                  <input
                    type="text"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Reason for cancellation (optional)..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={cancellingOrder}
                      className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold"
                    >
                      {cancellingOrder ? 'Cancelling...' : 'Confirm Cancel Order'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCancelForm(false)}
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
                    >
                      Keep Order
                    </button>
                  </div>
                </form>
              )}

              {showRefundForm && canRequestRefund && (
                <form
                  onSubmit={handleRequestRefund}
                  className="bg-slate-50 border border-amber-300 rounded-lg p-3.5 space-y-3"
                >
                  <p className="text-xs font-bold text-[#0B1F3A]">
                    Submit Refund Claim ({order.sellerBusinessName})
                  </p>
                  <p className="text-[11px] text-slate-600">
                    All refunds go through seller review and administrator verification before funds are returned.
                  </p>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Valid Reason Category *
                    </label>
                    <select
                      value={refundReasonCategory}
                      onChange={(e) => setRefundReasonCategory(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                    >
                      {VALID_REFUND_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Detailed Explanation (Minimum 20 characters) *
                      </label>
                      <span
                        className={`text-[10px] font-mono tabular-nums ${
                          refundReasonDetails.trim().length >= 20
                            ? 'text-emerald-700 font-semibold'
                            : 'text-slate-500'
                        }`}
                      >
                        {refundReasonDetails.trim().length} / 20 min
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      required
                      value={refundReasonDetails}
                      onChange={(e) => setRefundReasonDetails(e.target.value)}
                      placeholder="Describe the issue clearly (e.g. item arrived damaged, wrong size received, or order not dispatched past ETA)..."
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {isPaystackPaid
                        ? 'Additional Return Reference Notes (Optional — refunds back to original source)'
                        : 'Your MoMo Number or Bank Details for Refund *'}
                    </label>
                    <input
                      type="text"
                      required={!isPaystackPaid}
                      value={refundDetails}
                      onChange={(e) => setRefundDetails(e.target.value)}
                      placeholder={
                        isPaystackPaid
                          ? 'Optional note (online payment reverses automatically to your original Card / MoMo)'
                          : 'e.g. MTN MoMo 0240000000 (Account Name)'
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={requestingRefund || refundReasonDetails.trim().length < 20}
                      className="px-3.5 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] disabled:opacity-60 text-white text-xs font-semibold"
                    >
                      {requestingRefund ? 'Submitting...' : 'Submit Refund Claim'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRefundForm(false)}
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
                    >
                      Close
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
