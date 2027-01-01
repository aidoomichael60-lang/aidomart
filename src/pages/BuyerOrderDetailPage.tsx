import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import { apiRequest, subscribeDataChanged } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  VALID_REFUND_REASONS,
  type Order,
} from '../types/marketplace';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { SafeAssetImage } from '../components/SafeAssetImage';
import { WhatsAppIcon, buildWhatsAppUrl } from '../components/WhatsAppIcon';
import { LiveDeliveryMap } from '../components/LiveDeliveryMap';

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
  const [checkingPaystack, setCheckingPaystack] = useState(false);
  const [paystackVerifyMsg, setPaystackVerifyMsg] = useState('');
  const [paystackPendingMsg, setPaystackPendingMsg] = useState('');
  const [paystackVerifyErr, setPaystackVerifyErr] = useState('');
  const [checkoutRedirectUrl, setCheckoutRedirectUrl] = useState('');
  const [orderActionMsg, setOrderActionMsg] = useState('');
  const [orderActionErr, setOrderActionErr] = useState('');
  const payingRef = useRef(false);

  // Reset stuck payment button state when returning via browser Back (bfcache)
  useEffect(() => {
    const handlePageShow = () => {
      payingRef.current = false;
      setPayingPaystack(false);
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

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
    if (user?.role !== 'buyer' || !order) return;
    if (['Completed', 'Cancelled'].includes(order.orderStatus)) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      loadOrder(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [user?.role, order?.id, order?.orderStatus, loadOrder]);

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
    setPaystackPendingMsg('');
    apiRequest<{
      verified: boolean;
      alreadyVerified?: boolean;
      orderReference?: string;
      grossAmount?: number;
      channel?: string;
      message: string;
    }>(`/api/payments/paystack/verify/${encodeURIComponent(ref)}`)
      .then(async (res) => {
        if (!active) return;
        if (res.verified) {
          setPaystackVerifyMsg(
            res.message ||
              `Online payment verified for order ${res.orderReference} (GHS ${Number(res.grossAmount || 0).toFixed(2)}).`
          );
          window.history.replaceState({}, '', window.location.pathname);
          await loadOrder(true);
        } else {
          setPaystackPendingMsg(res.message);
        }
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
    if (payingRef.current) return;
    payingRef.current = true;
    setPaystackVerifyErr('');
    setPaystackPendingMsg('');
    setPayingPaystack(true);
    try {
      const res = await apiRequest<{ authorizationUrl: string }>('/api/payments/paystack/initialize', {
        method: 'POST',
        body: { orderId: order.id },
      });
      setCheckoutRedirectUrl(res.authorizationUrl);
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
          payingRef.current = false;
          setPayingPaystack(false);
        }
      } else {
        window.location.assign(res.authorizationUrl);
      }
    } catch (err: any) {
      setPaystackVerifyErr(err?.message || 'Unable to launch online payment.');
      payingRef.current = false;
      setPayingPaystack(false);
    }
  };

  const handleCheckOnlinePaymentStatus = async () => {
    setPaystackVerifyErr('');
    setPaystackVerifyMsg('');
    setPaystackPendingMsg('');
    setCheckingPaystack(true);
    try {
      const res = await apiRequest<{
        verified: boolean;
        orderReference?: string;
        grossAmount?: number;
        message: string;
      }>(`/api/payments/paystack/check-order/${order.id}`, {
        method: 'POST',
        body: {},
      });
      if (res.verified) {
        setPaystackVerifyMsg(
          res.message ||
            `Online payment verified for order ${res.orderReference} (GHS ${Number(res.grossAmount || 0).toFixed(2)}).`
        );
        await loadOrder(true);
      } else {
        setPaystackPendingMsg(res.message);
      }
    } catch (err: any) {
      setPaystackVerifyErr(err?.message || 'Could not verify online payment status yet.');
    } finally {
      setCheckingPaystack(false);
    }
  };

  const orderTotal = Number(order.totalAmount || 0);

  const isGatewayVerified = Boolean(order.payment?.gatewayVerified);
  const isPaystackPaid =
    order.payment?.paymentGateway === 'paystack' &&
    ['Payment Confirmed', 'Refund Pending', 'Refunded'].includes(order.payment?.status || '');
  const isAwaitingSellerConfirm =
    isGatewayVerified && order.payment?.status === 'Payment Reported — Awaiting Seller Verification';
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
      {paystackPendingMsg && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-950 flex items-start gap-2.5">
          <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{paystackPendingMsg}</span>
        </div>
      )}
      {paystackVerifyErr && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700">
          {paystackVerifyErr}
        </div>
      )}

      {order.orderStatus !== 'Cancelled' &&
        order.orderStatus !== 'Completed' &&
        !order.deliveryConfirmedAt &&
        order.trackingStage === 'Delivered (Awaiting Buyer Confirmation)' && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-emerald-950">
              <p className="font-bold text-emerald-900">Package Marked Delivered — Please Confirm Receipt</p>
              <p className="mt-0.5 text-emerald-800">
                {order.sellerBusinessName} marked this order as delivered. Inspect your item and click{' '}
                <strong>Confirm Order Received</strong> to mark it received.
              </p>
            </div>
            <button
              type="button"
              disabled={confirmingDelivery}
              onClick={handleConfirmDelivery}
              className="shrink-0 min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {confirmingDelivery ? 'Confirming...' : 'Confirm Order Received'}
            </button>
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

        {/* Status Summary Cards */}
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

        {order.trackingStage === 'Delivered (Awaiting Buyer Confirmation)' &&
          !order.deliveryConfirmedAt &&
          order.orderStatus !== 'Cancelled' &&
          order.orderStatus !== 'Completed' && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs">
              <p className="font-semibold text-amber-950">
                Order marked delivered — please confirm if you received it safely.
              </p>
              <button
                type="button"
                disabled={confirmingDelivery}
                onClick={handleConfirmDelivery}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold shrink-0"
              >
                {confirmingDelivery ? 'Confirming...' : 'Confirm Order Received'}
              </button>
            </div>
          )}

        {order.payment?.escrowStatus && order.payment.escrowStatus !== 'Not Funded' && (
          <div
            className={`p-3.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
              order.payment.escrowStatus === 'Released on Delivery PIN'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : order.payment.escrowStatus === 'Disputed / Frozen'
                  ? 'bg-red-50 border-red-200 text-red-950'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-[#0B1F3A]">
                  Escrow Protection: {order.payment.escrowStatus}
                </p>
                <p className="text-[11px] text-slate-600">
                  {order.payment.escrowStatus === 'Held Pending Handover PIN' &&
                    'Your payment is recorded under buyer escrow protection until delivery is confirmed with your 6-digit Handover PIN.'}
                  {order.payment.escrowStatus === 'Released on Delivery PIN' &&
                    `Escrow protection completed on ${
                      order.payment.escrowReleasedAt
                        ? new Date(order.payment.escrowReleasedAt).toLocaleString()
                        : 'delivery handover'
                    }.`}
                  {order.payment.escrowStatus === 'Disputed / Frozen' &&
                    'Escrow is frozen while your refund or dispute claim is reviewed.'}
                  {order.payment.escrowStatus === 'Refunded' &&
                    'Escrow funds were returned following refund approval.'}
                </p>
              </div>
            </div>
          </div>
        )}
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
                          {item.promoCodeUsed === 'GENERAL SALE'
                            ? 'General Sale'
                            : item.promoCodeUsed === 'WELCOME SALE'
                              ? 'Welcome Discount'
                              : item.promoCodeUsed === 'SITE SALE'
                                ? 'Site Sale'
                                : item.promoCodeUsed?.startsWith('BULK-')
                                  ? `Bulk Tier (${item.promoCodeUsed.replace('BULK-', '')})`
                                  : `Promo ${item.promoCodeUsed || ''}`}{' '}
                          ({item.discountPercent}% off: -GHS {Number(item.discountAmount).toFixed(2)})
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
                      Discount (
                      {order.promoCodeUsed === 'GENERAL SALE'
                        ? `General Sale · ${order.discountPercent}%`
                        : order.promoCodeUsed === 'WELCOME SALE'
                          ? `Welcome Discount · ${order.discountPercent}%`
                          : order.promoCodeUsed === 'SITE SALE'
                            ? `Site Sale · ${order.discountPercent}%`
                            : order.promoCodeUsed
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

            {order.orderStatus !== 'Cancelled' && (
              <LiveDeliveryMap
                orderReference={order.orderReference}
                sellerName={order.sellerBusinessName}
                dropoffLabel={order.deliveryAddress || order.trackingLocation}
                fulfillmentMethod={order.fulfillmentMethod}
                orderStatus={order.orderStatus}
                trackingStage={order.trackingStage}
                pickupLat={order.pickupLat}
                pickupLng={order.pickupLng}
                dropoffLat={order.dropoffLat}
                dropoffLng={order.dropoffLng}
                riderTrackingActive={order.riderTrackingActive}
                riderLat={order.riderLat}
                riderLng={order.riderLng}
                riderHeading={order.riderHeading}
                riderSpeedKmh={order.riderSpeedKmh}
                riderUpdatedAt={order.riderUpdatedAt}
                heightClass="h-[270px] sm:h-[330px]"
              />
            )}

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
                      Order Received ({order.deliveryConfirmedBy === 'buyer' ? 'Confirmed by Buyer' : 'Verified via PIN'})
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
                    Order marked received on {new Date(order.deliveryConfirmedAt).toLocaleString()}.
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
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold"
                      >
                        {confirmingDelivery ? 'Confirming...' : 'Confirm Order Received'}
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

        {/* Right Column: Online Checkout Payment, Seller Confirmation & Staged Refunds */}
        <div className="lg:col-span-5 space-y-6 min-w-0">
          {isPaystackPaid ? (
            <div className="bg-white border border-emerald-200 rounded-xl p-4 sm:p-6 space-y-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Online Payment Confirmed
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
                    GHS {Number(order.payment.amountConfirmed || order.payment.amountReported || orderTotal).toFixed(2)}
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
                {order.payment.escrowStatus && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Escrow Status</span>
                    <span className="font-semibold text-[#0B1F3A]">{order.payment.escrowStatus}</span>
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
                Payment verified and confirmed by {order.sellerBusinessName}.
              </p>
            </div>
          ) : isAwaitingSellerConfirm ? (
            <div className="bg-white border border-amber-300 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                    Online Payment Verified — Awaiting Seller Confirmation
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Your Mobile Money / Card payment succeeded at the gateway. For safety,{' '}
                    <strong>{order.sellerBusinessName}</strong> must confirm receipt in their dashboard to accept your order and release your Delivery Confirmation PIN.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs space-y-1.5 text-slate-800">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Gateway Status</span>
                  <span className="font-bold text-emerald-800">Paid &amp; Verified</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Order Status</span>
                  <span className="font-bold text-amber-900">Awaiting Seller Confirmation</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Amount Paid</span>
                  <span className="font-mono font-bold tabular-nums">
                    GHS {Number(order.payment.amountReported || orderTotal).toFixed(2)}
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
              </div>

              <button
                type="button"
                disabled={checkingPaystack}
                onClick={handleCheckOnlinePaymentStatus}
                className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1F3A]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingPaystack ? 'animate-spin' : ''}`} />
                <span>{checkingPaystack ? 'Refreshing Status...' : 'Refresh Payment & Order Status'}</span>
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#F97316]" />
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Online Checkout (Mobile Money &amp; Card)
                </h2>
              </div>

              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex justify-between font-bold text-[#0B1F3A]">
                <span>Order Total</span>
                <span className="font-mono tabular-nums">GHS {orderTotal.toFixed(2)}</span>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Pay securely with <strong>MTN MoMo</strong>, <strong>Telecel Cash</strong>,{' '}
                <strong>AT Money</strong>, or <strong>Visa / Mastercard</strong>. After approving your MoMo PIN prompt, click{' '}
                <strong>I Have Made Payment — Check Status</strong> below so{' '}
                <strong>{order.sellerBusinessName}</strong> can confirm receipt.
              </p>

              {order.orderStatus !== 'Cancelled' && (
                <>
                  {order.sellerPaystackEnabled ? (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        disabled={payingPaystack || checkingPaystack}
                        onClick={handlePayWithPaystack}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                      >
                        <CreditCard className="w-4 h-4" />
                        <span>
                          {payingPaystack
                            ? 'Launching Secure Checkout...'
                            : `Pay Online Now — GHS ${orderTotal.toFixed(2)}`}
                        </span>
                      </button>

                      {checkoutRedirectUrl && (
                        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                          <span>Checkout ready. If not redirected automatically:</span>
                          <a
                            href={checkoutRedirectUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-bold underline text-emerald-800 hover:text-emerald-950"
                          >
                            Open Secure Payment Page &rarr;
                          </a>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={checkingPaystack || payingPaystack}
                        onClick={handleCheckOnlinePaymentStatus}
                        className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${checkingPaystack ? 'animate-spin' : ''}`} />
                        <span>
                          {checkingPaystack
                            ? 'Checking Payment Status...'
                            : 'I Have Made Payment — Check Status'}
                        </span>
                      </button>

                      {order.payment?.paystackReference && (
                        <p className="text-[11px] text-slate-500 text-center font-mono break-all">
                          Active Gateway Ref: {order.payment.paystackReference}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <strong>{order.sellerBusinessName}</strong> has not completed automated payout linking yet. Please contact the seller via chat or WhatsApp to enable online checkout.
                    </div>
                  )}
                </>
              )}

              {order.payment?.sellerNotes && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  <strong>Payment Note:</strong> {order.payment.sellerNotes}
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
                        : 'Legacy'}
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
                            <span className="font-semibold text-[#0B1F3A]">
                              {ev.stage === 'Processing Paystack Refund' ? 'Processing Online Refund' : ev.stage}
                            </span>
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
