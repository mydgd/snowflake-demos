'use client';

import { Failed, Hero, Kpi, Loading, Page, Panel, STATUS_COLOR, Select, money, num, pct, useApi } from '@/components/kit';
import { LIVE_INTERVAL_MS, useLive } from '@/components/live-provider';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { AlertTriangle, History } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';

type Zone = {
  zone_id: string; zone_name: string; zone_type: string; x: number; y: number; w: number; h: number;
  utilisation_pct: number | null; throughput_ph: number | null; queue_trucks: number | null; temperature_c: number | null; alert: string | null;
};
type Twin = {
  hub: number;
  hubs: { hub_id: number; hub_code: string; city: string; country: string; hub_type: string }[];
  zones: Zone[];
  history: { ts: string; zone_id: string; utilisation_pct: number; throughput_ph: number | null; queue_trucks: number; temperature_c: number; alert: string | null }[];
  scans: { ts: string; lane_code: string; service_level: string; segment: string; parcels: number; scan_type: string }[];
  status: {
    capacity_status: string; projected_utilisation: number; backlog_parcels: number; sort_capacity_daily: number; parcels_expected_tomorrow: number;
    dock_doors: number; docks_occupied: number; trucks_available: number; drivers_available: number; truck_gap: number; revenue_at_risk_eur: number;
  } | null;
};

const rand = (s: number) => {
  const x = Math.sin(s * 9301 + 49297) * 233280;
  return x - Math.floor(x);
};
const utilColor = (u: number | null) => (u == null ? 'var(--chart-5)' : u >= 92 ? 'var(--risk)' : u >= 80 ? 'var(--chart-4)' : u < 25 ? 'var(--chart-5)' : 'var(--chart-1)');

function Floor({ zones, selected, onSelect }: { zones: Zone[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <svg viewBox="0 0 810 560" className="h-auto w-full rounded-xl bg-panel" role="img" aria-label={t('Hub floor plan')}>
      <defs>
        <pattern id="floor" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0V24" fill="none" stroke="rgba(255,255,255,0.05)" />
        </pattern>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <rect x="10" y="10" width="790" height="540" rx="16" fill="url(#floor)" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
      {/* parcel flow arrows: inbound -> sort -> outbound */}
      <path d="M180 270 H200 M330 185 H350 M540 185 H560 M650 185 H670 M445 440 V460" stroke="var(--signal)" strokeWidth="2" strokeOpacity="0.5" markerEnd="" />
      {zones.map((z, zi) => {
        const u = z.utilisation_pct;
        const color = z.zone_type === 'cold' && (z.temperature_c ?? 0) > 8 ? 'var(--risk)' : utilColor(u);
        const sel = selected === z.zone_id;
        const items = z.zone_type === 'sorter' ? Math.round((u ?? 0) / 3) : z.zone_type === 'dock' || z.zone_type === 'yard' ? (z.queue_trucks ?? 0) : Math.round((u ?? 0) / 8);
        return (
          <g key={z.zone_id} tabIndex={0} role="button" onClick={() => onSelect(z.zone_id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(z.zone_id)} className="cursor-pointer outline-none"
            aria-label={`${t(z.zone_name)}: ${u != null ? `${Math.round(u)}%` : ''}${z.alert ? `, ${t(z.alert)}` : ''}`}>
            <rect x={z.x} y={z.y} width={z.w} height={z.h} rx="10" fill={color} fillOpacity={sel ? 0.32 : 0.15} stroke={sel ? 'var(--signal)' : color} strokeWidth={sel ? 2.5 : 1.2} />
            {u != null && <rect x={z.x + 8} y={z.y + z.h - 14} width={(z.w - 16) * Math.max(0.02, u / 100)} height="5" rx="2.5" fill={color} style={{ transition: 'width 0.8s ease' }} />}
            {z.alert && (
              <rect x={z.x - 3} y={z.y - 3} width={z.w + 6} height={z.h + 6} rx="12" fill="none" stroke="var(--risk)" strokeWidth="2" filter="url(#glow)">
                <animate attributeName="opacity" values="1;0.2;1" dur="1.4s" repeatCount="indefinite" />
              </rect>
            )}
            {Array.from({ length: Math.min(36, items) }).map((_, i) =>
              z.zone_type === 'dock' || z.zone_type === 'yard' ? (
                <rect key={i} x={z.x + 10 + (i % 10) * Math.max(12, (z.w - 20) / 10)} y={z.y + 28 + Math.floor(i / 10) * 14} width="9" height="6" rx="1.5" fill="#e8eef6" fillOpacity="0.85" />
              ) : (
                <rect key={i} x={z.x + 10 + rand(zi * 100 + i + (u ?? 0)) * (z.w - 24)} y={z.y + 28 + rand(zi * 100 + i * 7 + 3 + (u ?? 0)) * Math.max(4, z.h - 54)} width="6" height="6" rx="1" fill="#e8eef6" fillOpacity="0.8" style={{ transition: 'x 1.2s ease, y 1.2s ease' }} />
              ),
            )}
            <text x={z.x + 10} y={z.y + 18} fontSize="12" fontWeight="600" fill="#e8eef6">{t(z.zone_name)}</text>
            <text x={z.x + z.w - 10} y={z.y + 18} fontSize="11" textAnchor="end" fill="rgba(232,238,246,.7)">
              {z.zone_type === 'cold' && z.temperature_c != null ? `${z.temperature_c.toFixed(1)}°C` : (z.zone_type === 'dock' || z.zone_type === 'yard') ? `${z.queue_trucks ?? 0} ${t('trucks')}` : u != null ? `${Math.round(u)}%` : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function DigitalTwin() {
  const [hubParam, setHub] = useUrlParam('hub', '3');
  const { live, tick } = useLive();
  const { data, error, isPending } = useApi<Twin>(`/api/twin?hub=${hubParam}`, { refetchMs: live ? LIVE_INTERVAL_MS : undefined, key: [live ? 0 : tick] });
  const [selected, setSelected] = useState<string | null>('Z05');
  const [replay, setReplay] = useState<number | null>(null);
  const frames = useMemo(() => Array.from(new Set((data?.history ?? []).map((h) => h.ts))), [data]);
  useEffect(() => setReplay(null), [hubParam]);

  const zones: Zone[] = useMemo(() => {
    if (!data) return [];
    if (replay == null || !frames[replay]) return data.zones;
    const at = frames[replay];
    return data.zones.map((z) => {
      const s = data.history.find((h) => h.ts === at && h.zone_id === z.zone_id);
      return s ? { ...z, ...s } : z;
    });
  }, [data, replay, frames]);

  const hub = data?.hubs.find((h) => h.hub_id === data.hub);
  const sel = zones.find((z) => z.zone_id === selected);
  const selHist = (data?.history ?? []).filter((h) => h.zone_id === selected).map((h) => ({ ts: h.ts, v: sel?.zone_type === 'cold' ? h.temperature_c : sel?.zone_type === 'dock' || sel?.zone_type === 'yard' ? h.queue_trucks : h.utilisation_pct }));
  const alerts = zones.filter((z) => z.alert);
  const st = data?.status;

  return (
    <Page>
      <Hero
        eyebrow={t('Hub digital twin')}
        title={hub ? `${hub.city} · ${hub.hub_code}` : t('Hub digital twin')}
        lede={t('Docks, sorter loops, cold room and yard — live sensor readings every 5 seconds, with a 30-minute replay.')}
        actions={<Select label={t('Hub')} value={hubParam} onChange={setHub} options={(data?.hubs ?? []).map((h) => ({ value: String(h.hub_id), label: `${h.city} (${h.hub_code})` }))} />}
      />
      {error ? (
        <Failed error={error} />
      ) : isPending || !data ? (
        <Loading h={600} />
      ) : (
        <>
          {st && (
            <Panel bodyClassName="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-6">
              <Kpi label={t('Capacity status')} value={<span style={{ color: STATUS_COLOR[st.capacity_status] }}>{t(st.capacity_status)}</span>} />
              <Kpi label={t('Projected utilisation')} value={pct(st.projected_utilisation, 0)} hint={t('tomorrow incl. backlog')} />
              <Kpi label={t('Sort backlog')} value={num(st.backlog_parcels)} hint={t('parcels waiting')} />
              <Kpi label={t('Docks occupied')} value={`${st.docks_occupied}/${st.dock_doors}`} />
              <Kpi label={t('Trucks / drivers')} value={`${st.trucks_available}/${st.drivers_available}`} hint={st.truck_gap ? t('{n} trucks short', { n: st.truck_gap }) : t('fleet covered')} />
              <Kpi label={t('Revenue at risk')} value={money(st.revenue_at_risk_eur)} />
            </Panel>
          )}
          <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
            <Panel
              title={t('Hub floor · live')}
              subtitle={replay != null ? t('Replaying {ts}', { ts: frames[replay] }) : t('Colour = zone utilisation · pulsing outline = alert · click a zone')}
              action={replay != null && <button className="text-xs text-primary" onClick={() => setReplay(null)}>{t('Back to live')}</button>}
            >
              <Floor zones={zones} selected={selected} onSelect={setSelected} />
              {frames.length > 1 && (
                <div className="mt-4 flex items-center gap-3">
                  <History className="h-4 w-4 text-muted-foreground" />
                  <label htmlFor="replay" className="sr-only">{t('Replay')}</label>
                  <input id="replay" type="range" min={0} max={frames.length - 1} value={replay ?? frames.length - 1} onChange={(e) => setReplay(Number(e.target.value) === frames.length - 1 ? null : Number(e.target.value))} className="flex-1 accent-[var(--primary)]" />
                  <span className="w-16 font-mono text-xs text-muted-foreground">{replay != null ? frames[replay] : t('LIVE')}</span>
                </div>
              )}
            </Panel>
            <div className="space-y-6">
              <Panel title={sel ? t(sel.zone_name) : t('Zone detail')} subtitle={sel ? t(sel.zone_type) : undefined}>
                {sel && (
                  <>
                    <div className="grid grid-cols-3 gap-4">
                      <Kpi label={t('Utilisation')} value={sel.utilisation_pct != null ? `${Math.round(sel.utilisation_pct)}%` : '—'} />
                      <Kpi label={sel.zone_type === 'sorter' ? t('Parcels / hour') : t('Trucks queuing')} value={sel.zone_type === 'sorter' ? num(sel.throughput_ph) : String(sel.queue_trucks ?? 0)} />
                      <Kpi label={t('Temperature')} value={sel.temperature_c != null ? `${sel.temperature_c.toFixed(1)}°C` : '—'} />
                    </div>
                    <div className="mt-4 h-24">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={selHist}>
                          <YAxis hide domain={['auto', 'auto']} />
                          <Tooltip />
                          <Line type="monotone" dataKey="v" stroke="var(--chart-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    {sel.alert && <p className="mt-2 flex items-center gap-2 text-sm text-risk"><AlertTriangle className="h-4 w-4" /> {t(sel.alert)}</p>}
                  </>
                )}
              </Panel>
              <Panel title={t('Open alerts')}>
                {alerts.length ? (
                  <ul className="space-y-2">
                    {alerts.map((z) => (
                      <li key={z.zone_id}>
                        <button onClick={() => setSelected(z.zone_id)} className="flex w-full items-center gap-2 rounded-lg border border-risk/40 px-3 py-2 text-left text-sm hover:bg-secondary">
                          <AlertTriangle className="h-4 w-4 text-risk" />
                          <span className="flex-1">{t(z.alert!)}</span>
                          <span className="text-xs text-muted-foreground">{t(z.zone_name)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('No open alerts at this hub')}</p>
                )}
              </Panel>
              <Panel title={t('Scans at this hub')} bodyClassName="p-0 pb-2">
                <ul className="divide-y text-sm">
                  {data.scans.map((s, i) => (
                    <li key={i} className={cn('flex items-center gap-3 px-5 py-1.5', i === 0 && 'flash-in')}>
                      <span className="font-mono text-[11px] text-muted-foreground">{s.ts}</span>
                      <span className="flex-1 truncate"><b>{s.lane_code}</b> · {t(s.scan_type)} · <span className="text-muted-foreground">{t(s.service_level)}</span></span>
                      <span className="tabular">{s.parcels}</span>
                    </li>
                  ))}
                  {!data.scans.length && <li className="px-5 py-3 text-muted-foreground">{t('Waiting for scans…')}</li>}
                </ul>
              </Panel>
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
