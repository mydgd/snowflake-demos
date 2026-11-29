'use client';

/**
 * Falcon Airways route network on a real world basemap (Natural Earth 1:110m via world-atlas, d3-geo projection).
 * Routes are great-circle arcs from DXB; airborne flights from /api/flights are placed on their arc by route progress.
 */
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { geoGraticule10, geoInterpolate, geoNaturalEarth1, geoPath } from 'd3-geo';
import type { FeatureCollection, Geometry } from 'geojson';
import { useMemo, useState } from 'react';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-110m.json';

export const DXB: [number, number] = [55.3657, 25.2532];

export type MapRoute = { route_code: string; dest_iata: string; city: string; region: string; lat: number; lon: number; rev: number; lf: number; otp: number; growth?: number };
export type MapFlight = { flight_no: string; direction: string; route_code: string; dest_iata: string; dest_lat: number; dest_lon: number; status: string; progress: number; delay_min: number };

const W = 960;
const H = 520;

const countries = feature(
  world as unknown as Topology,
  (world as unknown as Topology).objects.countries as GeometryCollection,
) as unknown as FeatureCollection<Geometry>;

/** Load factor colour: gold when full, teal when healthy, red when weak. */
export function lfColor(lf: number) {
  if (lf >= 0.93) return 'var(--signal)';
  if (lf >= 0.75) return 'var(--flow)';
  return 'var(--risk)';
}

export function RouteMap({
  routes,
  flights = [],
  selected,
  onSelect,
  height = H,
  className,
}: {
  routes: MapRoute[];
  flights?: MapFlight[];
  selected?: string | null;
  onSelect?: (route: string | null) => void;
  height?: number;
  className?: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const { projection, path, land, grat } = useMemo(() => {
    // Centred on the Gulf so every Falcon destination (LAX to SYD) fits on one sheet.
    const projection = geoNaturalEarth1().rotate([-50, 0]).fitExtent([[8, 8], [W - 8, H - 8]], { type: 'Sphere' });
    const path = geoPath(projection);
    return { projection, path, land: path(countries) ?? '', grat: path(geoGraticule10()) ?? '' };
  }, []);

  const maxRev = Math.max(1, ...routes.map((r) => Number(r.rev) || 0));
  const hub = projection(DXB)!;
  const active = hover ?? selected ?? null;

  const arcPath = (lon: number, lat: number) =>
    path({ type: 'LineString', coordinates: [DXB, [lon, lat]] }) ?? '';

  return (
    <div className={cn('relative w-full overflow-hidden rounded-xl bg-panel', className)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{ maxHeight: height }} role="img" aria-label={t('Falcon Airways route network from Dubai')}>
        <defs>
          <radialGradient id="hubGlow">
            <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--signal)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d={path({ type: 'Sphere' }) ?? ''} fill="color-mix(in oklab, var(--panel) 85%, #1b3a5a)" />
        <path d={grat} fill="none" stroke="color-mix(in oklab, var(--panel-foreground) 7%, transparent)" strokeWidth={0.5} />
        <path d={land} fill="color-mix(in oklab, var(--panel-foreground) 11%, var(--panel))" stroke="color-mix(in oklab, var(--panel-foreground) 22%, transparent)" strokeWidth={0.4} />

        {routes.map((r) => {
          const on = active === r.route_code;
          const dim = active && !on;
          return (
            <path
              key={r.route_code}
              d={arcPath(Number(r.lon), Number(r.lat))}
              fill="none"
              stroke={lfColor(Number(r.lf))}
              strokeOpacity={dim ? 0.12 : on ? 1 : 0.55}
              strokeWidth={on ? 2.6 : 0.8 + (Number(r.rev) / maxRev) * 2.2}
              strokeLinecap="round"
            />
          );
        })}

        {flights
          .filter((f) => f.status === 'Airborne')
          .map((f) => {
            const at = geoInterpolate(DXB, [Number(f.dest_lon), Number(f.dest_lat)]);
            const p = Math.min(0.98, Math.max(0.02, Number(f.progress)));
            // ARR flights fly destination -> DXB; progress is "distance from DXB".
            const pos = projection(at(p))!;
            const ahead = projection(at(f.direction === 'DEP' ? Math.min(1, p + 0.01) : Math.max(0, p - 0.01)))!;
            const angle = (Math.atan2(ahead[1] - pos[1], ahead[0] - pos[0]) * 180) / Math.PI;
            const dim = active && active !== f.route_code && active !== `${f.dest_iata}-DXB`;
            return (
              <g key={f.flight_no} transform={`translate(${pos[0]},${pos[1]}) rotate(${angle})`} opacity={dim ? 0.25 : 1}>
                <title>{`${f.flight_no} · ${f.route_code} · ${Math.round(p * 100)}%`}</title>
                <path d="M7 0 L-5 -4.5 L-3 0 L-5 4.5 Z" fill={f.delay_min >= 15 ? 'var(--risk)' : 'var(--panel-foreground)'} />
              </g>
            );
          })}

        {routes.map((r) => {
          const pt = projection([Number(r.lon), Number(r.lat)]);
          if (!pt) return null;
          const on = active === r.route_code;
          return (
            <g
              key={`n-${r.route_code}`}
              transform={`translate(${pt[0]},${pt[1]})`}
              className="cursor-pointer"
              onMouseEnter={() => setHover(r.route_code)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onSelect?.(selected === r.route_code ? null : r.route_code)}
            >
              <circle r={on ? 6 : 3.5} fill={lfColor(Number(r.lf))} stroke="var(--panel)" strokeWidth={1.2} />
              <text x={6} y={-6} fontSize={on ? 12 : 9.5} fontWeight={on ? 700 : 500} fill="var(--panel-foreground)" opacity={on ? 1 : 0.7}>
                {r.dest_iata}
              </text>
            </g>
          );
        })}

        <circle cx={hub[0]} cy={hub[1]} r={26} fill="url(#hubGlow)" />
        <circle cx={hub[0]} cy={hub[1]} r={6} fill="var(--signal)" stroke="var(--panel)" strokeWidth={2} />
        <text x={hub[0] + 9} y={hub[1] + 16} fontSize={12} fontWeight={700} fill="var(--signal)">DXB</text>
      </svg>

      {active && (() => {
        const r = routes.find((x) => x.route_code === active);
        if (!r) return null;
        return (
          <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-white/10 bg-black/60 px-3 py-2 text-xs text-white backdrop-blur">
            <p className="font-display text-sm font-semibold">{r.route_code} · {t(r.city)}</p>
            <p className="text-white/70">{t(r.region)}</p>
            <p className="mt-1 tabular">
              {t('LF')} {(Number(r.lf) * 100).toFixed(1)}% · {t('OTP')} {(Number(r.otp) * 100).toFixed(0)}% · ${(Number(r.rev) / 1e6).toFixed(1)}M {t('30d')}
            </p>
          </div>
        );
      })()}

      <div className="absolute bottom-2 right-3 flex items-center gap-3 text-[10px] text-panel-foreground/70">
        <span className="flex items-center gap-1"><span className="h-1.5 w-4 rounded" style={{ background: 'var(--signal)' }} />{t('LF ≥ 93%')}</span>
        <span className="flex items-center gap-1"><span className="h-1.5 w-4 rounded" style={{ background: 'var(--flow)' }} />{t('75–93%')}</span>
        <span className="flex items-center gap-1"><span className="h-1.5 w-4 rounded" style={{ background: 'var(--risk)' }} />{t('< 75%')}</span>
        <span className="flex items-center gap-1">✈ {t('airborne now')}</span>
      </div>
    </div>
  );
}
