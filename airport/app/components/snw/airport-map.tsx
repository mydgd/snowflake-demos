'use client';

/**
 * Airport Map — the core page. Polls /api/map (live) or fetches a fixed time (scrub mode).
 * Live aircraft positions are extrapolated between polls from the replay clock: the clock ticks
 * SPEED_X sim-minutes per real minute, so sim time = SIM_TS + (seconds since tick) × SPEED_X.
 */
import { useCopilot } from '@/components/snw/copilot';
import { useT, type MsgKey } from '@/lib/i18n';
import { FlightDrawer } from '@/components/snw/flight-drawer';
import {
  AircraftGlyph,
  GATE_BY_ID,
  GEO,
  along,
  anchor,
  approachPath,
  standPos,
  takeoffPath,
  taxiInPath,
  taxiOutPath,
  MapBase,
  type Pt,
} from '@/components/snw/map-base';
import { Badge, Dot, ErrorNote, fmtInt, fromMs, GATE_META, type GateState, hhmm, LoadingBlock, StatusBadge, toMs } from '@/components/snw/ui-kit';
import { cn } from '@/lib/utils';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock3, Luggage, Plane, Radio, Sparkles, Users, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

export type MapFlight = {
  id: string; no: string; airline: string; airlineName: string; dir: 'DEP' | 'ARR'; other: string; type: string; body: string;
  gate: string; runway: string; pax: number; delayCode: string | null; sched: string; est: string; blk: string; rwy: string;
  occFrom: string; occTo: string; estDelay: number; status: string;
};
type MapData = {
  t: string; clock: { simTs: string; speed: number }; live: boolean; tickAgeSec: number;
  flights: MapFlight[]; zones: Record<string, number>; flows: { src: string; dst: string; bags: number }[];
  queues: { id: string; type: string; terminal: string; length: number; wait: number; lanes: number }[];
};

const MIN = 60_000;
const LAYERS = ['flights', 'baggage', 'queues'] as const;
type Layer = (typeof LAYERS)[number];

function gateStates(flights: MapFlight[], t: string) {
  const at: Record<string, MapFlight[]> = {};
  const next: Record<string, MapFlight> = {};
  for (const f of flights) {
    if (f.occFrom <= t && f.occTo > t) (at[f.gate] ??= []).push(f);
    else if (f.occFrom > t && (!next[f.gate] || f.occFrom < next[f.gate].occFrom)) next[f.gate] = f;
  }
  const state: Record<string, GateState> = {};
  for (const g of GEO.gates) {
    const here = at[g.id] ?? [];
    if (here.length === 0) state[g.id] = 'FREE';
    else if (here.length > 1) state[g.id] = 'CONFLICT';
    else if (here[0].status === 'BOARDING' || here[0].status === 'GATE_CLOSED') state[g.id] = 'BOARDING';
    else if (here[0].estDelay >= 15) state[g.id] = 'DELAYED';
    else state[g.id] = 'OCCUPIED';
  }
  return { at, next, state };
}

/** Where every aircraft is at sim time `now` (ms). Parked aircraft sit on their stand. */
function aircraftAt(flights: MapFlight[], now: number) {
  const out: { f: MapFlight; x: number; y: number; heading: number; moving: boolean }[] = [];
  for (const f of flights) {
    const blk = toMs(f.blk);
    const rwy = toMs(f.rwy);
    let pos: { x: number; y: number; heading: number } | null = null;
    let moving = true;
    if (f.dir === 'DEP') {
      if (now >= blk - 45 * MIN && now < blk) {
        const [x, y] = standPos(f.gate);
        pos = { x, y, heading: 0 };
        moving = false;
      } else if (now >= blk && now < rwy) pos = along(taxiOutPath(f.gate, f.runway), (now - blk) / (rwy - blk));
      else if (now >= rwy && now < rwy + 2 * MIN) {
        const p = (now - rwy) / (2 * MIN);
        pos = along(takeoffPath(f.runway), p * p);
      }
    } else {
      if (now >= rwy - 15 * MIN && now < rwy) pos = along(approachPath(f.runway), (now - (rwy - 15 * MIN)) / (15 * MIN));
      else if (now >= rwy && now < blk) pos = along(taxiInPath(f.gate, f.runway), (now - rwy) / (blk - rwy));
      else if (now >= blk && now < blk + 30 * MIN) {
        const [x, y] = standPos(f.gate);
        pos = { x, y, heading: 180 };
        moving = false;
      }
    }
    if (pos) out.push({ f, ...pos, moving });
  }
  return out;
}

function curve(a: Pt, b: Pt): string {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const k = 0.1;
  return `M${a[0]} ${a[1]} Q${mx - dy * k} ${my + dx * k} ${b[0]} ${b[1]}`;
}

export function AirportMap() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { ask } = useCopilot();
  const { t: tr } = useT();

  const t = params.get('t'); // null = live
  const layerParam = params.get('layers');
  const layers = new Set<Layer>(layerParam ? (layerParam.split(',').filter((l) => (LAYERS as readonly string[]).includes(l)) as Layer[]) : LAYERS);
  const selectedGate = params.get('gate');
  const [drawerFlight, setDrawerFlight] = useState<string | null>(null);

  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false });
  };

  const { data, error, isPending, dataUpdatedAt } = useQuery<MapData>({
    queryKey: ['map', t],
    refetchInterval: t ? false : 15_000,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const r = await fetch(`/api/map${t ? `?t=${encodeURIComponent(t)}` : ''}`);
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? 'Map request failed');
      return body;
    },
  });

  // Animation clock (sim ms), ~10 fps in live mode.
  const [, setFrame] = useState(0);
  useEffect(() => {
    if (t) return;
    const id = setInterval(() => setFrame((n) => n + 1), 100);
    return () => clearInterval(id);
  }, [t]);
  let simNow = 0;
  if (data) {
    simNow = toMs(data.t);
    if (data.live) {
      const realSec = data.tickAgeSec + (Date.now() - dataUpdatedAt) / 1000;
      simNow += Math.min(Math.max(realSec, 0), 60) * data.clock.speed * 1000;
    }
  }

  // Slider (minutes since midnight), debounced into the URL.
  const clockMin = data ? toMs(data.clock.simTs) : 0;
  const dayStart = data ? toMs(`${data.clock.simTs.slice(0, 10)}T00:00:00`) : 0;
  const [slider, setSlider] = useState<number | null>(null);
  useEffect(() => setSlider(null), [t]);
  useEffect(() => {
    if (slider === null || !data) return;
    const id = setTimeout(() => {
      const ms = dayStart + slider * MIN;
      setParam({ t: ms >= clockMin ? null : fromMs(ms).slice(0, 16) });
    }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slider]);

  if (error && !data) return <ErrorNote error={error} />;
  if (isPending || !data) return <LoadingBlock className="h-[640px]" />;

  const gs = gateStates(data.flights, data.t);
  const planes = layers.has('flights') ? aircraftAt(data.flights, simNow) : [];
  const counts = Object.values(gs.state).reduce<Record<string, number>>((m, s) => ((m[s] = (m[s] ?? 0) + 1), m), {});
  const moving = planes.filter((p) => p.moving).length;
  const bagsInZones = Object.values(data.zones).reduce((s, v) => s + v, 0);
  const sliderMax = Math.round((clockMin - dayStart) / MIN);
  const sliderVal = slider ?? Math.round((toMs(data.t) - dayStart) / MIN);
  const shownTime = data.live ? fromMs(simNow) : data.t;
  const sel = selectedGate ? GATE_BY_ID[selectedGate] : null;

  return (
    <div className="space-y-4">
      {/* control strip */}
      <div className="glass flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <div className="flex items-center gap-2">
          {data.live ? (
            <Badge color="var(--ok)"><Radio className="h-3 w-3" /> {tr('map.live')}</Badge>
          ) : (
            <Badge color="var(--warn)">{tr('map.scrub')}</Badge>
          )}
          <span className="num text-2xl font-semibold">{hhmm(shownTime)}</span>
        </div>
        <div className="flex min-w-[220px] flex-1 items-center gap-3">
          <Clock3 className="h-4 w-4 shrink-0 text-muted-foreground" />
          <label htmlFor="time-slider" className="sr-only">{tr('map.slider')}</label>
          <input
            id="time-slider"
            type="range"
            min={300}
            max={sliderMax}
            step={5}
            value={sliderVal}
            onChange={(e) => setSlider(Number(e.target.value))}
            className="h-2 w-full cursor-pointer accent-[var(--brand)]"
          />
          <span className="num w-12 shrink-0 text-sm text-muted-foreground">{String(Math.floor(sliderVal / 60)).padStart(2, '0')}:{String(sliderVal % 60).padStart(2, '0')}</span>
          {!data.live && (
            <button type="button" onClick={() => setParam({ t: null })} className="shrink-0 rounded-full bg-brand px-3 py-1 text-xs font-semibold text-[#06121a]">
              {tr('map.backLive')}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('map.layers')}>
          {([
            ['flights', 'map.layer.flights', Plane],
            ['baggage', 'map.layer.baggage', Luggage],
            ['queues', 'map.layer.queues', Users],
          ] as const).map(([id, label, Icon]) => {
            const on = layers.has(id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const next = new Set(layers);
                  if (on) next.delete(id);
                  else next.add(id);
                  setParam({ layers: next.size === LAYERS.length ? null : [...next].join(',') || 'none' });
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  on ? 'border-transparent text-brand' : 'text-muted-foreground hover:bg-muted',
                )}
                style={on ? { background: 'color-mix(in oklab, var(--brand) 15%, transparent)' } : undefined}
              >
                <Icon className="h-3.5 w-3.5" /> {tr(label as MsgKey)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        {/* MAP */}
        <div className="glass min-w-0 overflow-hidden p-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pb-2 pt-1 text-xs text-muted-foreground">
            {(Object.keys(GATE_META) as GateState[]).map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <Dot color={GATE_META[s].color} /> {tr(`gate.${s}`)} <b className="num text-foreground">{counts[s] ?? 0}</b>
              </span>
            ))}
            <span className="ml-auto inline-flex items-center gap-1.5"><Plane className="h-3.5 w-3.5" /> <b className="num text-foreground">{moving}</b> {tr('map.moving')}</span>
            <span className="inline-flex items-center gap-1.5"><Luggage className="h-3.5 w-3.5" /> <b className="num text-foreground">{fmtInt(bagsInZones)}</b> {tr('map.bagsInZones')}</span>
          </div>
          <div className="overflow-x-auto">
            <MapBase className="h-auto w-full min-w-[760px]" ariaLabel={tr('map.aria', { time: hhmm(shownTime), conflicts: counts.CONFLICT ?? 0, moving })}>
              {/* baggage flows + zone heat */}
              {layers.has('baggage') && (
                <g>
                  {data.flows.slice(0, 14).map((fl) => {
                    const a = anchor(fl.src);
                    const b = anchor(fl.dst);
                    if (!a || !b) return null;
                    const w = Math.min(9, 1 + Math.sqrt(fl.bags) / 2.2);
                    return (
                      <path key={fl.src + fl.dst} d={curve(a, b)} fill="none" stroke="var(--brand)" strokeOpacity={0.5} strokeWidth={w} strokeLinecap="round" strokeDasharray="2 10" className="animate-flow">
                        <title>{tr('map.flowTitle', { src: fl.src, dst: fl.dst, n: fl.bags })}</title>
                      </path>
                    );
                  })}
                  {GEO.zones.map((z) => {
                    const bags = data.zones[z.id] ?? 0;
                    if (!bags) return null;
                    // backlog vs 15 min of throughput; make-up carousels store bags until loading, so use storage instead
                    const ratio = bags / Math.max(1, z.type === 'MAKEUP' ? z.capacity / 2.5 : z.capacity / 4);
                    const color = ratio > 1 ? 'var(--risk)' : ratio > 0.6 ? 'var(--warn)' : 'var(--ok)';
                    return (
                      <g key={z.id}>
                        <circle cx={z.x} cy={z.y} r={12 + Math.min(28, Math.sqrt(bags) * 1.6)} fill={color} opacity={0.22} />
                        {ratio > 1 && <circle cx={z.x} cy={z.y} r={16} fill="none" stroke={color} strokeWidth={2} className="animate-pulse-ring" />}
                        <text x={z.x} y={z.y - (z.type === 'RECLAIM' ? 18 : 22)} textAnchor="middle" fontSize={11} fontWeight={700} fill={color} style={{ paintOrder: 'stroke', stroke: 'var(--map-bg)', strokeWidth: 3 }}>
                          {fmtInt(bags)}
                        </text>
                        <title>{tr('map.zoneTitle', { name: z.name, n: bags, cap: z.capacity })}</title>
                      </g>
                    );
                  })}
                </g>
              )}

              {/* passenger queues */}
              {layers.has('queues') &&
                data.queues.map((qu) => {
                  const cp = GEO.checkpoints.find((c) => c.id === qu.id);
                  if (!cp) return null;
                  const color = qu.wait > 25 ? 'var(--risk)' : qu.wait > 15 ? 'var(--warn)' : 'var(--ok)';
                  return (
                    <g key={qu.id}>
                      {qu.wait > 25 && <circle cx={cp.x} cy={cp.y} r={14} fill="none" stroke={color} strokeWidth={2} className="animate-pulse-ring" />}
                      <rect x={cp.x - 46} y={cp.y - 13} width={92} height={26} rx={13} fill="var(--card)" stroke={color} strokeWidth={1.5} />
                      <text x={cp.x} y={cp.y + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill={color}>
                        {qu.type === 'SECURITY' ? 'SEC' : 'CHK'} {Math.round(qu.wait)}m · {qu.length}
                      </text>
                      <title>{tr('map.queueTitle', { id: qu.id, n: qu.length, wait: qu.wait, lanes: qu.lanes })}</title>
                    </g>
                  );
                })}

              {/* gates */}
              {GEO.gates.map((g) => {
                const s = gs.state[g.id];
                const color = GATE_META[s].color;
                const isSel = selectedGate === g.id;
                return (
                  <g key={g.id} onClick={() => setParam({ gate: isSel ? null : g.id })} style={{ cursor: 'pointer' }} role="button" aria-label={tr('map.gateAria', { id: g.id, state: tr(`gate.${s}`) })}>
                    {s === 'CONFLICT' && <circle cx={g.x} cy={g.y} r={10} fill="none" stroke={color} strokeWidth={2} className="animate-pulse-ring" />}
                    <rect x={g.x - 8} y={g.y - 8} width={16} height={16} rx={4} fill={color} stroke={isSel ? 'var(--foreground)' : 'var(--map-bg)'} strokeWidth={isSel ? 2.5 : 1.5} />
                    <rect x={g.x - 16} y={g.y - 16} width={32} height={32} fill="transparent" />
                  </g>
                );
              })}

              {/* aircraft */}
              {planes.map(({ f, x, y, heading, moving: mv }) => (
                <AircraftGlyph
                  key={f.id}
                  x={x}
                  y={y}
                  heading={heading}
                  scale={f.body === 'WIDE' ? 1.25 : 0.95}
                  color={mv ? (f.dir === 'DEP' ? 'var(--brand)' : 'var(--violet)') : 'var(--foreground)'}
                  label={mv ? f.no : undefined}
                  onClick={() => setDrawerFlight(f.id)}
                />
              ))}
            </MapBase>
          </div>
        </div>

        {/* GATE PANEL */}
        <aside className="glass min-w-0 p-5">
          {!sel ? (
            <GateOverview gs={gs} onPick={(g) => setParam({ gate: g })} />
          ) : (
            <GatePanel
              key={sel.id}
              gateId={sel.id}
              state={gs.state[sel.id]}
              flights={data.flights.filter((f) => f.gate === sel.id && f.occTo > data.t).sort((a, b) => a.occFrom.localeCompare(b.occFrom)).slice(0, 5)}
              allFlights={data.flights}
              t={data.t}
              live={data.live}
              onClose={() => setParam({ gate: null })}
              onOpenFlight={setDrawerFlight}
              onAsk={ask}
              onChanged={() => queryClient.invalidateQueries()}
            />
          )}
        </aside>
      </div>
      <FlightDrawer flightId={drawerFlight} onClose={() => setDrawerFlight(null)} />
    </div>
  );
}

function GateOverview({ gs, onPick }: { gs: ReturnType<typeof gateStates>; onPick: (g: string) => void }) {
  const { t: tr } = useT();
  const hot = GEO.gates.filter((g) => gs.state[g.id] === 'CONFLICT' || gs.state[g.id] === 'DELAYED');
  return (
    <div>
      <h2 className="text-[15px] font-semibold">{hot.length ? tr('map.attention', { n: hot.length }) : tr('map.nominal')}</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">{tr('map.clickGate')}</p>
      <ul className="mt-4 space-y-2">
        {hot.map((g) => {
          const s = gs.state[g.id];
          const here = gs.at[g.id] ?? [];
          return (
            <li key={g.id}>
              <button type="button" onClick={() => onPick(g.id)} className="flex w-full items-center gap-3 rounded-xl border bg-muted/50 px-3 py-2.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="num w-8 font-semibold">{g.id}</span>
                <Badge color={GATE_META[s].color}>{tr(`gate.${s}`)}</Badge>
                <span className="min-w-0 flex-1 truncate text-right text-muted-foreground">{here.map((f) => f.no).join(' · ')}</span>
              </button>
            </li>
          );
        })}
        {hot.length === 0 && <li className="rounded-xl border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">{tr('map.noHot')}</li>}
      </ul>
    </div>
  );
}

function GatePanel({
  gateId, state, flights, allFlights, t, live, onClose, onOpenFlight, onAsk, onChanged,
}: {
  gateId: string; state: GateState; flights: MapFlight[]; allFlights: MapFlight[]; t: string; live: boolean;
  onClose: () => void; onOpenFlight: (id: string) => void; onAsk: (q: string) => void; onChanged: () => void;
}) {
  const g = GATE_BY_ID[gateId];
  const { t: tr } = useT();
  const conflict = state === 'CONFLICT' ? flights.filter((f) => f.occFrom <= t && f.occTo > t) : [];
  // In a conflict move the later arrival on stand; otherwise offer the next flight to use this gate.
  const mover = conflict.length > 1 ? conflict[conflict.length - 1] : flights.find((f) => f.occFrom > t);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: string; message: string; free_gates_in_window?: string } | null>(null);

  // Free gates during the mover's window, from the flights the map already has.
  const freeGates = mover
    ? GEO.gates
        .filter((gg) => gg.id !== gateId && (mover.body === 'NARROW' || gg.maxBody === 'WIDE'))
        .filter((gg) => !allFlights.some((f) => f.gate === gg.id && f.id !== mover.id && f.occFrom < mover.occTo && f.occTo > mover.occFrom))
        .map((gg) => gg.id)
    : [];

  async function reassign() {
    if (!mover || !target) return;
    if (!window.confirm(tr('map.confirm', { no: mover.no, from: gateId, to: target }))) return;
    setBusy(true);
    try {
      const r = await fetch('/api/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'reassign', flightNo: mover.no, gate: target, reason: `Resolved from Airport Map (${gateId} ${state.toLowerCase()})` }),
      });
      const body = await r.json();
      setResult(r.ok ? body : { status: 'ERROR', message: body.error ?? tr('common.requestFailed') });
      if (r.ok && body.status === 'OK') onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            {tr('map.gate', { id: gateId })} <Badge color={GATE_META[state].color}>{tr(`gate.${state}`)}</Badge>
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {g.type === 'REMOTE' ? tr('map.remote') : tr('map.pierTerminal', { pier: g.pier, t: g.terminal.slice(1) })} · {g.maxBody === 'WIDE' ? tr('map.wide') : tr('map.narrow')}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={tr('map.closePanel')} className="rounded-lg p-1 text-muted-foreground hover:bg-muted">
          <X className="h-4 w-4" />
        </button>
      </div>

      <h3 className="label mt-5">{tr('map.onGate')}</h3>
      <ul className="mt-2 space-y-2">
        {flights.length === 0 && <li className="rounded-xl border border-dashed px-3 py-5 text-center text-sm text-muted-foreground">{tr('map.nothing')}</li>}
        {flights.map((f) => {
          const now = f.occFrom <= t && f.occTo > t;
          return (
            <li key={f.id}>
              <button type="button" onClick={() => onOpenFlight(f.id)} className={cn('w-full rounded-xl border px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', now ? 'bg-muted/70' : '')}>
                <div className="flex items-center justify-between gap-2">
                  <b>{f.no}</b>
                  <StatusBadge status={f.status} />
                </div>
                <div className="num mt-1 flex justify-between text-xs text-muted-foreground">
                  <span>{f.dir === 'DEP' ? `→ ${f.other}` : `← ${f.other}`} · {f.type} · {f.pax} {tr('common.pax')}</span>
                  <span>
                    {hhmm(f.occFrom)}–{hhmm(f.occTo)}
                    {f.estDelay >= 15 && <b className="ml-1 text-warn">+{f.estDelay}′</b>}
                  </span>
                </div>
              </button>
            </li>
          );
        })}
      </ul>

      {mover && (
        <div className="mt-5 rounded-xl border p-3">
          <h3 className="text-sm font-semibold">{conflict.length > 1 ? tr('map.resolve', { no: mover.no }) : tr('map.reassignTitle', { no: mover.no })}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {tr('map.freeGates', { from: hhmm(mover.occFrom), to: hhmm(mover.occTo), wide: mover.body === 'WIDE' ? tr('map.wideSuffix') : '', list: freeGates.slice(0, 8).join(', ') || tr('map.noneInView') })}
          </p>
          <div className="mt-3 flex gap-2">
            <label htmlFor="target-gate" className="sr-only">{tr('map.target')}</label>
            <select id="target-gate" value={target} onChange={(e) => setTarget(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm">
              <option value="">{tr('map.choose')}</option>
              {freeGates.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
            <button type="button" disabled={!target || busy || !live} onClick={reassign} className="h-9 rounded-lg bg-brand px-3 text-sm font-semibold text-[#06121a] disabled:opacity-40" title={live ? undefined : tr('map.returnLive')}>
              {busy ? tr('map.moving2') : tr('map.reassign')}
            </button>
          </div>
          {result && (
            <p className={cn('mt-2 text-xs', result.status === 'OK' ? 'text-ok' : 'text-risk')}>
              {result.message}
              {result.free_gates_in_window ? tr('map.free', { list: result.free_gates_in_window }) : ''}
            </p>
          )}
          <button
            type="button"
            onClick={() =>
              onAsk(
                conflict.length > 1
                  ? tr('map.askConflict', { gate: gateId, flights: conflict.map((f) => f.no).join(tr('map.and')), no: mover.no })
                  : tr('map.askStay', { no: mover.no, gate: gateId }),
              )
            }
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
          >
            <Sparkles className="h-3.5 w-3.5" /> {tr('common.askCopilot')}
          </button>
        </div>
      )}
    </div>
  );
}
