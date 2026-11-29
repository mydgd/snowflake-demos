'use client';

/**
 * Static airport geometry (lib/snw-geometry.json, generated from DEMO.AIRPORT.GATES /
 * BAGGAGE_ZONES / RUNWAYS / PAX_FLOW coordinates) plus path helpers for moving aircraft.
 * Map coordinates: 1600 x 980, x right, y down. North is up; runways are 09/27.
 */
import geo from '@/lib/snw-geometry.json';
import { useT } from '@/lib/i18n';
import type React from 'react';

export type Gate = (typeof geo.gates)[number];
export type Zone = (typeof geo.zones)[number];
export type Pt = [number, number];

export const GEO = geo;
export const GATE_BY_ID = Object.fromEntries(geo.gates.map((g) => [g.id, g])) as Record<string, Gate>;
export const ZONE_BY_ID = Object.fromEntries(geo.zones.map((z) => [z.id, z])) as Record<string, Zone>;
const SPINE: Record<string, number> = Object.fromEntries(geo.piers.map((p) => [p.id, p.anchorX]));
const RWY_Y: Record<string, number> = Object.fromEntries(geo.runways.map((r) => [r.id, r.y1]));
const TAXI_Y = geo.taxiway.y;

/** Where an aircraft parks for a gate: just outboard of the pier, or on the remote stand. */
export function standPos(gateId: string): Pt {
  const g = GATE_BY_ID[gateId];
  if (!g) return [800, 430];
  if (g.type === 'REMOTE') return [g.x, g.y];
  const spine = SPINE[g.pier];
  return [g.x + (g.x < spine ? -24 : 24), g.y];
}

/** Anchor for a baggage-flow endpoint: a zone, a pier apron (PIER_A..D / PIER_REMOTE), or a gate. */
export function anchor(id: string): Pt | null {
  const z = ZONE_BY_ID[id];
  if (z) return [z.x, z.y];
  if (id === 'PIER_REMOTE') return [geo.remoteApron.anchorX, geo.remoteApron.anchorY];
  if (id.startsWith('PIER_')) {
    const p = geo.piers.find((pp) => pp.id === id.slice(5));
    return p ? [p.anchorX, p.anchorY] : null;
  }
  const g = GATE_BY_ID[id];
  return g ? [g.x, g.y] : null;
}

export function taxiOutPath(gateId: string, runway: string): Pt[] {
  const [sx, sy] = standPos(gateId);
  const ry = RWY_Y[runway] ?? 150;
  return [[sx, sy], [sx, TAXI_Y], [geo.departure.lineupX, TAXI_Y], [geo.departure.lineupX, ry]];
}
export function takeoffPath(runway: string): Pt[] {
  const ry = RWY_Y[runway] ?? 150;
  return [[geo.departure.lineupX, ry], [geo.departure.rotateX, ry], [geo.departure.exitX, ry - 60]];
}
export function approachPath(runway: string): Pt[] {
  const ry = RWY_Y[runway] ?? 70;
  return [[geo.arrival.startX, ry - 50], [geo.arrival.touchX, ry]];
}
export function taxiInPath(gateId: string, runway: string): Pt[] {
  const [sx, sy] = standPos(gateId);
  const ry = RWY_Y[runway] ?? 70;
  return [[geo.arrival.touchX, ry], [geo.arrival.exitX, ry], [geo.arrival.exitX, TAXI_Y], [sx, TAXI_Y], [sx, sy]];
}

/** Point and heading (degrees, 0 = north) at fraction p along a polyline. */
export function along(path: Pt[], p: number): { x: number; y: number; heading: number } {
  const segs = path.slice(1).map((pt, i) => {
    const [x0, y0] = path[i];
    return { x0, y0, x1: pt[0], y1: pt[1], len: Math.hypot(pt[0] - x0, pt[1] - y0) };
  });
  const total = segs.reduce((s, sg) => s + sg.len, 0) || 1;
  let d = Math.min(Math.max(p, 0), 1) * total;
  for (const s of segs) {
    if (d <= s.len || s === segs[segs.length - 1]) {
      const f = s.len ? Math.min(d / s.len, 1) : 0;
      return {
        x: s.x0 + (s.x1 - s.x0) * f,
        y: s.y0 + (s.y1 - s.y0) * f,
        heading: (Math.atan2(s.x1 - s.x0, -(s.y1 - s.y0)) * 180) / Math.PI,
      };
    }
    d -= s.len;
  }
  const [x, y] = path[path.length - 1];
  return { x, y, heading: 0 };
}

export function AircraftGlyph({ x, y, heading, color, scale = 1, label, onClick }: { x: number; y: number; heading: number; color: string; scale?: number; label?: string; onClick?: () => void }) {
  return (
    <g transform={`translate(${x} ${y})`} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      <g transform={`rotate(${heading}) scale(${scale})`}>
        <path
          d="M0 -13 C1.6 -13 2.2 -11 2.2 -8 L2.2 -3 L12 2.5 L12 5 L2.2 2.5 L2 8.5 L5 11 L5 12.8 L0 11.6 L-5 12.8 L-5 11 L-2 8.5 L-2.2 2.5 L-12 5 L-12 2.5 L-2.2 -3 L-2.2 -8 C-2.2 -11 -1.6 -13 0 -13 Z"
          fill={color}
          stroke="var(--map-bg)"
          strokeWidth={1.2}
        />
      </g>
      {label && (
        <text y={-17} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--foreground)" style={{ paintOrder: 'stroke', stroke: 'var(--map-bg)', strokeWidth: 3 }}>
          {label}
        </text>
      )}
    </g>
  );
}

/** Static base layer: runways, taxiways, aprons, piers, terminals, baggage + reclaim halls. */
export function MapBase({ children, className, ariaLabel }: { children?: React.ReactNode; className?: string; ariaLabel: string }) {
  const { t: tr } = useT();
  const t = geo.taxiway;
  return (
    <svg viewBox="90 22 1420 938" className={className} role="img" aria-label={ariaLabel}>
      <defs>
        <pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="var(--map-label)" opacity="0.18" />
        </pattern>
        <linearGradient id="hallGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--map-hall)" />
          <stop offset="100%" stopColor="var(--map-bg)" />
        </linearGradient>
      </defs>
      <rect width={geo.width} height={geo.height} fill="var(--map-bg)" />
      <rect width={geo.width} height={geo.height} fill="url(#dots)" />

      {/* airside apron */}
      <rect x={250} y={225} width={1100} height={215} rx={18} fill="var(--map-apron)" />
      <rect x={geo.remoteApron.x} y={geo.remoteApron.y} width={geo.remoteApron.w} height={geo.remoteApron.h} rx={12} fill="var(--map-bg)" opacity={0.55} stroke="var(--map-building-stroke)" strokeDasharray="4 4" />
      <text x={geo.remoteApron.x + 10} y={geo.remoteApron.y + 18} fontSize={11} fill="var(--map-label)" letterSpacing={1.5}>{tr('map.remoteStands')}</text>

      {/* runways */}
      {geo.runways.map((r) => (
        <g key={r.id}>
          <rect x={r.x1} y={r.y1 - 15} width={r.x2 - r.x1} height={30} rx={4} fill="var(--map-rwy)" />
          <line x1={r.x1 + 40} y1={r.y1} x2={r.x2 - 40} y2={r.y1} stroke="var(--map-rwy-mark)" strokeWidth={2} strokeDasharray="26 22" opacity={0.7} />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <g key={i} opacity={0.75}>
              <rect x={r.x1 + 8} y={r.y1 - 12 + i * 4.4} width={18} height={2} fill="var(--map-rwy-mark)" />
              <rect x={r.x2 - 26} y={r.y1 - 12 + i * 4.4} width={18} height={2} fill="var(--map-rwy-mark)" />
            </g>
          ))}
          <text x={r.x1 + 36} y={r.y1 + 4} fontSize={12} fontWeight={700} fill="var(--map-rwy-mark)">{r.designator.split('/')[0]}</text>
          <text x={r.x2 - 36} y={r.y1 + 4} fontSize={12} fontWeight={700} fill="var(--map-rwy-mark)" textAnchor="end">{r.designator.split('/')[1]}</text>
          <text x={(r.x1 + r.x2) / 2} y={r.y1 - 21} fontSize={11} fill="var(--map-label)" textAnchor="middle" letterSpacing={1.5}>
            RWY {r.designator} · {r.use}
          </text>
        </g>
      ))}

      {/* taxiways */}
      <line x1={t.x1} y1={t.y} x2={t.x2} y2={t.y} stroke="var(--map-taxi)" strokeWidth={10} strokeLinecap="round" opacity={0.35} />
      <line x1={t.x1} y1={t.y} x2={t.x2} y2={t.y} stroke="var(--map-taxi)" strokeWidth={1.5} />
      {geo.rwyLinks.map((l, i) => (
        <g key={i}>
          <line x1={l.x} y1={l.y1} x2={l.x} y2={l.y2} stroke="var(--map-taxi)" strokeWidth={8} opacity={0.3} />
          <line x1={l.x} y1={l.y1} x2={l.x} y2={l.y2} stroke="var(--map-taxi)" strokeWidth={1.2} />
        </g>
      ))}
      <text x={t.x2 - 4} y={t.y - 9} fontSize={10} fill="var(--map-label)" textAnchor="end" letterSpacing={1.2}>{tr('map.taxiway')}</text>

      {/* piers */}
      {geo.piers.map((p) => (
        <g key={p.id}>
          <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={8} fill="var(--map-building)" stroke="var(--map-building-stroke)" />
          <text x={p.anchorX} y={p.y - 8} fontSize={13} fontWeight={700} fill="var(--map-label)" textAnchor="middle">{tr('map.pier', { id: p.id })}</text>
        </g>
      ))}

      {/* terminals */}
      {geo.terminals.map((tm) => (
        <g key={tm.id}>
          <rect x={tm.x} y={tm.y} width={tm.w} height={tm.h} rx={14} fill="var(--map-building)" stroke="var(--map-building-stroke)" strokeWidth={1.5} />
          <text x={tm.x + 16} y={tm.y + 26} fontSize={15} fontWeight={700} fill="var(--foreground)">Terminal {tm.id.slice(1)}</text>
        </g>
      ))}

      {/* baggage hall */}
      <rect x={geo.baggageHall.x} y={geo.baggageHall.y} width={geo.baggageHall.w} height={geo.baggageHall.h} rx={14} fill="url(#hallGrad)" stroke="var(--map-building-stroke)" strokeDasharray="6 4" />
      <text x={geo.baggageHall.x + 14} y={geo.baggageHall.y + 22} fontSize={11} fill="var(--map-label)" letterSpacing={1.5}>{tr('map.sortingHall')}</text>
      <rect x={geo.reclaimHall.x} y={geo.reclaimHall.y} width={geo.reclaimHall.w} height={geo.reclaimHall.h} rx={14} fill="url(#hallGrad)" stroke="var(--map-building-stroke)" strokeDasharray="6 4" />
      <text x={geo.reclaimHall.x + 14} y={geo.reclaimHall.y + 18} fontSize={11} fill="var(--map-label)" letterSpacing={1.5}>{tr('map.reclaim')}</text>

      {/* baggage zones (static shapes; live heat is drawn by overlays) */}
      {geo.zones.map((z) =>
        z.type === 'RECLAIM' ? (
          <g key={z.id}>
            <rect x={z.x - 34} y={z.y - 11} width={68} height={22} rx={11} fill="none" stroke="var(--map-building-stroke)" strokeWidth={6} opacity={0.8} />
            <text x={z.x} y={z.y + 30} fontSize={11} textAnchor="middle" fill="var(--map-label)">{z.id}</text>
          </g>
        ) : (
          <g key={z.id}>
            <rect x={z.x - 44} y={z.y - 15} width={88} height={30} rx={8} fill="var(--map-building)" stroke="var(--map-building-stroke)" />
            <text x={z.x} y={z.y + 4} fontSize={11} fontWeight={600} textAnchor="middle" fill="var(--map-label)">{z.id === 'SORTER' ? 'SORTER' : z.id.replace('_', ' ')}</text>
          </g>
        ),
      )}

      {/* gates (neutral; overlays colour them) */}
      {geo.gates.map((g) => (
        <text key={g.id} x={g.x + (g.type === 'REMOTE' ? 0 : g.x < (SPINE[g.pier] ?? 0) ? 17 : -17)} y={g.y + (g.type === 'REMOTE' ? 26 : 4)} fontSize={10.5} textAnchor="middle" fill="var(--map-label)">
          {g.id}
        </text>
      ))}
      {children}
    </svg>
  );
}
