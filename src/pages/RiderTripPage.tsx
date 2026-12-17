import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  MapPin,
  Navigation,
  Phone,
  Play,
  ShieldCheck,
  Square,
  Store,
  Truck,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LiveDeliveryMap } from '../components/LiveDeliveryMap';
import { WhatsAppIcon, buildWhatsAppUrl } from '../components/WhatsAppIcon';

interface RiderTripPageProps {
  initialQuery?: URLSearchParams;
  onNavigate: (path: string) => void;
}

interface RiderTripData {
  orderReference: string;
  sellerBusinessName: string;
  sellerLocationCity: string;
  sellerPhone: string;
  fulfillmentMethod: 'Delivery' | 'Pickup';
  buyerFirstName: string;
  buyerPhone: string;
  deliveryAddress: string;
  deliveryNotes: string;
  orderStatus: string;
  trackingStage: string;
  courierName: string;
  waybillNumber: string;
  riderTrackingActive: boolean;
  riderLat: number | null;
  riderLng: number | null;
  riderHeading: number | null;
  riderSpeedKmh: number | null;
  riderUpdatedAt: string | null;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  hasDeliveryPin: boolean;
  deliveryConfirmedAt: string | null;
}

function calcHeadingDeg(fromLat: number, fromLng: number, toLat: number, toLng: number): number {
  const lat1 = (fromLat * Math.PI) / 180;
  const lat2 = (toLat * Math.PI) / 180;
  const dLng = ((toLng - fromLng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (((Math.atan2(y, x) * 180) / Math.PI) % 360 + 360) % 360;
}

export function RiderTripPage({ initialQuery, onNavigate }: RiderTripPageProps) {
  const token = (initialQuery?.get('token') || '').trim();

  const [trip, setTrip] = useState<RiderTripData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [gpsSharing, setGpsSharing] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [verifyingPin, setVerifyingPin] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const lastPostMsRef = useRef<number>(0);
  const lastCoordRef = useRef<{ lat: number; lng: number } | null>(null);
  const wakeLockRef = useRef<any>(null);

  const loadTrip = useCallback(async () => {
    if (!token) {
      setError('Missing rider trip token. Ask the seller to send a valid Rider GPS link.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<{ trip: RiderTripData }>(
        `/api/marketplace/rider-trip?token=${encodeURIComponent(token)}`
      );
      setTrip(data.trip);
    } catch (err: any) {
      setTrip(null);
      setError(err?.message || 'This rider GPS link is invalid or has already been completed.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadTrip();
  }, [loadTrip]);

  const stopGpsWatcher = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (wakeLockRef.current) {
      try {
        wakeLockRef.current.release?.();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
    setGpsSharing(false);
  }, []);

  useEffect(() => {
    return () => {
      stopGpsWatcher();
    };
  }, [stopGpsWatcher]);

  const pushCoordinates = useCallback(
    async (
      lat: number,
      lng: number,
      heading: number | null,
      speedKmh: number,
      accuracy: number | null,
      isInitialStart: boolean
    ) => {
      try {
        const res = await apiRequest<{
          riderLat: number;
          riderLng: number;
          riderHeading: number;
          riderSpeedKmh: number;
          riderUpdatedAt: string;
          trackingStage: string;
          riderTrackingActive: boolean;
        }>('/api/marketplace/rider-trip/location', {
          method: 'POST',
          body: {
            token,
            action: isInitialStart ? 'start' : 'update',
            lat,
            lng,
            heading,
            speedKmh,
            accuracy,
          },
        });
        setTrip((prev) =>
          prev
            ? {
                ...prev,
                riderTrackingActive: res.riderTrackingActive,
                riderLat: res.riderLat,
                riderLng: res.riderLng,
                riderHeading: res.riderHeading,
                riderSpeedKmh: res.riderSpeedKmh,
                riderUpdatedAt: res.riderUpdatedAt,
                trackingStage: res.trackingStage,
              }
            : prev
        );
      } catch (err: any) {
        setGpsError(err?.message || 'Unable to sync GPS location.');
        if (String(err?.message || '').toLowerCase().includes('already marked')) {
          stopGpsWatcher();
        }
      }
    },
    [token, stopGpsWatcher]
  );

  const handleStartLiveTracking = async () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Your device browser does not support GPS location sharing.');
      return;
    }
    setGpsError('');
    setActionMsg('');
    setGpsSharing(true);
    lastPostMsRef.current = 0;

    try {
      const navAny = navigator as any;
      if (navAny.wakeLock?.request) {
        wakeLockRef.current = await navAny.wakeLock.request('screen');
      }
    } catch {
      // Optional wake lock
    }

    let firstLock = true;
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!firstLock && now - lastPostMsRef.current < 4000) {
          return;
        }
        lastPostMsRef.current = now;

        let computedHeading: number | null =
          typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
            ? pos.coords.heading
            : null;
        if (computedHeading === null && lastCoordRef.current) {
          const moved =
            Math.abs(lat - lastCoordRef.current.lat) + Math.abs(lng - lastCoordRef.current.lng);
          if (moved > 0.00003) {
            computedHeading = calcHeadingDeg(
              lastCoordRef.current.lat,
              lastCoordRef.current.lng,
              lat,
              lng
            );
          }
        }
        lastCoordRef.current = { lat, lng };

        const speedKmh =
          typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0
            ? Number((pos.coords.speed * 3.6).toFixed(1))
            : 0;
        const accuracy =
          typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null;

        const initial = firstLock;
        firstLock = false;
        setActionMsg('Live 3D GPS active — your motorbike is now moving live for the buyer & seller.');
        void pushCoordinates(lat, lng, computedHeading, speedKmh, accuracy, initial);
      },
      (geoErr) => {
        stopGpsWatcher();
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsError('Location permission denied. Enable GPS / Location Services in your browser settings and try again.');
        } else if (geoErr.code === geoErr.TIMEOUT) {
          setGpsError('GPS signal timed out. Step outdoors or check mobile location settings and try again.');
        } else {
          setGpsError(geoErr.message || 'Unable to read GPS coordinates from your phone.');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 15000,
      }
    );
  };

  const handlePauseTracking = async () => {
    stopGpsWatcher();
    setBusyAction(true);
    setActionMsg('');
    try {
      const res = await apiRequest<{ message: string }>('/api/marketplace/rider-trip/location', {
        method: 'POST',
        body: { token, action: 'stop' },
      });
      setActionMsg(res.message);
      setTrip((prev) => (prev ? { ...prev, riderTrackingActive: false } : prev));
    } catch (err: any) {
      setGpsError(err?.message || 'Could not pause GPS sharing.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleMarkDelivered = async () => {
    stopGpsWatcher();
    setBusyAction(true);
    setGpsError('');
    setActionMsg('');
    try {
      const res = await apiRequest<{ message: string; trackingStage: string }>(
        '/api/marketplace/rider-trip/location',
        {
          method: 'POST',
          body: { token, action: 'mark_delivered' },
        }
      );
      setActionMsg(res.message);
      setTrip((prev) =>
        prev
          ? {
              ...prev,
              riderTrackingActive: false,
              trackingStage: res.trackingStage,
            }
          : prev
      );
    } catch (err: any) {
      setGpsError(err?.message || 'Could not update delivery stage.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleVerifyBuyerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setVerifyingPin(true);
    setGpsError('');
    setActionMsg('');
    try {
      const res = await apiRequest<{ message: string; orderStatus: string; trackingStage: string }>(
        '/api/marketplace/rider-trip/verify-pin',
        {
          method: 'POST',
          body: { token, deliveryPin: pinInput.trim() },
        }
      );
      stopGpsWatcher();
      setActionMsg(res.message);
      setPinInput('');
      setTrip((prev) =>
        prev
          ? {
              ...prev,
              riderTrackingActive: false,
              orderStatus: res.orderStatus,
              trackingStage: res.trackingStage,
              deliveryConfirmedAt: new Date().toISOString(),
            }
          : prev
      );
    } catch (err: any) {
      setGpsError(err?.message || 'Handover PIN verification failed.');
    } finally {
      setVerifyingPin(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
          Loading dispatch rider trip...
        </div>
      </div>
    );
  }

  if (error || !trip) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-center space-y-3 shadow-sm">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="font-display text-xl font-bold text-[#0B1F3A]">Dispatch Link Unavailable</h1>
          <p className="text-sm text-slate-600">{error || 'This rider link has expired or completed.'}</p>
          <button
            type="button"
            onClick={() => onNavigate('/track-order')}
            className="min-h-[42px] px-5 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold"
          >
            Go to Order Tracker
          </button>
        </div>
      </div>
    );
  }

  const isFinished = trip.orderStatus === 'Completed' || trip.orderStatus === 'Cancelled';
  const buyerWhatsApp = buildWhatsAppUrl(
    trip.buyerPhone,
    `Hello ${trip.buyerFirstName}, I am your AIDOOMART dispatch rider for order ${trip.orderReference}.`
  );

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-5">
      {/* Header */}
      <div className="bg-[#0B1F3A] text-white rounded-xl p-5 sm:p-6 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#F97316]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-orange-300">
              Dispatch Rider Live GPS
            </span>
          </div>
          <span className="font-mono text-sm font-bold bg-white/10 px-3 py-1 rounded-lg">
            {trip.orderReference}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
          <div className="bg-white/10 rounded-lg p-3 space-y-1">
            <p className="text-slate-300 font-semibold flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-[#F97316]" />
              <span>Pickup Store</span>
            </p>
            <p className="font-bold text-sm text-white">{trip.sellerBusinessName}</p>
            {trip.sellerLocationCity && <p className="text-slate-300">{trip.sellerLocationCity}</p>}
          </div>

          <div className="bg-white/10 rounded-lg p-3 space-y-1">
            <p className="text-slate-300 font-semibold flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-400" />
              <span>Customer Drop-off</span>
            </p>
            <p className="font-bold text-sm text-white">
              {trip.buyerFirstName} · {trip.fulfillmentMethod}
            </p>
            <p className="text-slate-200 break-words">
              {trip.deliveryAddress || trip.sellerLocationCity || 'Customer Location'}
            </p>
            {trip.deliveryNotes && (
              <p className="text-[11px] text-orange-200 break-words">Note: {trip.deliveryNotes}</p>
            )}
          </div>
        </div>

        {trip.buyerPhone && (
          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href={`tel:${trip.buyerPhone}`}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-white text-[#0B1F3A] text-xs font-semibold"
            >
              <Phone className="w-3.5 h-3.5 text-[#F97316]" />
              <span>Call Buyer ({trip.buyerPhone})</span>
            </a>
            {buyerWhatsApp && (
              <a
                href={buyerWhatsApp}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                <WhatsAppIcon className="w-4 h-4" />
                <span>WhatsApp Buyer</span>
              </a>
            )}
          </div>
        )}
      </div>

      {/* Action Messages */}
      {actionMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{actionMsg}</span>
        </div>
      )}
      {gpsError && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{gpsError}</span>
        </div>
      )}

      {/* Primary Rider Controls */}
      {!isFinished && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row gap-3">
            {!gpsSharing ? (
              <button
                type="button"
                onClick={handleStartLiveTracking}
                className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Live 3D Motorbike Tracking</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busyAction}
                onClick={handlePauseTracking}
                className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Pause Live GPS</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyAction || trip.trackingStage === 'Delivered (Awaiting Buyer Confirmation)'}
              onClick={handleMarkDelivered}
              className="min-h-[48px] px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Navigation className="w-4 h-4" />
              <span>
                {trip.trackingStage === 'Delivered (Awaiting Buyer Confirmation)'
                  ? 'Marked Delivered — Awaiting Buyer'
                  : 'Arrived — Mark Delivered'}
              </span>
            </button>
          </div>

          {trip.hasDeliveryPin && (
            <form
              onSubmit={handleVerifyBuyerPin}
              className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-end gap-3 text-xs"
            >
              <div className="flex-1 min-w-0">
                <label className="font-bold text-[#0B1F3A] flex items-center gap-1.5 mb-1">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Complete Immediately with Buyer&apos;s 6-Digit Handover PIN</span>
                </label>
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Enter buyer's 6-digit PIN"
                  className="w-full sm:w-64 px-3.5 py-2.5 border border-slate-300 rounded-lg bg-white font-mono text-base tracking-widest"
                />
              </div>
              <button
                type="submit"
                disabled={verifyingPin}
                className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap"
              >
                {verifyingPin ? 'Verifying...' : 'Verify PIN & Complete'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Live 3D Map */}
      <LiveDeliveryMap
        orderReference={trip.orderReference}
        sellerName={trip.sellerBusinessName}
        sellerCity={trip.sellerLocationCity}
        dropoffLabel={trip.deliveryAddress || trip.sellerLocationCity}
        fulfillmentMethod={trip.fulfillmentMethod}
        orderStatus={trip.orderStatus}
        trackingStage={trip.trackingStage}
        pickupLat={trip.pickupLat}
        pickupLng={trip.pickupLng}
        dropoffLat={trip.dropoffLat}
        dropoffLng={trip.dropoffLng}
        riderTrackingActive={trip.riderTrackingActive}
        riderLat={trip.riderLat}
        riderLng={trip.riderLng}
        riderHeading={trip.riderHeading}
        riderSpeedKmh={trip.riderSpeedKmh}
        riderUpdatedAt={trip.riderUpdatedAt}
        heightClass="h-[340px] sm:h-[420px]"
      />
    </div>
  );
}
