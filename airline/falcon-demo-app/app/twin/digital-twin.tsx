'use client';

import { Failed, Hero, Kpi, Loading, Page, Panel, Segmented, num, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { type MapFlight, type MapRoute, RouteMap } from '@/components/maps/route-map';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { AlertTriangle, Compass, Pause, Play } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';

type Zone = { zone_id: string; zone_name: string; zone_type: string; terminal: string; x: number; y: number; w: number; h: number; capacity: number };
type Gate = { gate_id: string; concourse: string; zone_id: string; gx: number; gy: number; max_aircraft: string; flight_no: string | null; direction: string | null; route_code: string | null; etd: string | null; status: string | null; pax_booked: number | null; gate_conflict: boolean | null; gate_state: string };
type Reading = { ts: string; zone_id: string; occupancy: number; occupancy_pct: number | null; queue_min: number | null; belt_load_pct: number | null; alert: string | null };
type Twin = {
  zones: Zone[]; gates: Gate[]; history: Reading[];
  nextDeps: { zone_id: string; flight_no: string; route_code: string; dest_city: string; gate_id: string; etd: string; status: string; delay_min: number; pax_booked: number }[];
};

/* Airport frame is 1000 x 360 with runways horizontal; rotating by +30° gives the real 120°/300° runway heading (north-up). */
const ROT = 30;
const CX = 500;
const CY = 180;
const VIEWBOX = '-30 -236 1060 830';

function zoneColor(z: Zone, r?: Reading) {
  if (!r) return 'color-mix(in oklab, var(--panel-foreground) 10%, var(--panel))';
  let v = (r.occupancy_pct ?? 0) / 100;
  if (z.zone_type === 'security' || z.zone_type === 'immigration' || z.zone_type === 'checkin') v = Math.max(v * 0.6, (r.queue_min ?? 0) / 30);
  if (z.zone_type === 'baggage') v = (r.belt_load_pct ?? 0) / 100;
  if (r.alert) return 'var(--risk)';
  if (v >= 0.8) return 'color-mix(in oklab, var(--risk) 65%, var(--signal))';
  if (v >= 0.55) return 'var(--signal)';
  return 'var(--flow)';
}

const GATE_COLOR: Record<string, string> = { Occupied: 'var(--signal)', Assigned: 'var(--flow)', Conflict: 'var(--risk)', Free: 'color-mix(in oklab, var(--panel-foreground) 30%, transparent)' };

/** Upright label inside the rotated airport group. */
function Label({ x, y, children, size = 11, weight = 600, fill = 'var(--panel-foreground)', opacity = 0.9 }: { x: number; y: number; children: React.ReactNode; size?: number; weight?: number; fill?: string; opacity?: number }) {
  return (
    <text x={x} y={y} transform={`rotate(${-ROT} ${x} ${y})`} fontSize={size} fontWeight={weight} fill={fill} opacity={opacity} textAnchor="middle" dominantBaseline="middle" style={{ pointerEvents: 'none' }}>
      {children}
    </text>
  );
}

/** Wide-body silhouette pointing "up" (nose at -y). */
function Aircraft({ x, y, rot = 0, color, scale = 1, pulse = false }: { x: number; y: number; rot?: number; color: string; scale?: number; pulse?: boolean }) {
  return (
    <g transform={`translate(${x},${y}) rotate(${rot}) scale(${scale})`} className={pulse ? 'animate-pulse' : undefined}>
      <path d="M0 -9 C1.2 -9 1.6 -7 1.6 -5 L1.6 -2 L9 2 L9 3.6 L1.6 2 L1.4 6 L4 8 L4 9.2 L0 8.4 L-4 9.2 L-4 8 L-1.4 6 L-1.6 2 L-9 3.6 L-9 2 L-1.6 -2 L-1.6 -5 C-1.6 -7 -1.2 -9 0 -9 Z" fill={color} stroke="var(--panel)" strokeWidth={0.5} />
    </g>
  );
}

function Runway({ y, h, left, right }: { y: number; h: number; left: string; right: string }) {
  const x0 = 40;
  const x1 = 960;
  return (
    <g>
      <rect x={x0} y={y} width={x1 - x0} height={h} rx={2} fill="#2a2f3a" stroke="#454c5c" strokeWidth={0.6} />
      <line x1={x0 + 40} x2={x1 - 40} y1={y + h / 2} y2={y + h / 2} stroke="#e9e6dc" strokeWidth={1} strokeDasharray="14 10" opacity={0.75} />
      {[0, 1].map((side) => (
        <g key={side}>
          {Array.from({ length: 6 }, (_, i) => (
            <rect key={i} x={side ? x1 - 14 : x0 + 6} y={y + 2.5 + i * ((h - 5) / 6)} width={8} height={(h - 5) / 6 - 1.2} fill="#e9e6dc" opacity={0.8} />
          ))}
        </g>
      ))}
      <Label x={x0 + 30} y={y + h / 2} size={9} weight={700} fill="#e9e6dc">{left}</Label>
      <Label x={x1 - 30} y={y + h / 2} size={9} weight={700} fill="#e9e6dc">{right}</Label>
    </g>
  );
}

function AirportMap({ data, readings, selected, onSelect, live }: { data: Twin; readings: Map<string, Reading>; selected: string | null; onSelect: (z: string | null) => void; live: boolean }) {
  // Passenger dots: deterministic per zone, count from occupancy, jitter changes per reading so they drift.
  const dots = useMemo(() => {
    const out: { id: string; x: number; y: number }[] = [];
    for (const z of data.zones) {
      if (z.capacity <= 0 || ['runway', 'apron'].includes(z.zone_type)) continue;
      const r = readings.get(z.zone_id);
      const n = Math.min(40, Math.round(((r?.occupancy_pct ?? 0) / 100) * (z.w * z.h) / 160));
      for (let i = 0; i < n; i++) out.push({ id: `${z.zone_id}-${i}`, x: z.x + 3 + Math.random() * (z.w - 6), y: z.y + 3 + Math.random() * (z.h - 6) });
    }
    return out;
  }, [data.zones, readings]);

  return (
    <svg viewBox={VIEWBOX} className="block w-full" role="img" aria-label={t('Dubai International (DXB) airport digital twin')}>
      <defs>
        <pattern id="sand" width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="color-mix(in oklab, #3a2f1c 35%, var(--panel))" />
          <circle cx="1" cy="1" r="0.5" fill="#8a7448" opacity="0.25" />
        </pattern>
      </defs>
      <rect x={-30} y={-236} width={1060} height={830} fill="url(#sand)" />
      <g transform={`rotate(${ROT} ${CX} ${CY})`}>
        {/* airfield boundary + aprons */}
        <rect x={0} y={-10} width={1000} height={380} rx={18} fill="color-mix(in oklab, var(--panel-foreground) 6%, var(--panel))" stroke="color-mix(in oklab, var(--panel-foreground) 18%, transparent)" strokeDasharray="4 4" />
        <rect x={50} y={70} width={900} height={240} rx={10} fill="color-mix(in oklab, var(--panel-foreground) 9%, var(--panel))" />

        <Runway y={20} h={22} left="12L" right="30R" />
        <Runway y={318} h={22} left="12R" right="30L" />

        {/* parallel taxiways and rapid exits */}
        {[56, 304].map((ty) => (
          <line key={ty} x1={60} x2={940} y1={ty} y2={ty} stroke="#d9b13b" strokeWidth={1.1} opacity={0.55} />
        ))}
        {[160, 330, 500, 670, 840].map((tx) => (
          <g key={tx} stroke="#d9b13b" strokeWidth={0.9} opacity={0.45}>
            <line x1={tx} x2={tx + 24} y1={42} y2={56} />
            <line x1={tx} x2={tx + 24} y1={318} y2={304} />
          </g>
        ))}

        {/* gate fingers + parked aircraft */}
        {data.gates.map((g) => {
          const z = data.zones.find((zz) => zz.zone_id === g.zone_id);
          if (!z) return null;
          const top = g.gy < z.y;
          const edge = top ? z.y : z.y + z.h;
          const parked = g.gate_state !== 'Free';
          const ac = top ? g.gy - 11 : g.gy + 11;
          return (
            <g key={g.gate_id}>
              <line x1={g.gx} x2={g.gx} y1={edge} y2={g.gy} stroke="color-mix(in oklab, var(--panel-foreground) 45%, transparent)" strokeWidth={1.6} />
              {parked && <Aircraft x={g.gx} y={ac} rot={top ? 180 : 0} color={GATE_COLOR[g.gate_state]} scale={g.max_aircraft === 'A380' ? 1.05 : 0.9} pulse={g.gate_state === 'Conflict'} />}
              {!parked && <circle cx={g.gx} cy={g.gy} r={1.6} fill={GATE_COLOR.Free} />}
              <title>{`${t('Gate')} ${g.gate_id} · ${t(g.gate_state)}${g.flight_no ? ` · ${g.flight_no} ${g.route_code ?? ''} ${g.etd ?? ''}` : ''}`}</title>
            </g>
          );
        })}

        {/* zones */}
        {data.zones.filter((z) => z.zone_type !== 'runway').map((z) => {
          const r = readings.get(z.zone_id);
          const on = selected === z.zone_id;
          const isApron = z.zone_type === 'apron';
          return (
            <g key={z.zone_id} className="cursor-pointer" onClick={() => onSelect(on ? null : z.zone_id)}>
              <rect
                x={z.x} y={z.y} width={z.w} height={z.h}
                rx={z.zone_type === 'concourse' ? z.h / 2 : 4}
                fill={isApron ? 'color-mix(in oklab, var(--panel-foreground) 12%, var(--panel))' : zoneColor(z, r)}
                fillOpacity={isApron ? 1 : 0.32}
                stroke={r?.alert ? 'var(--risk)' : on ? 'var(--panel-foreground)' : zoneColor(z, r)}
                strokeWidth={on ? 2.4 : r?.alert ? 2 : 1.1}
                className={r?.alert ? 'animate-pulse' : undefined}
              />
              <Label x={z.x + z.w / 2} y={z.y + z.h / 2} size={z.w < 70 ? 7.5 : 10}>{t(z.zone_name)}</Label>
            </g>
          );
        })}

        {/* APM train line A <-> B */}
        <line x1={795} x2={795} y1={160} y2={250} stroke="var(--flow)" strokeWidth={2} strokeDasharray="3 3" opacity={0.8} />

        {/* drifting passengers */}
        {dots.map((d) => (
          <circle key={d.id} cx={d.x} cy={d.y} r={1.3} fill="var(--panel-foreground)" opacity={0.75} style={{ transition: 'cx 4.5s ease-in-out, cy 4.5s ease-in-out' }} />
        ))}

        {/* live movements: take-off on 30R (north), landing on 12R (south) */}
        {live && (
          <>
            <g>
              <Aircraft x={0} y={0} rot={-90} color="var(--signal)" scale={1.2} />
              <animateMotion dur="11s" repeatCount="indefinite" path="M 930 31 L 120 31 L -60 31" keyPoints="0;0.85;1" keyTimes="0;0.8;1" calcMode="linear" />
            </g>
            <g>
              <Aircraft x={0} y={0} rot={90} color="var(--panel-foreground)" scale={1.2} />
              <animateMotion dur="14s" begin="3s" repeatCount="indefinite" path="M -60 329 L 70 329 L 760 329" keyPoints="0;0.2;1" keyTimes="0;0.25;1" calcMode="spline" keySplines="0.2 0 0.4 1;0.1 0.6 0.3 1" />
            </g>
          </>
        )}
      </g>

      {/* north arrow + scale (outside the rotated frame) */}
      <g transform="translate(990 -200)">
        <circle r={16} fill="var(--panel)" stroke="color-mix(in oklab, var(--panel-foreground) 30%, transparent)" />
        <path d="M0 -12 L5 4 L0 1 L-5 4 Z" fill="var(--signal)" />
        <text y={26} fontSize={10} fill="var(--panel-foreground)" textAnchor="middle" fontWeight={700}>N</text>
      </g>
      <g transform="translate(0 570)">
        <line x1={0} x2={209} y1={0} y2={0} stroke="var(--panel-foreground)" strokeWidth={2} />
        <line x1={0} x2={0} y1={-4} y2={4} stroke="var(--panel-foreground)" />
        <line x1={209} x2={209} y1={-4} y2={4} stroke="var(--panel-foreground)" />
        <text x={104} y={-8} fontSize={10} fill="var(--panel-foreground)" textAnchor="middle">{t('≈ 1 km')}</text>
      </g>
      <text x={1030} y={585} fontSize={10} fill="var(--panel-foreground)" opacity={0.55} textAnchor="end">
        {t('DXB layout schematic · runways 12L/30R & 12R/30L · Terminals 1 & 3 · Concourses A–D')}
      </text>
    </svg>
  );
}

function ZoneDetail({ zone, history, deps }: { zone: Zone; history: Reading[]; deps: Twin['nextDeps'] }) {
  const series = history.filter((h) => h.zone_id === zone.zone_id);
  const last = series[series.length - 1];
  const metric = zone.zone_type === 'baggage' ? 'belt_load_pct' : ['security', 'immigration', 'checkin'].includes(zone.zone_type) ? 'queue_min' : 'occupancy_pct';
  const metricLabel = metric === 'belt_load_pct' ? t('Belt load %') : metric === 'queue_min' ? t('Queue (min)') : t('Occupancy %');
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Kpi label={t('Passengers')} value={num(last?.occupancy)} hint={zone.capacity ? t('of {c} capacity', { c: num(zone.capacity) }) : undefined} />
        <Kpi label={metricLabel} value={last ? Number(last[metric] ?? 0).toFixed(0) : '—'} />
        <Kpi label={t('Terminal')} value={zone.terminal} />
      </div>
      <div className="h-24">
        {series.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series}>
              <YAxis hide domain={[0, 'auto']} />
              <Tooltip contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} labelFormatter={(_, p) => String(p?.[0]?.payload?.ts ?? '')} />
              <Area dataKey={metric} name={metricLabel} stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.2} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        ) : <p className="text-xs text-muted-foreground">{t('Turn LIVE on to build up the 30-minute history.')}</p>}
      </div>
      {last?.alert && (
        <p className="flex items-center gap-2 rounded-md border border-risk/40 bg-risk/10 px-3 py-2 text-sm text-risk">
          <AlertTriangle className="h-4 w-4" />{t(last.alert.replace(/ - \d+ late departures$/, ' - late departures'))}
        </p>
      )}
      {zone.zone_type === 'concourse' && (
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('Next departures')}</p>
          <ul className="space-y-1">
            {deps.filter((d) => d.zone_id === zone.zone_id).map((d) => (
              <li key={d.flight_no} className="flex items-center gap-2 text-xs">
                <span className="w-12 font-semibold tabular">{d.etd}</span>
                <span className="w-14 tabular">{d.flight_no}</span>
                <span className="flex-1 truncate">{t(d.dest_city)} · {t('Gate')} {d.gate_id}</span>
                <span className={cn('tabular', d.delay_min >= 15 ? 'text-risk' : 'text-muted-foreground')}>{d.delay_min >= 15 ? `+${d.delay_min}` : t(d.status)}</span>
              </li>
            ))}
            {!deps.some((d) => d.zone_id === zone.zone_id) && <li className="text-xs text-muted-foreground">{t('No departures in the next 4 hours.')}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

export function DigitalTwin() {
  const [view, setView] = useUrlParam('view', 'airport');
  const { live, tick, feed } = useLive();
  const q = useApi<Twin>('/api/twin', { key: [tick] });
  const ov = useApi<{ routes: MapRoute[] }>('/api/overview');
  const fl = useApi<{ flights: MapFlight[] }>('/api/flights', { key: [Math.floor(tick / 3)] });
  const [selected, setSelected] = useState<string | null>('S3');
  const [replayIdx, setReplayIdx] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const d = q.data;

  const stamps = useMemo(() => [...new Set((d?.history ?? []).map((h) => h.ts))], [d]);
  const ts = replayIdx == null ? stamps[stamps.length - 1] : stamps[Math.min(replayIdx, stamps.length - 1)];
  const readings = useMemo(() => {
    const m = new Map<string, Reading>();
    for (const h of d?.history ?? []) if (h.ts === ts) m.set(h.zone_id, h);
    return m;
  }, [d, ts]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setReplayIdx((i) => {
      const n = (i ?? 0) + 1;
      if (n >= stamps.length) { setPlaying(false); return null; }
      return n;
    }), 700);
    return () => clearInterval(id);
  }, [playing, stamps.length]);

  const zone = d?.zones.find((z) => z.zone_id === selected) ?? null;
  const gateCounts = (d?.gates ?? []).reduce<Record<string, number>>((a, g) => ({ ...a, [g.gate_state]: (a[g.gate_state] ?? 0) + 1 }), {});
  const airborne = (fl.data?.flights ?? []).filter((f) => f.status === 'Airborne');

  return (
    <Page>
      <Hero
        eyebrow={t('Digital twin · DXB')}
        title={view === 'airport' ? t('Dubai International, live') : t('The Falcon network in the air')}
        lede={view === 'airport'
          ? t('Runways at their real 12/30 heading, Terminals 1 and 3 and Concourses A–D. Zones colour by live occupancy, queues and belt load; aircraft sit on the gates assigned in Snowflake.')
          : t('Every route from DXB as a great circle on a real world map, with each airborne Falcon flight positioned from its schedule and delay.')}
        actions={<Segmented label={t('View')} value={view} onChange={setView} options={[{ value: 'airport', label: t('DXB airport') }, { value: 'network', label: t('Route network') }]} />}
      />
      {q.error && <Failed error={q.error} />}

      {view === 'airport' ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
          <Panel bodyClassName="p-3">
            <div className="overflow-hidden rounded-xl bg-panel">
              {d ? <AirportMap data={d} readings={readings} selected={selected} onSelect={setSelected} live={live && replayIdx == null} /> : <Loading h={520} />}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 px-1 text-xs text-muted-foreground">
              <button onClick={() => { if (playing) setPlaying(false); else { setReplayIdx(0); setPlaying(true); } }} className="flex items-center gap-1 rounded-md border px-2 py-1 hover:text-foreground" disabled={stamps.length < 2}>
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{t('Replay 30 min')}
              </button>
              <input type="range" min={0} max={Math.max(0, stamps.length - 1)} value={replayIdx ?? Math.max(0, stamps.length - 1)} onChange={(e) => { setPlaying(false); setReplayIdx(Number(e.target.value)); }} className="w-48 accent-[var(--primary)]" disabled={stamps.length < 2} />
              <span className="tabular">{ts ?? '—'} {replayIdx == null ? `· ${t('live')}` : ''}</span>
              {replayIdx != null && <button onClick={() => { setPlaying(false); setReplayIdx(null); }} className="underline">{t('Back to live')}</button>}
              <span className="ml-auto flex flex-wrap items-center gap-3">
                {['Occupied', 'Assigned', 'Conflict', 'Free'].map((s) => (
                  <span key={s} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: GATE_COLOR[s] }} />{t(s)} {gateCounts[s] ?? 0}</span>
                ))}
              </span>
            </div>
          </Panel>

          <div className="space-y-6">
            <Panel title={zone ? t(zone.zone_name) : t('Select a zone')} subtitle={zone ? t(zone.zone_type) : t('Click any concourse, checkpoint or hall on the map')}>
              {d && zone ? <ZoneDetail zone={zone} history={d.history} deps={d.nextDeps} /> : <Loading h={160} />}
            </Panel>
            <Panel title={t('Open alerts')} subtitle={t('Security > 25 min, belt jam, delay cascade')}>
              <ul className="space-y-2">
                {(feed?.alerts ?? []).slice(0, 6).map((a) => (
                  <li key={`${a.zone_id}-${a.alert}`}>
                    <button onClick={() => setSelected(a.zone_id)} className="flex w-full items-start gap-2 rounded-md border border-risk/30 bg-risk/5 px-3 py-2 text-left text-xs">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-risk" />
                      <span className="flex-1"><span className="font-semibold">{t(a.zone_name)}</span> · {t(a.alert.replace(/ - \d+ late departures$/, ' - late departures'))}</span>
                      <span className="tabular text-muted-foreground">{a.ts}</span>
                    </button>
                  </li>
                ))}
                {feed && !feed.alerts.length && <li className="text-sm text-muted-foreground">{t('All clear — no open alerts.')}</li>}
              </ul>
              {gateCounts.Conflict ? (
                <Link href="/ops" className="mt-3 inline-block text-xs font-semibold text-primary underline">{t('{n} gate conflicts — resolve in Operations →', { n: gateCounts.Conflict })}</Link>
              ) : null}
            </Panel>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
          <Panel bodyClassName="p-3">
            {ov.data ? <RouteMap routes={ov.data.routes} flights={fl.data?.flights ?? []} height={640} /> : <Loading h={480} />}
          </Panel>
          <Panel title={t('Airborne now')} subtitle={t('{n} Falcon flights in the air', { n: airborne.length })} bodyClassName="max-h-[600px] overflow-auto">
            <ul className="space-y-2.5">
              {airborne.map((f) => (
                <li key={f.flight_no} className="text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold tabular">{f.flight_no} · {f.direction === 'DEP' ? `DXB → ${f.dest_iata}` : `${f.dest_iata} → DXB`}</span>
                    <span className={cn('tabular', f.delay_min >= 15 ? 'text-risk' : 'text-muted-foreground')}>{f.delay_min >= 15 ? `+${f.delay_min} ${t('min')}` : t('on time')}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded bg-secondary">
                    <div className="h-1.5 rounded bg-primary" style={{ width: `${(f.direction === 'DEP' ? Number(f.progress) : 1 - Number(f.progress)) * 100}%` }} />
                  </div>
                </li>
              ))}
              {fl.data && !airborne.length && <li className="text-sm text-muted-foreground">{t('No flights airborne right now.')}</li>}
            </ul>
            <p className="mt-4 flex items-center gap-1 text-[11px] text-muted-foreground"><Compass className="h-3 w-3" />{t('Basemap: Natural Earth, great-circle routes')}</p>
          </Panel>
        </div>
      )}
    </Page>
  );
}
