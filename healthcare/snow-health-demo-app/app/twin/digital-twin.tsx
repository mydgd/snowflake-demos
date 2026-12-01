'use client';

import { CHART_THEME } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, Select, num, occColor, pct, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { EVENT_STYLE } from '@/app/command-center';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { AlertTriangle, Ambulance, History, Radio } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';

type Zone = {
  zone_id: string; zone_name: string; zone_type: string; dept_id: number | null; dept: string | null;
  x: number; y: number; w: number; h: number;
  occ: number | null; patients: number | null; waiting: number | null; wait_min: number | null; fill: number | null; alert: string | null; ts: string | null;
  capacity: number | null; overflow: number | null; occupied: number | null; nurses: number | null; nurse_gap: number | null; projected: number | null; priority: string | null;
};
type Snap = { ts: string; zone_id: string; occ: number; patients: number; waiting: number; wait_min: number | null; fill: number | null; alert: string | null };
type Twin = {
  hospital: number;
  hospitals: { id: number; name: string; city: string; region: string; tier: string }[];
  zones: Zone[];
  history: Snap[];
  supplies: { supply: string; category: string; on_hand: number; on_order: number; dos: number; status: string }[];
  recent: { event_id: string; ts: string; event: string; dept: string; acuity: number; mode: string }[];
  live: { arrivals: number; admissions: number; discharges: number; ambulances: number } | null;
  beds: { occupied: number; capacity: number; nurses: number; gap: number } | null;
};

const TYPE_COLOR: Record<string, string> = { triage: 'var(--warning)', ed: 'var(--risk)', or: 'var(--chart-3)', pharmacy: 'var(--chart-2)', discharge: 'var(--signal)', entrance: 'var(--chart-1)' };
const zoneColor = (z: Zone) => (z.zone_type === 'ward' || z.zone_type === 'critical' ? occColor((z.occ ?? 0) / 100) : z.zone_type === 'pharmacy' ? ((z.fill ?? 100) < 35 ? 'var(--risk)' : (z.fill ?? 100) < 60 ? 'var(--warning)' : 'var(--chart-2)') : TYPE_COLOR[z.zone_type] ?? 'var(--chart-1)');

function FloorPlan({ zones, selected, onSelect }: { zones: Zone[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <svg viewBox="0 0 810 560" className="h-auto w-full" role="img" aria-label={t('Hospital floor plan with live occupancy, waiting patients and sensor alerts')}>
      <defs>
        <pattern id="floor" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0V24" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        </pattern>
      </defs>
      <rect x="10" y="10" width="790" height="540" rx="16" fill="url(#floor)" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
      <text x="30" y="40" className="fill-white/40 text-[11px] font-semibold uppercase tracking-[0.2em]">{t('Floor plan · live')}</text>
      {zones.map((z, zi) => {
        const color = zoneColor(z);
        const bedZone = z.zone_type === 'ward' || z.zone_type === 'critical';
        const level = bedZone ? Math.min(1, (z.occ ?? 0) / 100) : z.zone_type === 'pharmacy' ? (z.fill ?? 0) / 100 : Math.min(1, (z.waiting ?? 0) / 25);
        const sel = selected === z.zone_id;
        return (
          <g key={z.zone_id} tabIndex={0} role="button" onClick={() => onSelect(z.zone_id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(z.zone_id)}
            aria-label={`${t(z.zone_name)}${z.occ != null ? ` · ${Math.round(z.occ)}%` : ''}${z.alert ? ` · ${t(z.alert)}` : ''}`} className="cursor-pointer outline-none">
            <rect x={z.x} y={z.y} width={z.w} height={z.h} rx="10" fill={color} fillOpacity={0.1 + 0.25 * level} stroke={sel ? 'white' : color} strokeOpacity={sel ? 1 : 0.6} strokeWidth={sel ? 2.5 : 1.2} />
            {/* level bar */}
            <rect x={z.x + 10} y={z.y + z.h - 12} width={z.w - 20} height="4" rx="2" fill="rgba(255,255,255,0.1)" />
            <rect x={z.x + 10} y={z.y + z.h - 12} width={Math.max(2, (z.w - 20) * level)} height="4" rx="2" fill={color} style={{ transition: 'width 700ms ease' }} />
            <text x={z.x + 10} y={z.y + 20} className="fill-white text-[11px] font-semibold">{t(z.zone_name)}</text>
            <text x={z.x + 10} y={z.y + 35} className="fill-white/60 text-[10px]">
              {bedZone ? `${z.occupied ?? '—'}/${(z.capacity ?? 0) + (z.overflow ?? 0)} ${t('beds')} · ${Math.round(z.occ ?? 0)}%`
                : z.zone_type === 'pharmacy' ? `${t('supply fill')} ${Math.round(z.fill ?? 0)}%`
                : z.zone_type === 'or' ? `${z.occupied ?? '—'} ${t('in surgery wards')}`
                : `${z.waiting ?? 0} ${t('waiting')}${z.wait_min != null ? ` · ${z.wait_min} ${t('min')}` : ''}`}
            </text>
            {bedZone && (() => {
              const total = (z.capacity ?? 0) + (z.overflow ?? 0);
              const shown = Math.min(total, 60);
              const occ = Math.round(((z.occupied ?? 0) / Math.max(1, total)) * shown);
              const cols = Math.max(1, Math.floor((z.w - 20) / 11));
              return Array.from({ length: shown }, (_, i) => {
                const bx = z.x + 10 + (i % cols) * 11;
                const by = z.y + 44 + Math.floor(i / cols) * 9;
                if (by + 6 > z.y + z.h - 16) return null;
                const over = i >= shown - Math.min(shown, z.overflow ?? 0) && (z.overflow ?? 0) > 0;
                return <rect key={i} x={bx} y={by} width={8} height={6} rx={1.5} fill={i < occ ? color : 'transparent'} fillOpacity={0.85} stroke={color} strokeOpacity={0.7} strokeWidth={0.8} strokeDasharray={over ? '2 1' : undefined} />;
              });
            })()}
            {z.alert && <rect x={z.x - 3} y={z.y - 3} width={z.w + 6} height={z.h + 6} rx="12" fill="none" stroke="var(--risk)" strokeWidth="2.5" className="pulse-dot" />}
            {(z.nurse_gap ?? 0) > 0 && <text x={z.x + z.w - 10} y={z.y + 20} textAnchor="end" className="fill-warning text-[10px] font-bold">-{z.nurse_gap} RN</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function DigitalTwin() {
  const [hospital, setHospital] = useUrlParam('hospital', '1');
  const { tick, live } = useLive();
  const { data, error } = useApi<Twin>(`/api/twin?hospital=${hospital}`, { key: [tick] });
  const [selected, setSelected] = useState<string | null>('Z04');
  const [replay, setReplay] = useState<number | null>(null);

  const stamps = useMemo(() => [...new Set((data?.history ?? []).map((h) => h.ts))], [data]);
  const zones = useMemo(() => {
    if (!data) return [];
    if (replay == null || !stamps[replay]) return data.zones;
    const at = stamps[replay];
    return data.zones.map((z) => {
      const s = data.history.find((h) => h.ts === at && h.zone_id === z.zone_id);
      return s ? { ...z, occ: s.occ, waiting: s.waiting, wait_min: s.wait_min, fill: s.fill, alert: s.alert, occupied: z.capacity ? Math.round(((s.occ ?? 0) / 100) * ((z.capacity ?? 0) + (z.overflow ?? 0))) : z.occupied } : z;
    });
  }, [data, replay, stamps]);
  const zone = zones.find((z) => z.zone_id === selected) ?? zones[0];
  const spark = (data?.history ?? []).filter((h) => h.zone_id === zone?.zone_id).map((h) => ({ ts: h.ts, v: zone?.zone_type === 'pharmacy' ? h.fill : zone?.zone_type === 'triage' || zone?.zone_type === 'ed' ? h.wait_min ?? h.waiting : h.occ }));
  const alerts = zones.filter((z) => z.alert);
  const hosp = data?.hospitals.find((x) => x.id === Number(hospital));
  const bedsOcc = data?.beds ? data.beds.occupied / Math.max(1, data.beds.capacity) : null;

  return (
    <Page>
      <Hero
        eyebrow={t('Digital Twin · live hospital floor')}
        title={hosp ? hosp.name : t('Digital Twin')}
        lede={t('Every ward, the ICU, emergency and pharmacy as a live model — bed occupancy, waiting patients, supply fill and alerts from the sensor stream, with a 30-minute replay.')}
        actions={<Select label={t('Hospital')} value={hospital} onChange={(v) => { setHospital(v); setReplay(null); }} options={(data?.hospitals ?? []).map((h) => ({ value: String(h.id), label: h.city }))} />}
      />
      {error && <Failed error={error} />}

      {data && (
        <Panel bodyClassName="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6" delay={40}>
          <Kpi label={t('Beds occupied')} value={`${num(data.beds?.occupied)} / ${num(data.beds?.capacity)}`} hint={<span style={{ color: occColor(bedsOcc) }}>{pct(bedsOcc)}</span>} />
          <Kpi label={t('Nurses on shift')} value={num(data.beds?.nurses)} hint={data.beds?.gap ? t('{n} short', { n: data.beds.gap }) : t('fully staffed')} />
          <Kpi label={t('ED arrivals · 24h')} value={num(data.live?.arrivals)} hint={t('{n} by ambulance', { n: num(data.live?.ambulances) })} />
          <Kpi label={t('Admissions · 24h')} value={num(data.live?.admissions)} />
          <Kpi label={t('Discharges · 24h')} value={num(data.live?.discharges)} />
          <Kpi label={t('Open alerts')} value={num(alerts.length)} hint={alerts.length ? t(alerts[0].alert ?? '') : t('all clear')} />
        </Panel>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <section className="rise relative min-w-0 overflow-hidden rounded-2xl bg-panel p-4 text-panel-foreground">
          {!data ? <Loading h={520} /> : (
            <>
              <FloorPlan zones={zones} selected={zone?.zone_id ?? null} onSelect={setSelected} />
              <div className="mt-3 flex flex-wrap items-center gap-3 px-1 text-xs text-panel-foreground/70">
                <button onClick={() => setReplay(null)} className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold', replay == null ? 'border-signal/60 text-signal' : 'border-white/15 hover:text-white')}>
                  <Radio className={cn('h-3.5 w-3.5', replay == null && live && 'pulse-dot')} />{t('Live')}
                </button>
                <History className="h-3.5 w-3.5" />
                <input type="range" min={0} max={Math.max(0, stamps.length - 1)} value={replay ?? Math.max(0, stamps.length - 1)} onChange={(e) => setReplay(Number(e.target.value))} className="min-w-40 flex-1 accent-[var(--signal)]" aria-label={t('Replay the last 30 minutes')} />
                <span className="font-mono tabular">{replay != null ? stamps[replay] : zones[0]?.ts ?? '—'}</span>
                <span className="ml-auto flex items-center gap-3">
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-success" />&lt; 85%</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-warning" />85–95%</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-risk" />≥ 95%</span>
                </span>
              </div>
            </>
          )}
        </section>

        <div className="min-w-0 space-y-6">
          <Panel title={zone ? t(zone.zone_name) : t('Zone')} subtitle={zone?.dept ? t(zone.dept) : t(zone?.zone_type ?? '')} delay={80}>
            {zone ? (
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  {zone.capacity != null && <Kpi label={t('Occupancy')} value={pct((zone.occ ?? 0) / 100, 0)} hint={`${zone.occupied}/${(zone.capacity ?? 0) + (zone.overflow ?? 0)} ${t('beds')}`} />}
                  {zone.projected != null && <Kpi label={t('Projected 14d')} value={pct(zone.projected, 0)} hint={t(zone.priority ?? '')} />}
                  {zone.waiting != null && zone.waiting > 0 && <Kpi label={t('Waiting')} value={num(zone.waiting)} hint={zone.wait_min != null ? `${zone.wait_min} ${t('min')}` : undefined} />}
                  {zone.fill != null && <Kpi label={t('Supply fill')} value={`${Math.round(zone.fill)}%`} />}
                  {zone.nurses != null && <Kpi label={t('Nurses')} value={num(zone.nurses)} hint={(zone.nurse_gap ?? 0) > 0 ? t('{n} short', { n: zone.nurse_gap ?? 0 }) : t('fully staffed')} />}
                </div>
                {zone.alert && <p className="flex items-center gap-2 rounded-md bg-risk/10 px-2 py-1.5 text-xs font-semibold text-risk"><AlertTriangle className="h-3.5 w-3.5" />{t(zone.alert)}</p>}
                <div className="h-20">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={spark} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                      <YAxis hide domain={['auto', 'auto']} />
                      <Tooltip contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} labelFormatter={(_, p) => p?.[0]?.payload?.ts} formatter={(v) => [Math.round(Number(v)), '']} />
                      <Line dataKey="v" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-muted-foreground" style={{ color: CHART_THEME.tick.fill }}>{t('Last 30 minutes of sensor readings')}</p>
                {zone.dept_id && <Link href="/operations" className="inline-block text-xs font-semibold text-primary hover:underline">{t('Act in Operations →')}</Link>}
              </div>
            ) : <Loading h={200} />}
          </Panel>

          <Panel title={t('Supplies to watch')} subtitle={t('Below reorder point at this hospital')} delay={120}>
            {data?.supplies?.length ? (
              <ul className="space-y-1.5 text-sm">
                {data.supplies.map((s) => (
                  <li key={s.supply} className="flex items-center justify-between gap-2">
                    <span className="truncate">{t(s.supply)}</span>
                    <span className={cn('shrink-0 text-xs font-semibold tabular', s.status === 'Reorder' ? 'text-warning' : 'text-risk')}>{num(s.on_hand)}{s.on_order ? ` +${num(s.on_order)}` : ''} · {Number(s.dos).toFixed(1)} {t('d')}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{t('All supplies above reorder point.')}</p>}
          </Panel>

          <Panel title={t('Patient flow')} subtitle={t('Latest events at this hospital')} delay={160}>
            <ul className="space-y-1 text-xs">
              {(data?.recent ?? []).map((e) => {
                const st = EVENT_STYLE[e.event] ?? EVENT_STYLE.Admission;
                const Icon = e.mode === 'Ambulance' ? Ambulance : st.icon;
                return (
                  <li key={e.event_id} className="flash-in flex items-center gap-2">
                    <span className="w-14 font-mono text-muted-foreground tabular">{e.ts}</span>
                    <Icon className={cn('h-3.5 w-3.5', st.cls)} />
                    <span className={cn('w-20 font-semibold', st.cls)}>{t(st.label)}</span>
                    <span className="truncate">{t(e.dept)}{e.event === 'ED Arrival' ? ` · ESI ${e.acuity}` : ''}</span>
                  </li>
                );
              })}
              {!data?.recent?.length && <li className="text-muted-foreground">{t('Waiting for the stream…')}</li>}
            </ul>
          </Panel>
        </div>
      </div>
    </Page>
  );
}
