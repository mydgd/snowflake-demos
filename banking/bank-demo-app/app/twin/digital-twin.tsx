'use client';

import { Failed, Hero, Loading, Page, Panel, Select, money, num, pct, regionOptions, useApi } from '@/components/kit';
import { LIVE_INTERVAL_MS, useLive } from '@/components/live-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Banknote, CheckCircle2, Radio, ShieldAlert, Truck } from 'lucide-react';
import { DISTRICTS, DISTRICT_BORDERS, MAP_H, MAP_W, NEIGHBOUR_PATHS, PROVINCES, PROVINCE_BORDERS, TURKEY_PATH, projX, projY } from '@/lib/turkey-map';
import { useEffect, useMemo, useRef, useState } from 'react';

type Atm = {
  atm_id: number;
  atm_code: string;
  location_type: string;
  branch_id: number;
  branch_name: string;
  city: string;
  region: string;
  lat: number;
  lon: number;
  cash_capacity_try: number;
  current_cash_try: number;
  on_order_cash_try: number;
  cash_fill_pct: number;
  days_of_cash: number;
  cash_status: string;
  avg_daily_withdrawal_try: number;
  updated: string;
  forecast_daily_cash_try: number | null;
  days_until_cash_out: number | null;
  priority: string | null;
  recommended_order_try: number | null;
  cit_provider: string | null;
  wd_30m: number;
  n_30m: number;
  ordered: boolean;
};
type MapData = {
  atms: Atm[];
  branches: { branch_id: number; branch_name: string; city: string; region: string; lat: number; lon: number; branch_format: string }[];
  recent: { ts: string; atm_id: number; atm_code: string; city: string; location_type: string; amount_try: number; is_flagged: boolean }[];
};

type SortKey = 'atm' | 'branch' | 'status' | 'cash' | 'fill' | 'fcst' | 'doc' | 'wd' | 'plan';
const COLS: { k: SortKey; label: string; num?: boolean }[] = [
  { k: 'atm', label: 'ATM' },
  { k: 'branch', label: 'Branch' },
  { k: 'status', label: 'Status' },
  { k: 'cash', label: 'Cash now', num: true },
  { k: 'fill', label: 'Fill', num: true },
  { k: 'fcst', label: 'Fcst / day', num: true },
  { k: 'doc', label: 'Days of cash', num: true },
  { k: 'wd', label: 'Last 30 min', num: true },
  { k: 'plan', label: 'Plan' },
];
const STATUS_ORDER = ['Cash Out', 'Critical', 'Reorder', 'Healthy', 'Idle Cash'];
const STATUS_COLOR: Record<string, string> = {
  'Cash Out': 'var(--chart-3)',
  Critical: 'var(--chart-4)',
  Reorder: 'var(--chart-5)',
  Healthy: 'var(--chart-1)',
  'Idle Cash': 'var(--chart-2)',
};
// Live status from the fill level, so indicators react as the stream draws cash down.
function liveStatus(a: Atm) {
  if (a.current_cash_try < a.avg_daily_withdrawal_try * 0.2) return 'Cash Out';
  return a.cash_status === 'Cash Out' ? 'Critical' : a.cash_status;
}

// Map geometry: real borders of Türkiye and its neighbours (lib/turkey-map.ts).
const W = MAP_W;
const H = MAP_H;

type Group = { key: string; label: string; ox: number; oy: number; x: number; y: number; w: number; h: number; bw: number; cols: number; atms: Atm[] };

/** Branch city → province plate code (PROVINCES / DISTRICTS are keyed by plate code). */
const CITY_CODE: Record<string, number> = { Istanbul: 34, Bursa: 16, Kocaeli: 41, Ankara: 6, Konya: 42, Eskisehir: 26, Izmir: 35, Denizli: 20, Antalya: 7, Adana: 1, Mersin: 33, Trabzon: 61, Samsun: 55 };

// Below this view scale (≈ 1° of longitude across the map) ATMs are drawn at their real coordinates.
const EXACT_Z = 0.035;
const MIN_VIEW_W = 4; // max zoom: ~0.1° across
const CELL = 19; // on-screen size of one ATM cell
const LABEL = 15;

/**
 * One block per city (whole-country view) or per branch (region view), holding its ATMs in a grid.
 * Blocks start at the true location and are pushed apart as rectangles so nothing overlaps.
 */
function layoutGroups(atms: Atm[], branches: MapData['branches'], byBranch: boolean, s: number): Group[] {
  const map = new Map<string, Group>();
  for (const a of atms) {
    const b = branches.find((x) => x.branch_id === a.branch_id)!;
    const key = byBranch ? String(b.branch_id) : b.city;
    if (!map.has(key)) map.set(key, { key, label: byBranch ? b.branch_name.replace('Snow Bank ', '') : b.city, ox: 0, oy: 0, x: 0, y: 0, w: 0, h: 0, bw: 0, cols: 0, atms: [] });
    map.get(key)!.atms.push(a);
  }
  const groups = [...map.values()];
  for (const g of groups) {
    const bs = [...new Set(g.atms.map((a) => a.branch_id))].map((id) => branches.find((x) => x.branch_id === id)!);
    g.ox = bs.reduce((t2, x) => t2 + projX(x.lon), 0) / bs.length;
    g.oy = bs.reduce((t2, x) => t2 + projY(x.lat), 0) / bs.length;
    g.x = g.ox;
    g.y = g.oy;
    const n = g.atms.length;
    g.cols = n <= 4 ? 2 : 4;
    const rows = Math.ceil(n / g.cols);
    g.w = (g.cols * CELL + 8) * s;
    g.h = (rows * CELL + 8) * s;
    // collision width covers the label too (≈ 6.4 px per character at 11 px)
    g.bw = Math.max(g.w, g.label.length * 6.4 * s);
  }
  const gap = 6 * s;
  for (let it = 0; it < 200; it++) {
    let moved = false;
    for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++) {
        const A = groups[i], B = groups[j];
        const ox = (A.bw + B.bw) / 2 + gap - Math.abs(A.x - B.x);
        const oy = (A.h + B.h) / 2 + LABEL * s + gap - Math.abs(A.y - B.y);
        if (ox > 0 && oy > 0) {
          moved = true;
          if (ox < oy) { const d = (ox / 2) * Math.sign(B.x - A.x || 1); A.x -= d; B.x += d; }
          else { const d = (oy / 2) * Math.sign(B.y - A.y || 1); A.y -= d; B.y += d; }
        }
      }
    if (!moved) break;
  }
  return groups;
}

function AtmMap({ data, region, city, selected, onSelect, onCity }: { data: MapData; region: string; city: string; selected: number | null; onSelect: (id: number) => void; onCity: (c: string) => void }) {
  const shown = city !== 'ALL' ? data.atms.filter((a) => a.city === city) : region === 'ALL' ? data.atms : data.atms.filter((a) => a.region === region);
  const cityCode = city !== 'ALL' ? CITY_CODE[city] : undefined;
  // Zoom the viewBox to the selected city's province, or the region's true branch locations (keeps the map's aspect ratio).
  let minX = 0, minY = 0, vw = W, vh = H;
  const prov = cityCode ? PROVINCES.find((p) => p.code === cityCode) : undefined;
  if (prov) {
    // City view: frame the metropolitan core around the city's branches (about ±0.5° lon), clamped to the province.
    const bs = data.branches.filter((b) => b.city === city);
    const xs = bs.map((b) => projX(b.lon));
    const ys = bs.map((b) => projY(b.lat));
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    vw = Math.max(Math.max(...xs) - Math.min(...xs) + 40, 52);
    vh = vw * (H / W);
    minX = Math.max(prov.box[0] - 6, Math.min(cx - vw / 2, prov.box[2] + 6 - vw));
    minY = Math.max(prov.box[1] - 6, Math.min(cy - vh / 2, prov.box[3] + 6 - vh));
  } else if (region !== 'ALL' && shown.length) {
    const bs = data.branches.filter((b) => b.region === region);
    const xs = bs.map((b) => projX(b.lon));
    const ys = bs.map((b) => projY(b.lat));
    const pad = 70;
    minX = Math.min(...xs) - pad;
    minY = Math.min(...ys) - pad;
    vw = Math.max(Math.max(...xs) + pad - minX, 260);
    vh = Math.max(Math.max(...ys) + pad - minY, 120);
    if (vw / vh > W / H) { const nh = vw * (H / W); minY -= (nh - vh) / 2; vh = nh; } else { const nw = vh * (W / H); minX -= (nw - vw) / 2; vw = nw; }
  }
  // Mouse-wheel zoom and drag-to-pan override the preset framing until the region/city changes.
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<{ x: number; y: number; w: number } | null>(null);
  const drag = useRef<{ px: number; py: number; vx: number; vy: number; moved: boolean } | null>(null);
  useEffect(() => setView(null), [region, city]);
  const base = { x: minX, y: minY, w: vw };
  const cur = view ?? base;
  minX = cur.x;
  minY = cur.y;
  vw = cur.w;
  vh = cur.w * (H / W);
  const zoomAt = (wx: number, wy: number, f: number) => {
    const nw = Math.min(W * 1.2, Math.max(MIN_VIEW_W, vw * f));
    setView({ x: wx - ((wx - minX) / vw) * nw, y: wy - ((wy - minY) / vh) * (nw * (H / W)), w: nw });
  };
  const viewRef = useRef({ minX, minY, vw, vh });
  const groupsRef = useRef<Group[]>([]);
  viewRef.current = { minX, minY, vw, vh };
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      const r = el.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width;
      const fy = (e.clientY - r.top) / r.height;
      let wx = v.minX + fx * v.vw;
      let wy = v.minY + fy * v.vh;
      // Over a city/branch block? Blocks are drawn offset from their real place, so zoom on the true location instead.
      const hit = groupsRef.current.find((g) => Math.abs(wx - g.x) < g.bw / 2 + 4 * (v.vw / W) && wy > g.y - g.h / 2 - 4 * (v.vw / W) && wy < g.y + g.h / 2 + 18 * (v.vw / W));
      if (hit) { wx = hit.ox; wy = hit.oy; }
      const f = Math.exp(Math.max(-0.6, Math.min(0.6, e.deltaY * 0.0022)));
      const nw = Math.min(W * 1.2, Math.max(MIN_VIEW_W, v.vw * f));
      // keep the anchor under the cursor
      setView({ x: wx - fx * nw, y: wy - fy * (nw * (H / W)), w: nw });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const z = vw / W; // world units per on-screen unit: markers and labels keep a constant on-screen size
  const exact = z < EXACT_Z; // close enough to tell ATMs of one branch apart: draw them at their real coordinates
  const zoomed = region !== 'ALL' || city !== 'ALL' || z < 0.6;
  const groups = useMemo(() => layoutGroups(shown, data.branches, zoomed, z), [shown, data.branches, zoomed, z]);
  groupsRef.current = exact ? [] : groups;
  const inView = (x: number, y: number) => x > minX && x < minX + vw && y > minY && y < minY + vh;
  const pos = new Map<number, { x: number; y: number }>();
  if (exact) for (const a of shown) pos.set(a.atm_id, { x: projX(a.lon), y: projY(a.lat) });
  else for (const g of groups)
    g.atms.forEach((a, i) => {
      const c = i % g.cols, r = Math.floor(i / g.cols);
      pos.set(a.atm_id, { x: g.x - g.w / 2 + (4 + CELL / 2 + c * CELL) * z, y: g.y - g.h / 2 + (4 + CELL / 2 + r * CELL) * z });
    });

  return (
    <div className="relative">
    <svg
      ref={svgRef}
      viewBox={`${minX} ${minY} ${vw} ${vh}`}
      className={cn('h-auto w-full touch-none select-none rounded-xl', drag.current?.moved ? 'cursor-grabbing' : 'cursor-grab')}
      role="img"
      aria-label="Map of Türkiye with Snow Bank ATMs and live cash level indicators"
      onPointerDown={(e) => { drag.current = { px: e.clientX, py: e.clientY, vx: minX, vy: minY, moved: false }; }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        if (!d.moved && Math.hypot(e.clientX - d.px, e.clientY - d.py) < 4) return;
        d.moved = true;
        const r = svgRef.current!.getBoundingClientRect();
        setView({ x: d.vx - ((e.clientX - d.px) / r.width) * vw, y: d.vy - ((e.clientY - d.py) / r.height) * vh, w: vw });
      }}
      onPointerUp={() => { setTimeout(() => (drag.current = null), 0); }}
      onPointerLeave={() => { drag.current = null; }}
      onClickCapture={(e) => { if (drag.current?.moved) e.stopPropagation(); }}
    >
      <defs>
        <pattern id="seagrid" width={24 * z} height={24 * z} patternUnits="userSpaceOnUse">
          <path d={`M${24 * z} 0H0V${24 * z}`} fill="none" stroke="rgba(255,255,255,0.035)" strokeWidth={z} />
        </pattern>
        <linearGradient id="landFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#14214a" />
          <stop offset="100%" stopColor="#0f1a3b" />
        </linearGradient>
      </defs>
      {/* sea */}
      <rect x={-200} y={-200} width={W + 400} height={H + 400} fill="#050b1d" />
      <rect x={-200} y={-200} width={W + 400} height={H + 400} fill="url(#seagrid)" />
      {/* neighbours */}
      {NEIGHBOUR_PATHS.map((n) => (
        <path key={n.name} d={n.d} fill="#0b1430" stroke="rgba(255,255,255,0.08)" strokeWidth={0.8 * z} />
      ))}
      {/* Türkiye */}
      <path d={TURKEY_PATH} fill="url(#landFill)" />
      {/* district (ilçe) borders when zoomed, province (il) borders always */}
      {zoomed && <path d={DISTRICT_BORDERS} fill="none" stroke="rgba(160,180,230,0.14)" strokeWidth={0.5 * z} strokeLinejoin="round" />}
      <path d={PROVINCE_BORDERS} fill="none" stroke="rgba(160,180,230,0.3)" strokeWidth={0.8 * z} strokeLinejoin="round" />
      <path d={TURKEY_PATH} fill="none" stroke="rgba(232,194,90,0.5)" strokeWidth={1.2 * z} strokeLinejoin="round" />
      {/* labels: province names in a region view, district names in a city view (hidden when too small to read) */}
      {zoomed && (
        <g textAnchor="middle" style={{ pointerEvents: 'none' }} stroke="#050b1d" strokeWidth={2.5 * z} paintOrder="stroke">
          {cityCode
            ? DISTRICTS.filter((d) => d.il === cityCode && d.a / (z * z) > 220 && inView(d.x, d.y) && !groups.some((g) => Math.abs(d.x - g.x) < g.w / 2 + 14 * z && d.y > g.y - g.h / 2 - 6 * z && d.y < g.y + g.h / 2 + 18 * z)).map((d) => (
                <text key={d.n} x={d.x} y={d.y} fontSize={Math.min(12, 8 + Math.sqrt(d.a / (z * z)) / 18) * z} fill="rgba(170,190,235,0.62)">{d.n}</text>
              ))
            : PROVINCES.filter((l) => inView(l.x, l.y)).map((l) => (
                <text key={l.code} x={l.x} y={l.y} fontSize={9.5 * z} fill="rgba(170,190,235,0.5)" letterSpacing={0.5 * z}>{l.name}</text>
              ))}
        </g>
      )}
      {/* sea labels (whole-country view only) */}
      {region === 'ALL' && (
        <g fontSize="13" fill="rgba(56,199,240,0.35)" fontStyle="italic" letterSpacing="3" textAnchor="middle">
          <text x={projX(34.5)} y={projY(42.35)}>{t('BLACK SEA')}</text>
          <text x={projX(31.5)} y={projY(35.6)}>{t('MEDITERRANEAN SEA')}</text>
          <text x={projX(25.75)} y={projY(38.9)} transform={`rotate(-90 ${projX(25.75)} ${projY(38.9)})`}>{t('AEGEAN')}</text>
        </g>
      )}
      {/* exact view: branch anchor + dashed tether to each of its ATMs at their real coordinates */}
      {exact &&
        data.branches
          .filter((b) => shown.some((a) => a.branch_id === b.branch_id))
          .map((b) => {
            const bx = projX(b.lon), by = projY(b.lat);
            return (
              <g key={`b-${b.branch_id}`} style={{ pointerEvents: 'none' }}>
                {shown.filter((a) => a.branch_id === b.branch_id).map((a) => (
                  <line key={a.atm_id} x1={bx} y1={by} x2={projX(a.lon)} y2={projY(a.lat)} stroke="rgba(232,194,90,0.35)" strokeWidth={z} strokeDasharray={`${3 * z} ${3 * z}`} />
                ))}
                <rect x={bx - 5 * z} y={by - 5 * z} width={10 * z} height={10 * z} rx={2 * z} fill="#e8c25a" transform={`rotate(45 ${bx} ${by})`} />
                <text x={bx} y={by - 10 * z} textAnchor="middle" fontSize={11 * z} fontWeight={700} fill="#e8c25a" stroke="#050b1d" strokeWidth={3 * z} style={{ paintOrder: 'stroke' }}>
                  {b.branch_name.replace('Snow Bank ', '')}
                </text>
              </g>
            );
          })}
      {/* groups: leader line to the true location, block, label */}
      {!exact && groups.map((g) => (
        <g key={g.key} onClick={zoomed ? undefined : () => onCity(g.atms[0].city)} className={zoomed ? undefined : 'cursor-zoom-in'}>
          <line x1={g.ox} y1={g.oy} x2={g.x} y2={g.y} stroke="rgba(232,194,90,0.45)" strokeWidth={z} />
          <circle cx={g.ox} cy={g.oy} r={2.4 * z} fill="#e8c25a" />
          <rect x={g.x - g.w / 2} y={g.y - g.h / 2} width={g.w} height={g.h} rx={8 * z} fill="rgba(8,17,42,0.9)" stroke="rgba(255,255,255,0.16)" strokeWidth={z} />
          <text x={g.x} y={g.y + g.h / 2 + 12 * z} textAnchor="middle" fontSize={11 * z} fontWeight={600} fill="rgba(238,241,248,.82)" stroke="#050b1d" strokeWidth={3 * z} style={{ paintOrder: 'stroke' }}>
            {g.label}
          </text>
        </g>
      ))}
      {/* ATMs */}
      {shown.map((a) => {
        const p = pos.get(a.atm_id) ?? { x: 0, y: 0 };
        const st = liveStatus(a);
        const color = STATUS_COLOR[st];
        const fill = Math.max(0, Math.min(1, a.current_cash_try / a.cash_capacity_try));
        const r = 6 * z;
        const c = 2 * Math.PI * r;
        const sel = selected === a.atm_id;
        const alarm = st === 'Cash Out' || st === 'Critical';
        return (
          <g
            key={a.atm_id}
            tabIndex={0}
            role="button"
            aria-label={`${a.atm_code} ${t(a.location_type)} ${a.city}: ${pct(fill, 0)} ${t('cash')}, ${t(st)}`}
            onClick={() => onSelect(a.atm_id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(a.atm_id)}
            className="cursor-pointer outline-none"
          >
            <title>{`${a.atm_code} · ${t(a.location_type)} · ${money(a.current_cash_try)} (${pct(fill, 0)})`}</title>
            {alarm && (
              <circle cx={p.x} cy={p.y} r={r + 3 * z} fill="none" stroke={color} strokeWidth={1.5 * z}>
                <animate attributeName="r" values={`${r + 2 * z};${r + 7 * z};${r + 2 * z}`} dur="1.6s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.9;0;0.9" dur="1.6s" repeatCount="indefinite" />
              </circle>
            )}
            <circle cx={p.x} cy={p.y} r={r} fill="#08112a" stroke="rgba(255,255,255,0.15)" strokeWidth={2.2 * z} />
            {/* cash gauge: arc length = cash / capacity */}
            <circle
              cx={p.x}
              cy={p.y}
              r={r}
              fill="none"
              stroke={color}
              strokeWidth={2.6 * z}
              strokeDasharray={`${c * Math.max(0.03, fill)} ${c}`}
              transform={`rotate(-90 ${p.x} ${p.y})`}
              style={{ transition: 'stroke-dasharray 0.8s ease' }}
            />
            <circle cx={p.x} cy={p.y} r={2 * z} fill={color} />
            {a.n_30m > 0 && <circle cx={p.x + r} cy={p.y - r} r={1.6 * z} fill="#eef1f8" />}
            {sel && <circle cx={p.x} cy={p.y} r={r + 3.5 * z} fill="none" stroke="var(--signal)" strokeWidth={1.8 * z} />}
            {exact && (
              <text x={p.x} y={p.y + r + 12 * z} textAnchor="middle" fontSize={10 * z} fill="rgba(238,241,248,.85)" stroke="#050b1d" strokeWidth={3 * z} style={{ paintOrder: 'stroke', pointerEvents: 'none' }}>
                {a.atm_code} · {t(a.location_type)} · {pct(fill, 0)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
      <div className="absolute right-3 top-3 flex flex-col gap-1">
        {[
          ['+', () => zoomAt(minX + vw / 2, minY + vh / 2, 0.6), t('Zoom in')],
          ['−', () => zoomAt(minX + vw / 2, minY + vh / 2, 1 / 0.6), t('Zoom out')],
          ['⟲', () => setView(null), t('Reset view')],
        ].map(([label, fn, title]) => (
          <button
            key={label as string}
            type="button"
            title={title as string}
            aria-label={title as string}
            onClick={fn as () => void}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-white/15 bg-[#08112a]/85 text-sm font-semibold text-panel-foreground hover:border-signal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {label as string}
          </button>
        ))}
      </div>
      <p className="pointer-events-none absolute bottom-2 left-3 rounded bg-[#08112a]/80 px-2 py-0.5 text-[10px] text-panel-foreground/60">
        {exact ? t('Exact ATM locations · scroll to zoom out') : t('Scroll to zoom · drag to pan · zoom in on a city for exact ATM locations')}
      </p>
    </div>
  );
}

export function DigitalTwin() {
  const [branchParam] = useUrlParam('branch', '');
  const [regionParam, setRegion] = useUrlParam('region', 'ALL');
  const [city, setCity] = useUrlParam('city', 'ALL');
  const { live, tick } = useLive();
  const qc = useQueryClient();
  const { data, error, isPending } = useApi<MapData>('/api/atm-map', { refetchMs: live ? LIVE_INTERVAL_MS : undefined, key: [live ? 0 : tick] });
  const [selected, setSelected] = useState<number | null>(null);

  // Links from the Command Center pass ?branch=: focus its region and pick its emptiest ATM.
  const branchAtms = data?.atms.filter((a) => String(a.branch_id) === branchParam) ?? [];
  const region = regionParam !== 'ALL' || !branchAtms.length ? regionParam : branchAtms[0].region;
  const defaultSel = branchAtms.length ? branchAtms.slice().sort((a, b) => a.cash_fill_pct - b.cash_fill_pct)[0].atm_id : null;
  const sel = data?.atms.find((a) => a.atm_id === (selected ?? defaultSel));

  const shown = useMemo(() => (data ? (city !== 'ALL' ? data.atms.filter((a) => a.city === city) : region === 'ALL' ? data.atms : data.atms.filter((a) => a.region === region)) : []), [data, region, city]);
  const cityOptions = useMemo(() => {
    const cs = [...new Set((data?.branches ?? []).filter((b) => region === 'ALL' || b.region === region).map((b) => b.city))].sort();
    return [{ value: 'ALL', label: t('All cities') }, ...cs.map((c) => ({ value: c, label: PROVINCES.find((p) => p.code === CITY_CODE[c])?.name ?? c }))];
  }, [data, region]);
  const counts = STATUS_ORDER.map((s) => ({ s, n: shown.filter((a) => liveStatus(a) === s).length }));
  const cash = shown.reduce((s, a) => s + a.current_cash_try, 0);
  const cap = shown.reduce((s, a) => s + a.cash_capacity_try, 0);
  const lowest = shown.slice().sort((a, b) => a.current_cash_try / a.cash_capacity_try - b.current_cash_try / b.cash_capacity_try).slice(0, 8);
  const wd30 = shown.reduce((s, a) => s + a.wd_30m, 0);

  const [sort, setSort] = useState<{ k: SortKey; dir: number }>({ k: 'doc', dir: 1 });
  const sorted = useMemo(() => {
    const val = (a: Atm): number | string => {
      switch (sort.k) {
        case 'atm': return a.atm_code;
        case 'branch': return a.branch_name;
        case 'status': return STATUS_ORDER.indexOf(liveStatus(a));
        case 'cash': return a.current_cash_try;
        case 'fill': return a.current_cash_try / a.cash_capacity_try;
        case 'fcst': return a.forecast_daily_cash_try ?? 0;
        case 'doc': return a.current_cash_try / (a.forecast_daily_cash_try || a.avg_daily_withdrawal_try || 1);
        case 'wd': return a.wd_30m;
        case 'plan': return ['URGENT', 'SOON', 'OK'].indexOf(a.priority ?? 'OK');
      }
    };
    return shown.slice().sort((x, y) => { const a = val(x), b = val(y); return (a < b ? -1 : a > b ? 1 : 0) * sort.dir; });
  }, [shown, sort]);

  const order = useMutation({
    mutationFn: async (atm: number) => {
      const r = await fetch('/api/cash/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ atms: [atm] }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? t('Could not create cash orders'));
      return j;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/api/atm-map'] }),
  });

  return (
    <Page>
      <Hero
        eyebrow={t('ATM network map')}
        title={data ? t('{c} loaded across {n} ATMs — {p} of capacity', { c: money(cash), n: shown.length, p: pct(cap ? cash / cap : 0, 0) }) : t('ATM network map')}
        lede={t('Every Snow Bank ATM on the map with a live cash gauge: the ring fills with the cash left in the machine, colour shows its status, pulsing rings are ATMs about to run dry. The stream draws cash down every 5 seconds — click an ATM to see its forecast and dispatch cash.')}
        actions={
          <>
            <Select label={t('Region')} value={region} onChange={(v) => { setRegion(v); setCity('ALL'); setSelected(null); }} options={regionOptions()} />
            <Select label={t('City')} value={city} onChange={(v) => { setCity(v); setSelected(null); }} options={cityOptions} />
          </>
        }
      />

      {error ? (
        <Failed error={error} />
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[1fr_360px]">
          <section className="rise relative min-w-0 overflow-hidden rounded-2xl bg-panel p-4 text-panel-foreground sm:p-5 xl:col-start-1 xl:row-start-1">
            <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <span className="flex items-center gap-2 font-semibold">
                <Radio className="h-4 w-4 text-signal" /> {live ? t('Live') : t('Paused')}
              </span>
              <span className="text-panel-foreground/70">{t('Withdrawn · 30 min')} <b className="tabular text-signal">{money(wd30)}</b></span>
              <span className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-panel-foreground/70">
                {counts.map((c) => (
                  <span key={c.s} className="flex items-center gap-1">
                    <i className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[c.s] }} /> {t(c.s)} <b className="tabular text-panel-foreground">{c.n}</b>
                  </span>
                ))}
              </span>
            </div>
            {isPending || !data ? <Loading h={420} /> : <AtmMap data={data} region={region} city={city} selected={sel?.atm_id ?? null} onSelect={setSelected} onCity={(c) => { setCity(c); setSelected(null); }} />}
            <p className="mt-2 text-[11px] text-panel-foreground/50">{t('Ring = cash ÷ capacity · white dot = withdrawals in the last 30 min · gold dot = true location')}</p>
          </section>

          {/* detailed table of every ATM in view, under the map */}
          <Panel
            className="xl:col-start-1"
            title={t('ATMs in view')}
            subtitle={t('{n} ATMs · click a row to locate it · click a header to sort', { n: shown.length })}
            bodyClassName="p-0 pt-3"
            delay={80}
          >
            {isPending || !data ? (
              <div className="p-5"><Loading h={240} /></div>
            ) : (
              <div className="max-h-[560px] overflow-auto">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-card">
                    <TableRow>
                      {COLS.map((c) => (
                        <TableHead key={c.k} numeric={c.num} className="whitespace-nowrap">
                          <button onClick={() => setSort((p) => ({ k: c.k, dir: p.k === c.k ? -p.dir : c.num ? -1 : 1 }))} className="inline-flex items-center gap-1 hover:text-foreground">
                            {t(c.label)}
                            {sort.k === c.k && <span aria-hidden>{sort.dir > 0 ? '▲' : '▼'}</span>}
                          </button>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sorted.map((a) => {
                      const f = a.current_cash_try / a.cash_capacity_try;
                      const st = liveStatus(a);
                      const doc = a.current_cash_try / (a.forecast_daily_cash_try || a.avg_daily_withdrawal_try || 1);
                      return (
                        <TableRow key={a.atm_id} onClick={() => setSelected(a.atm_id)} className={cn('cursor-pointer', sel?.atm_id === a.atm_id && 'bg-secondary')}>
                          <TableCell className="whitespace-nowrap">
                            <span className="block font-medium">{a.atm_code}</span>
                            <span className="block text-[11px] text-muted-foreground">{t(a.location_type)}</span>
                          </TableCell>
                          <TableCell className="max-w-40 truncate whitespace-nowrap" title={t(a.region)}>{a.branch_name.replace('Snow Bank ', '')}</TableCell>
                          <TableCell>
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs"><i className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[st] }} />{t(st)}</span>
                          </TableCell>
                          <TableCell numeric className="font-semibold">{money(a.current_cash_try)}</TableCell>
                          <TableCell numeric>
                            <div className="ml-auto flex w-20 items-center gap-1.5">
                              <div className="h-1.5 flex-1 rounded-full bg-secondary">
                                <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, f * 100)}%`, background: STATUS_COLOR[st] }} />
                              </div>
                              <span className="w-9 text-right text-xs tabular">{pct(f, 0)}</span>
                            </div>
                          </TableCell>
                          <TableCell numeric>{money(a.forecast_daily_cash_try)}</TableCell>
                          <TableCell numeric>
                            <Badge variant={doc < 1 ? 'destructive' : doc < 2 ? 'warning' : 'secondary'}>{num(doc, 1)}{t('d')}</Badge>
                          </TableCell>
                          <TableCell numeric>{money(a.wd_30m)}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {a.ordered ? <span className="text-xs text-success">{t('Ordered')}</span> : <span className={cn('block text-xs font-semibold', a.priority === 'URGENT' && 'text-risk', a.priority === 'SOON' && 'text-warning')}>{t(a.priority ?? 'OK')}</span>}
                            {!a.ordered && !!a.recommended_order_try && <span className="block text-[11px] text-muted-foreground">{t('load {v}', { v: money(a.recommended_order_try) })}</span>}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </Panel>

          <div className="min-w-0 space-y-6 xl:col-start-2 xl:row-span-2 xl:row-start-1">
            <Panel
              title={sel ? `${sel.atm_code} · ${t(sel.location_type)}` : t('Select an ATM')}
              subtitle={sel ? `${sel.branch_name.replace('Snow Bank ', '')} · ${t(sel.region)} · ${t('updated')} ${sel.updated}` : t('Click any ATM on the map')}
              delay={60}
            >
              {sel ? (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-baseline justify-between">
                      <span className="font-display text-3xl font-semibold tabular">{money(sel.current_cash_try)}</span>
                      <Badge variant={['Cash Out', 'Critical'].includes(liveStatus(sel)) ? 'destructive' : liveStatus(sel) === 'Reorder' ? 'warning' : 'secondary'}>{t(liveStatus(sel))}</Badge>
                    </div>
                    <div className="mt-2 h-2.5 rounded-full bg-secondary">
                      <div className="h-2.5 rounded-full transition-all duration-700" style={{ width: `${Math.max(2, (sel.current_cash_try / sel.cash_capacity_try) * 100)}%`, background: STATUS_COLOR[liveStatus(sel)] }} />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{t('{p} of {c} capacity', { p: pct(sel.current_cash_try / sel.cash_capacity_try, 0), c: money(sel.cash_capacity_try) })}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {[
                      [t('Fcst / day'), money(sel.forecast_daily_cash_try)],
                      [t('Cash-out in'), sel.days_until_cash_out != null ? `${num(sel.current_cash_try / (sel.forecast_daily_cash_try || sel.avg_daily_withdrawal_try), 1)}${t('d')}` : '—'],
                      [t('Withdrawn · 30 min'), money(sel.wd_30m)],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-lg bg-secondary p-2">
                        <p className="text-[11px] text-muted-foreground">{k}</p>
                        <p className="font-display text-base font-semibold tabular">{v}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('Plan: {p} · load {v} via {c} · {o} on order', { p: t(sel.priority ?? 'OK'), v: money(sel.recommended_order_try ?? 0), c: sel.cit_provider ?? '—', o: money(sel.on_order_cash_try) })}
                  </p>
                  {sel.ordered || (order.isSuccess && order.variables === sel.atm_id) ? (
                    <p className="flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" /> {t('Order dispatched')}</p>
                  ) : (
                    <Button size="sm" className="w-full" disabled={!sel.recommended_order_try || order.isPending} onClick={() => order.mutate(sel.atm_id)}>
                      <Truck className="h-4 w-4" /> {order.isPending ? t('Dispatching…') : t('Dispatch {v} now', { v: money(sel.recommended_order_try ?? 0) })}
                    </Button>
                  )}
                  {order.isError && <p role="alert" className="text-sm text-risk">{(order.error as Error).message}</p>}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t('Nothing selected.')}</p>
              )}
            </Panel>

            <Panel title={t('Lowest cash')} subtitle={t('ATMs closest to running dry · click to locate')} delay={100}>
              <ul className="space-y-2">
                {lowest.map((a) => {
                  const f = a.current_cash_try / a.cash_capacity_try;
                  return (
                    <li key={a.atm_id}>
                      <button onClick={() => setSelected(a.atm_id)} className={cn('w-full rounded-md p-1.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', sel?.atm_id === a.atm_id && 'bg-secondary')}>
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate">{a.atm_code} · {a.city} · {t(a.location_type)}</span>
                          <span className="tabular font-semibold">{money(a.current_cash_try)}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-secondary">
                          <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, f * 100)}%`, background: STATUS_COLOR[liveStatus(a)] }} />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Panel>

            <Panel title={t('Live ATM withdrawals')} subtitle={t('Latest cash withdrawals from the stream')} delay={140}>
              <ul className="space-y-1.5">
                {(data?.recent ?? []).map((r, i) => (
                  <li key={`${r.ts}-${i}`} className={cn('flash-in flex items-center gap-2 rounded px-1 text-sm', r.is_flagged && 'bg-risk/10')}>
                    <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{r.ts}</span>
                    <button onClick={() => setSelected(r.atm_id)} className="min-w-0 flex-1 truncate text-left hover:text-primary">
                      {r.is_flagged ? <ShieldAlert className="mr-1 inline h-3.5 w-3.5 text-risk" /> : <Banknote className="mr-1 inline h-3.5 w-3.5 text-muted-foreground" />}
                      {r.atm_code} · {r.city}
                    </button>
                    <span className="font-semibold tabular">{money(r.amount_try)}</span>
                  </li>
                ))}
                {data && data.recent.length === 0 && <li className="text-sm text-muted-foreground">{t('No sensor stream yet — turn on LIVE in the header to start streaming branch events.')}</li>}
              </ul>
            </Panel>
          </div>
        </div>
      )}
    </Page>
  );
}
