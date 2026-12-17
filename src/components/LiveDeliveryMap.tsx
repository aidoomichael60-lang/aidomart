import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Compass, LocateFixed, MapPin, Navigation, Route as RouteIcon, Store } from 'lucide-react';
import { apiRequest } from '../lib/api';

export interface LiveDeliveryMapProps {
  orderReference: string;
  sellerName: string;
  sellerCity?: string;
  dropoffLabel?: string;
  fulfillmentMethod?: 'Delivery' | 'Pickup';
  orderStatus: string;
  trackingStage?: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  riderTrackingActive?: boolean;
  riderLat?: number | null;
  riderLng?: number | null;
  riderHeading?: number | null;
  riderSpeedKmh?: number | null;
  riderUpdatedAt?: string | null;
  heightClass?: string;
}

const OPENFREEMAP_3D_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

const OSM_RASTER_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function computeBearingDeg(fromLat: number, fromLng: number, toLat: number, toLng: number): number {
  const lat1 = (fromLat * Math.PI) / 180;
  const lat2 = (toLat * Math.PI) / 180;
  const dLng = ((toLng - fromLng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

function createPinElement(kind: 'pickup' | 'dropoff', title: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.title = title;
  wrap.style.display = 'flex';
  wrap.style.flexDirection = 'column';
  wrap.style.alignItems = 'center';
  wrap.style.pointerEvents = 'auto';

  const pill = document.createElement('div');
  pill.style.background = kind === 'pickup' ? '#0B1F3A' : '#059669';
  pill.style.color = '#ffffff';
  pill.style.fontSize = '10px';
  pill.style.fontWeight = '700';
  pill.style.padding = '3px 7px';
  pill.style.borderRadius = '6px';
  pill.style.boxShadow = '0 4px 12px rgba(15, 23, 42, 0.25)';
  pill.style.border = '1.5px solid #ffffff';
  pill.style.whiteSpace = 'nowrap';
  pill.style.marginBottom = '3px';
  pill.textContent = kind === 'pickup' ? 'Store Pickup' : 'Drop-off';

  const dot = document.createElement('div');
  dot.style.width = '14px';
  dot.style.height = '14px';
  dot.style.borderRadius = '9999px';
  dot.style.background = kind === 'pickup' ? '#F97316' : '#10B981';
  dot.style.border = '3px solid #ffffff';
  dot.style.boxShadow = '0 3px 8px rgba(0,0,0,0.35)';

  wrap.appendChild(pill);
  wrap.appendChild(dot);
  return wrap;
}

function createMotorbikeElement(): { root: HTMLElement; rotator: HTMLElement; pulseRing: HTMLElement } {
  const root = document.createElement('div');
  root.style.width = '64px';
  root.style.height = '64px';
  root.style.display = 'flex';
  root.style.alignItems = 'center';
  root.style.justifyContent = 'center';
  root.style.position = 'relative';
  root.style.pointerEvents = 'none';

  const pulseRing = document.createElement('div');
  pulseRing.style.position = 'absolute';
  pulseRing.style.width = '54px';
  pulseRing.style.height = '54px';
  pulseRing.style.borderRadius = '9999px';
  pulseRing.style.background = 'rgba(249, 115, 22, 0.18)';
  pulseRing.style.border = '2px solid rgba(249, 115, 22, 0.55)';
  pulseRing.className = 'animate-ping';
  pulseRing.style.animationDuration = '2.2s';
  pulseRing.style.display = 'none';

  const rotator = document.createElement('div');
  rotator.style.width = '56px';
  rotator.style.height = '56px';
  rotator.style.transition = 'transform 0.35s ease-out';
  rotator.style.filter = 'drop-shadow(0 8px 10px rgba(11, 31, 58, 0.42))';

  // Sleek 3D-shaded top-perspective dispatch scooter/motorbike pointing NORTH (0 deg)
  rotator.innerHTML = `
    <svg viewBox="0 0 64 64" width="56" height="56" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bikeBeam" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="#F97316" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#FDE047" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="cargoBox" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FB923C"/>
          <stop offset="100%" stop-color="#EA580C"/>
        </linearGradient>
      </defs>
      <!-- Headlight beam -->
      <path d="M24 14 L15 2 L49 2 L40 14 Z" fill="url(#bikeBeam)" />
      <!-- Ground contact shadow -->
      <ellipse cx="32" cy="36" rx="11" ry="20" fill="rgba(15,23,42,0.22)" />
      <!-- Front & Rear Tires -->
      <rect x="29" y="10" width="6" height="12" rx="3" fill="#0F172A" />
      <rect x="28.5" y="42" width="7" height="12" rx="3.5" fill="#0F172A" />
      <!-- Handlebars -->
      <path d="M20 22 Q32 18 44 22" stroke="#1E293B" stroke-width="3.2" stroke-linecap="round" fill="none" />
      <circle cx="20" cy="22" r="2.2" fill="#F97316" />
      <circle cx="44" cy="22" r="2.2" fill="#F97316" />
      <!-- Bike Front Fairing & Headlight -->
      <path d="M26 17 Q32 12 38 17 L37 26 L27 26 Z" fill="#0B1F3A" stroke="#FFFFFF" stroke-width="1.2" />
      <ellipse cx="32" cy="14.5" rx="3" ry="1.8" fill="#FEF08A" />
      <!-- Rider Shoulders & Arms -->
      <path d="M23 29 Q32 23 41 29 L39 36 L25 36 Z" fill="#1E3A5F" stroke="#FFFFFF" stroke-width="1" />
      <!-- Rider 3D Helmet -->
      <circle cx="32" cy="28" r="6.5" fill="#FFFFFF" stroke="#0B1F3A" stroke-width="1.5" />
      <path d="M27.5 25.5 Q32 23 36.5 25.5" stroke="#F97316" stroke-width="2.2" fill="none" stroke-linecap="round" />
      <!-- Thermal Delivery Cargo Box (3D perspective) -->
      <rect x="23" y="36" width="18" height="14" rx="3.5" fill="url(#cargoBox)" stroke="#FFFFFF" stroke-width="1.4" />
      <rect x="25.5" y="38.5" width="13" height="3" rx="1.5" fill="rgba(255,255,255,0.45)" />
      <text x="32" y="47" text-anchor="middle" font-size="6.5" font-weight="800" fill="#FFFFFF" font-family="sans-serif">AM</text>
      <!-- Rear Tail Light -->
      <rect x="29" y="50" width="6" height="2" rx="1" fill="#EF4444" />
    </svg>
  `;

  root.appendChild(pulseRing);
  root.appendChild(rotator);
  return { root, rotator, pulseRing };
}

export function LiveDeliveryMap({
  orderReference,
  sellerName,
  sellerCity,
  dropoffLabel,
  fulfillmentMethod = 'Delivery',
  orderStatus,
  trackingStage,
  pickupLat,
  pickupLng,
  dropoffLat,
  dropoffLng,
  riderTrackingActive = false,
  riderLat,
  riderLng,
  riderHeading,
  riderSpeedKmh,
  riderUpdatedAt,
  heightClass = 'h-[320px] sm:h-[400px]',
}: LiveDeliveryMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pickupMarkerRef = useRef<maplibregl.Marker | null>(null);
  const dropoffMarkerRef = useRef<maplibregl.Marker | null>(null);
  const bikeMarkerRef = useRef<maplibregl.Marker | null>(null);
  const bikeVisualRef = useRef<{ root: HTMLElement; rotator: HTMLElement; pulseRing: HTMLElement } | null>(null);
  const bikeAnimPosRef = useRef<{ lat: number; lng: number; heading: number } | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const fallbackAppliedRef = useRef(false);

  const [is3D, setIs3D] = useState(true);
  const [followRider, setFollowRider] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const [routeCoords, setRouteCoords] = useState<[number, number][]>([]);
  const [routeMeta, setRouteMeta] = useState<{ distanceKm: number; durationMinutes: number; source: string } | null>(
    null
  );

  const safePickup = useMemo(
    () => ({
      lat: typeof pickupLat === 'number' && Number.isFinite(pickupLat) ? pickupLat : 5.56,
      lng: typeof pickupLng === 'number' && Number.isFinite(pickupLng) ? pickupLng : -0.1869,
    }),
    [pickupLat, pickupLng]
  );

  const safeDropoff = useMemo(
    () => ({
      lat: typeof dropoffLat === 'number' && Number.isFinite(dropoffLat) ? dropoffLat : 5.6358,
      lng: typeof dropoffLng === 'number' && Number.isFinite(dropoffLng) ? dropoffLng : -0.1566,
    }),
    [dropoffLat, dropoffLng]
  );

  const hasLiveRiderCoords =
    typeof riderLat === 'number' &&
    Number.isFinite(riderLat) &&
    typeof riderLng === 'number' &&
    Number.isFinite(riderLng);

  const currentBikeTarget = useMemo(() => {
    if (hasLiveRiderCoords) {
      return {
        lat: riderLat as number,
        lng: riderLng as number,
      };
    }
    if (orderStatus === 'Completed') {
      return safeDropoff;
    }
    return safePickup;
  }, [hasLiveRiderCoords, riderLat, riderLng, orderStatus, safeDropoff, safePickup]);

  const applyRouteLayerToMap = useCallback((map: maplibregl.Map, coords: [number, number][]) => {
    if (!coords || coords.length < 2) return;
    const geojson = {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: {
            type: 'LineString' as const,
            coordinates: coords,
          },
        },
      ],
    };

    const existingSource = map.getSource('delivery-route') as maplibregl.GeoJSONSource | undefined;
    if (existingSource) {
      existingSource.setData(geojson);
      return;
    }

    try {
      map.addSource('delivery-route', {
        type: 'geojson',
        data: geojson,
      });

      map.addLayer({
        id: 'delivery-route-casing',
        type: 'line',
        source: 'delivery-route',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#0B1F3A',
          'line-width': 8,
          'line-opacity': 0.25,
        },
      });

      map.addLayer({
        id: 'delivery-route-line',
        type: 'line',
        source: 'delivery-route',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#F97316',
          'line-width': 4.5,
          'line-opacity': 0.95,
        },
      });
    } catch {
      // Ignore transient style-not-ready errors; styledata event re-attaches cleanly
    }
  }, []);

  // Initialize MapLibre 3D Map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    fallbackAppliedRef.current = false;
    const map = new maplibregl.Map({
      container: el,
      style: OPENFREEMAP_3D_STYLE,
      center: [safePickup.lng, safePickup.lat],
      zoom: 13.4,
      pitch: 56,
      bearing: -16,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true, showZoom: true }), 'bottom-right');

    map.on('error', () => {
      if (!fallbackAppliedRef.current && !map.isStyleLoaded()) {
        fallbackAppliedRef.current = true;
        try {
          map.setStyle(OSM_RASTER_FALLBACK_STYLE);
        } catch {
          // ignore
        }
      }
    });

    map.on('load', () => {
      setMapReady(true);
    });

    map.on('styledata', () => {
      setMapReady(true);
      if (routeCoords.length >= 2) {
        applyRouteLayerToMap(map, routeCoords);
      }
    });

    // Create markers
    const pickupMarker = new maplibregl.Marker({
      element: createPinElement('pickup', `Seller: ${sellerName}`),
      anchor: 'bottom',
    })
      .setLngLat([safePickup.lng, safePickup.lat])
      .addTo(map);

    const dropoffMarker = new maplibregl.Marker({
      element: createPinElement('dropoff', dropoffLabel || 'Delivery Area'),
      anchor: 'bottom',
    })
      .setLngLat([safeDropoff.lng, safeDropoff.lat])
      .addTo(map);

    const bikeVisual = createMotorbikeElement();
    const bikeMarker = new maplibregl.Marker({
      element: bikeVisual.root,
      anchor: 'center',
    })
      .setLngLat([currentBikeTarget.lng, currentBikeTarget.lat])
      .addTo(map);

    const initialBearing = computeBearingDeg(
      currentBikeTarget.lat,
      currentBikeTarget.lng,
      safeDropoff.lat,
      safeDropoff.lng
    );
    bikeVisual.rotator.style.transform = `rotate(${initialBearing}deg)`;
    bikeAnimPosRef.current = {
      lat: currentBikeTarget.lat,
      lng: currentBikeTarget.lng,
      heading: initialBearing,
    };

    mapRef.current = map;
    pickupMarkerRef.current = pickupMarker;
    dropoffMarkerRef.current = dropoffMarker;
    bikeMarkerRef.current = bikeMarker;
    bikeVisualRef.current = bikeVisual;

    // Fit initial route bounds cleanly
    const bounds = new maplibregl.LngLatBounds()
      .extend([safePickup.lng, safePickup.lat])
      .extend([safeDropoff.lng, safeDropoff.lat]);
    map.fitBounds(bounds, {
      padding: { top: 68, bottom: 72, left: 48, right: 48 },
      maxZoom: 15,
      pitch: 56,
      duration: 600,
    });

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
      pickupMarker.remove();
      dropoffMarker.remove();
      bikeMarker.remove();
      map.remove();
      mapRef.current = null;
      pickupMarkerRef.current = null;
      dropoffMarkerRef.current = null;
      bikeMarkerRef.current = null;
      bikeVisualRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update pickup/dropoff markers if order coordinates refine
  useEffect(() => {
    pickupMarkerRef.current?.setLngLat([safePickup.lng, safePickup.lat]);
    dropoffMarkerRef.current?.setLngLat([safeDropoff.lng, safeDropoff.lat]);
  }, [safePickup.lat, safePickup.lng, safeDropoff.lat, safeDropoff.lng]);

  // Fetch driving route from backend OSRM proxy (from rider if live, else from store pickup)
  useEffect(() => {
    let active = true;
    const originLat = hasLiveRiderCoords ? (riderLat as number) : safePickup.lat;
    const originLng = hasLiveRiderCoords ? (riderLng as number) : safePickup.lng;

    const params = new URLSearchParams({
      fromLat: originLat.toFixed(5),
      fromLng: originLng.toFixed(5),
      toLat: safeDropoff.lat.toFixed(5),
      toLng: safeDropoff.lng.toFixed(5),
    });

    apiRequest<{
      route: {
        coordinates: [number, number][];
        distanceKm: number;
        durationMinutes: number;
        source: string;
      };
    }>(`/api/marketplace/route?${params.toString()}`)
      .then((res) => {
        if (!active || !res.route?.coordinates) return;
        setRouteCoords(res.route.coordinates);
        setRouteMeta({
          distanceKm: res.route.distanceKm,
          durationMinutes: res.route.durationMinutes,
          source: res.route.source,
        });
      })
      .catch(() => {
        if (!active) return;
        setRouteCoords([
          [originLng, originLat],
          [safeDropoff.lng, safeDropoff.lat],
        ]);
      });

    return () => {
      active = false;
    };
  }, [
    hasLiveRiderCoords,
    riderLat,
    riderLng,
    safePickup.lat,
    safePickup.lng,
    safeDropoff.lat,
    safeDropoff.lng,
  ]);

  // Apply route GeoJSON onto map whenever routeCoords or mapReady updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || routeCoords.length < 2) return;
    applyRouteLayerToMap(map, routeCoords);
  }, [mapReady, routeCoords, applyRouteLayerToMap]);

  // Smoothly animate 3D motorbike marker & heading between GPS updates
  useEffect(() => {
    const marker = bikeMarkerRef.current;
    const visual = bikeVisualRef.current;
    const map = mapRef.current;
    if (!marker || !visual) return;

    visual.pulseRing.style.display = riderTrackingActive ? 'block' : 'none';

    const start = bikeAnimPosRef.current || {
      lat: currentBikeTarget.lat,
      lng: currentBikeTarget.lng,
      heading: computeBearingDeg(
        currentBikeTarget.lat,
        currentBikeTarget.lng,
        safeDropoff.lat,
        safeDropoff.lng
      ),
    };

    const movedDistance =
      Math.abs(currentBikeTarget.lat - start.lat) + Math.abs(currentBikeTarget.lng - start.lng);
    const targetHeading =
      typeof riderHeading === 'number' && Number.isFinite(riderHeading)
        ? riderHeading
        : movedDistance > 0.00004
          ? computeBearingDeg(start.lat, start.lng, currentBikeTarget.lat, currentBikeTarget.lng)
          : computeBearingDeg(
              currentBikeTarget.lat,
              currentBikeTarget.lng,
              safeDropoff.lat,
              safeDropoff.lng
            );

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }

    const durationMs = movedDistance > 0.00002 ? 1200 : 150;
    const t0 = performance.now();

    const step = (now: number) => {
      const rawT = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - rawT, 3);
      const lat = start.lat + (currentBikeTarget.lat - start.lat) * eased;
      const lng = start.lng + (currentBikeTarget.lng - start.lng) * eased;

      // Shortest angular turn
      let deltaAngle = ((targetHeading - start.heading + 540) % 360) - 180;
      const heading = ((start.heading + deltaAngle * eased) % 360 + 360) % 360;

      marker.setLngLat([lng, lat]);
      visual.rotator.style.transform = `rotate(${heading.toFixed(1)}deg)`;
      bikeAnimPosRef.current = { lat, lng, heading };

      if (rawT < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      }
    };

    animFrameRef.current = requestAnimationFrame(step);

    if (map && riderTrackingActive && hasLiveRiderCoords && followRider) {
      map.easeTo({
        center: [currentBikeTarget.lng, currentBikeTarget.lat],
        zoom: Math.max(map.getZoom(), 15),
        pitch: is3D ? 58 : 0,
        duration: 1100,
      });
    }
  }, [
    currentBikeTarget.lat,
    currentBikeTarget.lng,
    riderHeading,
    riderTrackingActive,
    hasLiveRiderCoords,
    followRider,
    is3D,
    safeDropoff.lat,
    safeDropoff.lng,
  ]);

  const handleToggle3D = () => {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({
      pitch: next ? 56 : 0,
      bearing: next ? -16 : 0,
      duration: 500,
    });
  };

  const handleFitRoute = () => {
    const map = mapRef.current;
    if (!map) return;
    setFollowRider(false);
    const bounds = new maplibregl.LngLatBounds()
      .extend([safePickup.lng, safePickup.lat])
      .extend([safeDropoff.lng, safeDropoff.lat]);
    if (hasLiveRiderCoords) {
      bounds.extend([riderLng as number, riderLat as number]);
    }
    map.fitBounds(bounds, {
      padding: { top: 68, bottom: 72, left: 48, right: 48 },
      maxZoom: 15.5,
      pitch: is3D ? 56 : 0,
      duration: 650,
    });
  };

  const handleCenterOnRider = () => {
    const map = mapRef.current;
    if (!map) return;
    setFollowRider(true);
    map.flyTo({
      center: [currentBikeTarget.lng, currentBikeTarget.lat],
      zoom: 15.5,
      pitch: is3D ? 58 : 0,
      duration: 700,
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden bg-white shadow-sm">
      {/* Top Status & Control Strip */}
      <div className="px-3.5 sm:px-4 py-2.5 bg-[#0B1F3A] text-white flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              riderTrackingActive
                ? 'bg-emerald-400 animate-pulse'
                : orderStatus === 'Completed'
                  ? 'bg-emerald-400'
                  : 'bg-[#F97316]'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold truncate">
              {riderTrackingActive
                ? `Live 3D Rider Tracking · ${orderReference}`
                : orderStatus === 'Completed'
                  ? `Delivered Route · ${orderReference}`
                  : `3D Delivery Route · ${orderReference}`}
            </p>
            <p className="text-[11px] text-slate-300 truncate">
              {riderTrackingActive && riderUpdatedAt
                ? `GPS updated ${new Date(riderUpdatedAt).toLocaleTimeString()}${
                    typeof riderSpeedKmh === 'number' && riderSpeedKmh > 0
                      ? ` · ${riderSpeedKmh} km/h`
                      : ''
                  }`
                : fulfillmentMethod === 'Pickup'
                  ? 'Store pickup order — route shown from pickup location'
                  : 'Live motorbike movement activates when dispatch rider starts GPS'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggle3D}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors ${
              is3D
                ? 'bg-[#F97316] border-[#F97316] text-white'
                : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{is3D ? '3D View' : '2D Top'}</span>
          </button>

          <button
            type="button"
            onClick={handleCenterOnRider}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors ${
              followRider && riderTrackingActive
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
            }`}
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>Follow Bike</span>
          </button>

          <button
            type="button"
            onClick={handleFitRoute}
            className="min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border bg-white/10 border-white/20 text-white hover:bg-white/20 transition-colors"
          >
            <RouteIcon className="w-3.5 h-3.5" />
            <span>Full Route</span>
          </button>
        </div>
      </div>

      {/* 3D Interactive Map Canvas */}
      <div className={`relative w-full ${heightClass} bg-slate-100`}>
        <div ref={containerRef} className="w-full h-full" />

        {/* Subtle Map HUD Badge */}
        {routeMeta && (
          <div className="pointer-events-none absolute top-3 left-3 z-10 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-lg px-3 py-2 shadow-md text-xs max-w-[calc(100%-24px)]">
            <div className="flex items-center gap-2 font-bold text-[#0B1F3A]">
              <Navigation className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
              <span className="tabular-nums">
                {routeMeta.distanceKm} km · Est. {routeMeta.durationMinutes} min ride
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5 truncate">
              Stage: <strong className="text-[#0B1F3A]">{trackingStage || orderStatus}</strong>
            </p>
          </div>
        )}
      </div>

      {/* Bottom Route Summary Bar */}
      <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Store className="w-4 h-4 text-[#F97316] shrink-0" />
          <span className="text-slate-600 truncate">
            <strong>Pickup:</strong> {sellerName}
            {sellerCity ? ` (${sellerCity})` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2 min-w-0 sm:justify-end">
          <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="text-slate-600 truncate">
            <strong>Destination:</strong> {dropoffLabel || (fulfillmentMethod === 'Pickup' ? 'Seller Storefront' : 'Delivery Area')}
          </span>
        </div>
      </div>
    </div>
  );
}
