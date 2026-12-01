'use client';

/**
 * Europe network map on a bundled vector basemap (lib/basemap-europe.json, Natural Earth public-domain data;
 * Europe in detail, rest-of-world country borders from world-atlas 50m):
 * sea, countries, regional borders, lakes, rivers, motorways / main roads and city labels, drawn as an SVG layer
 * in its own pane under the network overlays. No tiles or external hosts, so it renders anywhere.
 * Overlays: lanes (width = volume, colour = on-time %), hubs (size = volume, colour = capacity status),
 * and live truck positions that glide between polls.
 * Leaflet is loaded in the browser only (dynamic import) — it touches `window`.
 */
import { useTheme } from '@/components/theme-provider';
import { STATUS_COLOR, num, pct } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';

export type MapHub = {
  hub_id: number;
  hub_code: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  capacity_status: string;
  projected_utilisation: number;
  parcels_30d?: number;
  growth?: number;
  otp?: number;
};
export type MapLane = { lane_id: number; lane_code: string; corridor: string; olat: number; olon: number; dlat: number; dlon: number; parcels_30d: number; otp: number; priority?: string | null };
export type MapTruck = { truck_id: number; plate: string; status: string; lane_code: string; origin_city: string; dest_city: string; lat: number; lon: number; delay_min: number };

const ATTRIBUTION = 'Basemap: <a href="https://www.naturalearthdata.com/">Natural Earth</a>';

type LL = [number, number];
type Basemap = {
  countries: { n: string; i: string; g: LL[][][] }[];
  lakes: LL[][][][];
  rivers: { s: number; g: LL[][] }[];
  roads: { k: 'm' | 's' | 'r'; g: LL[][] }[];
  regions: LL[][];
  cities: { n: string; c: LL; s: number }[];
};
// Network countries get a slightly brighter land fill.
const NETWORK = new Set(['NL', 'BE', 'DE', 'FR', 'IT', 'ES', 'PL', 'CZ', 'AT', 'LU']);
const PALETTE = {
  light: { sea: '#d3e0ea', land: '#f7f7f4', landNet: '#ffffff', border: '#aeb8c3', region: '#e3e6e9', water: '#b0c9dc', road: '#e4e0d8', secondary: '#d8cdb3', motorway: '#e3a75a', casing: '#c98a3c', label: '#334155', halo: '#ffffff' },
  dark: { sea: '#061222', land: '#0e1e33', landNet: '#11253f', border: '#2b4466', region: '#16294a', water: '#1b3a5c', road: '#172b45', secondary: '#24395a', motorway: '#8a6a3c', casing: '#5c4728', label: '#a9b8cc', halo: '#061222' },
};
const flip = (l: LL[]) => l.map(([x, y]) => [y, x] as LL);

const css = (v: string) => (typeof window === 'undefined' ? '#888' : getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#888');
const statusHex = (s: string) => css((STATUS_COLOR[s] ?? 'var(--chart-5)').replace(/^var\((.*)\)$/, '$1'));
const otpHex = (o: number) => (o >= 0.935 ? css('--chart-1') : o >= 0.92 ? css('--chart-4') : css('--risk'));

// Offset a lane slightly to the right of its direction so A→B and B→A don't overlap.
function offsetLine(a: [number, number], b: [number, number], k = 0.06): [number, number][] {
  const dx = b[1] - a[1], dy = b[0] - a[0];
  const len = Math.hypot(dx, dy) || 1;
  const ox = (dy / len) * k, oy = (-dx / len) * k;
  return [[a[0] + oy, a[1] + ox], [b[0] + oy, b[1] + ox]];
}

export function EuropeMap({
  hubs,
  lanes,
  trucks,
  height = 460,
  onHubClick,
  selectedHub,
}: {
  hubs: MapHub[];
  lanes: MapLane[];
  trucks?: MapTruck[];
  height?: number;
  onHubClick?: (hubId: number) => void;
  selectedHub?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const LRef = useRef<typeof Leaflet | null>(null);
  const baseRef = useRef<Leaflet.LayerGroup | null>(null);
  const overlay = useRef<Leaflet.LayerGroup | null>(null);
  const truckLayer = useRef<Leaflet.LayerGroup | null>(null);
  const truckMarkers = useRef<Map<number, Leaflet.CircleMarker>>(new Map());
  const [ready, setReady] = useState(false);
  const [tileError, setTileError] = useState(false);
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = L;
      const map = L.map(el.current, { zoomControl: true, scrollWheelZoom: false, attributionControl: true, preferCanvas: true, minZoom: 2, maxBounds: [[-75, -200], [85, 200]], worldCopyJump: false });
      map.fitBounds([[39.6, -5.5], [54.8, 22.5]], { padding: [10, 10] });
      overlay.current = L.layerGroup().addTo(map);
      truckLayer.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setReady(true);
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      truckMarkers.current.clear();
    };
  }, []);

  // Vector basemap (SVG renderer in its own pane), restyled when the theme changes.
  useEffect(() => {
    const L = LRef.current, map = mapRef.current;
    if (!ready || !L || !map) return;
    let cancelled = false;
    (async () => {
      const data = (await import('@/lib/basemap-europe.json')).default as unknown as Basemap;
      if (cancelled) return;
      baseRef.current?.remove();
      const c = PALETTE[dark ? 'dark' : 'light'];
      if (!map.getPane('basemap')) {
        map.createPane('basemap').style.zIndex = '250';
        map.createPane('baselabels').style.zIndex = '350';
        map.getPane('baselabels')!.style.pointerEvents = 'none';
      }
      el.current!.style.background = c.sea;
      const r = L.svg({ pane: 'basemap', padding: 0.5 });
      const o = { renderer: r, pane: 'basemap', interactive: false, smoothFactor: 1.2 };
      const g = L.layerGroup();
      for (const f of data.countries) {
        g.addLayer(L.polygon(f.g.map((poly) => poly.map(flip)), { ...o, color: c.border, weight: 0.8, fillColor: NETWORK.has(f.i) ? c.landNet : c.land, fillOpacity: 1 }));
      }
      g.addLayer(L.polyline(data.regions.map(flip), { ...o, color: c.region, weight: 0.6, dashArray: '2 3' }));
      for (const f of data.lakes) g.addLayer(L.polygon(f.map((poly) => poly.map(flip)), { ...o, stroke: false, fillColor: c.sea, fillOpacity: 1 }));
      g.addLayer(L.polyline(data.rivers.flatMap((f) => f.g.map(flip)), { ...o, color: c.water, weight: 0.9 }));
      const roads = (k: string) => data.roads.filter((f) => f.k === k).flatMap((f) => f.g.map(flip));
      g.addLayer(L.polyline(roads('r'), { ...o, color: c.road, weight: 0.7 }));
      g.addLayer(L.polyline(roads('s'), { ...o, color: c.secondary, weight: 1 }));
      const mw = roads('m');
      g.addLayer(L.polyline(mw, { ...o, color: c.casing, weight: 2.6, opacity: 0.6 }));
      g.addLayer(L.polyline(mw, { ...o, color: c.motorway, weight: 1.6 }));
      for (const ct of data.cities) {
        const icon = L.divIcon({
          className: '',
          html: `<span class="city-label${ct.s > 3 ? ' city-minor' : ''}" style="color:${c.label};--halo:${c.halo}"><i style="background:${c.label}"></i>${ct.n}</span>`,
          iconSize: [0, 0],
        });
        g.addLayer(L.marker([ct.c[1], ct.c[0]], { icon, pane: 'baselabels', interactive: false, keyboard: false }));
      }
      g.addTo(map);
      map.attributionControl.addAttribution(ATTRIBUTION);
      baseRef.current = g;
      const z = () => el.current?.classList.toggle('zoom-out', map.getZoom() < 6);
      z();
      map.on('zoomend', z);
    })().catch((e) => {
      console.error('basemap failed', e);
      setTileError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, dark]);

  // Lanes + hubs.
  useEffect(() => {
    const L = LRef.current, layer = overlay.current;
    if (!ready || !L || !layer) return;
    layer.clearLayers();
    const maxLane = Math.max(1, ...lanes.map((l) => l.parcels_30d));
    for (const l of lanes) {
      const line = L.polyline(offsetLine([l.olat, l.olon], [l.dlat, l.dlon]), {
        color: otpHex(l.otp),
        weight: 1.5 + (l.parcels_30d / maxLane) * 5,
        opacity: 0.8,
        dashArray: l.priority === 'URGENT' ? '6 6' : undefined,
      });
      line.bindTooltip(
        `<b>${l.lane_code}</b> · ${t(l.corridor)}<br/>${t('Parcels 30d')}: ${num(l.parcels_30d)}<br/>${t('On-time')}: ${pct(l.otp)}${l.priority ? `<br/>${t('Linehaul plan')}: ${t(l.priority)}` : ''}`,
        { sticky: true },
      );
      layer.addLayer(line);
    }
    const maxHub = Math.max(1, ...hubs.map((h) => h.parcels_30d ?? 1));
    for (const h of hubs) {
      const r = 7 + Math.sqrt((h.parcels_30d ?? maxHub / 2) / maxHub) * 11;
      const c = statusHex(h.capacity_status);
      const m = L.circleMarker([h.lat, h.lon], {
        radius: r,
        color: selectedHub === h.hub_id ? css('--signal') : '#ffffff',
        weight: selectedHub === h.hub_id ? 4 : 2,
        fillColor: c,
        fillOpacity: 0.9,
      });
      m.bindTooltip(`${h.hub_code}`, { permanent: true, direction: 'right', offset: [r, 0], className: 'hub-label' });
      m.bindPopup(
        `<div style="min-width:180px"><b>${h.city}</b> (${h.country}) · ${h.hub_code}<br/>${t('Status')}: <b style="color:${c}">${t(h.capacity_status)}</b><br/>` +
          `${t('Projected utilisation')}: ${pct(h.projected_utilisation)}` +
          (h.parcels_30d != null ? `<br/>${t('Parcels 30d')}: ${num(h.parcels_30d)}` : '') +
          (h.growth != null ? `<br/>${t('vs prior 30 days')}: ${pct(h.growth, 1, true)}` : '') +
          (h.otp != null ? `<br/>${t('On-time')}: ${pct(h.otp)}` : '') +
          '</div>',
      );
      if (onHubClick) m.on('click', () => onHubClick(h.hub_id));
      layer.addLayer(m);
    }
  }, [ready, hubs, lanes, selectedHub, onHubClick, dark]);

  // Trucks: reuse markers so they glide to the new position.
  useEffect(() => {
    const L = LRef.current, layer = truckLayer.current;
    if (!ready || !L || !layer || !trucks) return;
    const seen = new Set<number>();
    for (const tk of trucks) {
      seen.add(tk.truck_id);
      const color = tk.status === 'Delayed' ? css('--risk') : tk.status === 'En route' ? css('--signal') : css('--chart-5');
      let m = truckMarkers.current.get(tk.truck_id);
      if (!m) {
        m = L.circleMarker([tk.lat, tk.lon], { radius: 3.2, weight: 1, color: '#0b1f3a', fillColor: color, fillOpacity: 1, className: 'truck-dot' });
        layer.addLayer(m);
        truckMarkers.current.set(tk.truck_id, m);
      } else {
        m.setLatLng([tk.lat, tk.lon]);
        m.setStyle({ fillColor: color });
      }
      m.bindTooltip(`${tk.plate} · ${tk.lane_code}<br/>${tk.origin_city} → ${tk.dest_city}<br/>${t(tk.status)}${tk.delay_min ? ` · +${tk.delay_min} min` : ''}`);
    }
    for (const [id, m] of truckMarkers.current) {
      if (!seen.has(id)) {
        layer.removeLayer(m);
        truckMarkers.current.delete(id);
      }
    }
  }, [ready, trucks, dark]);

  return (
    <div className="relative">
      <div ref={el} style={{ height }} className="w-full overflow-hidden rounded-xl border" role="region" aria-label={t('European network map')} />
      {tileError && (
        <p className="absolute bottom-2 left-2 z-[500] rounded bg-card/90 px-2 py-1 text-[11px] text-muted-foreground">
          {t('Basemap could not load — overlays still shown.')}
        </p>
      )}
    </div>
  );
}

export function MapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      {['Overloaded', 'Critical', 'Watch', 'Healthy', 'Underused'].map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLOR[s] }} />
          {t(s)}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 bg-[var(--chart-1)]" />{t('On-time ≥ 93.5%')}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 bg-[var(--risk)]" />{t('On-time < 92%')}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[var(--signal)]" />{t('Truck en route')}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[var(--risk)]" />{t('Delayed')}</span>
    </div>
  );
}
