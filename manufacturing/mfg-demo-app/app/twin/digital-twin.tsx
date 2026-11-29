'use client';

import { Failed, Hero, Loading, Page, Panel, Segmented, PLANTS, pct, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { AlertTriangle, Cpu, Radio } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, YAxis } from 'recharts';

type Zone = { zone_id: string; zone_name: string; zone_type: string; x: number; y: number; w: number; h: number };
type ZStatus = { zone_id: string; util: number | null; temp: number | null; vib: number | null; fill: number | null; trucks: number | null; status: string; alert: string | null; ts: string };
type Machine = {
  equipment_id: number; equnr: string; equipment_name: string; equipment_type: string; zone_id: string; line_name: string; device_id: string;
  health: number; risk_level: string; temp_limit: number; vib_limit: number; temp: number; vib: number; kw: number; status: string; alert: string | null;
  last_pm: string | null; action: string; payload: string | null;
};
type Data = {
  plant: { werks: string; plant_name: string; city: string };
  zones: Zone[];
  status: ZStatus[];
  machines: Machine[];
  history: { ts: string; zone_id: string; util: number | null; vib: number | null; temp: number | null; fill: number | null; status: string }[];
  lines: { line_id: number; line_name: string; line_type: string; oee: number; utilization: number; priority: string; action: string }[];
};

const STATUS_FILL: Record<string, string> = { OK: 'var(--chart-2)', WARNING: 'var(--chart-4)', ALERT: 'var(--chart-3)' };
const machineColor = (m: Machine) => (m.alert || m.status === 'STOPPED' ? 'var(--chart-3)' : m.vib > 4.5 || m.risk_level !== 'Healthy' ? 'var(--chart-4)' : 'var(--chart-2)');

export function DigitalTwin() {
  const [plant, setPlant] = useUrlParam('plant', '1000');
  const { tick } = useLive();
  const { data, error, isPending } = useApi<Data>(`/api/twin?plant=${plant}`, { key: [tick] });
  const [zoneId, setZoneId] = useState<string>('Z05');
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setPhase((p) => (p + 1) % 1000), 120);
    return () => clearInterval(id);
  }, []);

  const statusBy = useMemo(() => new Map((data?.status ?? []).map((s) => [s.zone_id, s])), [data]);
  const machinesBy = useMemo(() => {
    const m = new Map<string, Machine[]>();
    for (const x of data?.machines ?? []) m.set(x.zone_id, [...(m.get(x.zone_id) ?? []), x]);
    return m;
  }, [data]);
  const zone = data?.zones.find((z) => z.zone_id === zoneId);
  const zs = statusBy.get(zoneId);
  const zMachines = machinesBy.get(zoneId) ?? [];
  const zHist = (data?.history ?? []).filter((h) => h.zone_id === zoneId);
  const alerts = (data?.machines ?? []).filter((m) => m.alert || m.risk_level !== 'Healthy');
  const withPayload = (data?.machines ?? []).find((m) => m.payload && m.zone_id === zoneId) ?? (data?.machines ?? []).find((m) => m.payload);

  return (
    <Page>
      <Hero
        eyebrow={t('Digital twin · live IoT on the SAP plant model')}
        title={data ? `${data.plant.plant_name}` : t('Plant floor')}
        lede={t('Each zone is coloured by its worst live machine signal; dots are SAP equipment (EQUI) with their IoT device. Click a zone to inspect it.')}
        actions={<Segmented label={t('Plant')} value={plant} onChange={setPlant} options={PLANTS.map((p) => ({ value: p.code, label: p.city }))} />}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={560} /> : (
        <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          <Panel title={t('Plant floor')} subtitle={data.status[0] ? t('Snapshot {ts} · refreshes with the live stream', { ts: data.status[0].ts }) : t('Turn LIVE on to stream zone status')} bodyClassName="p-3">
            <svg viewBox="0 0 810 560" className="h-auto w-full rounded-lg bg-panel" role="img" aria-label="Plant floor digital twin">
              <defs>
                <pattern id="floor" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke="rgba(255,255,255,.05)" /></pattern>
              </defs>
              <rect width="810" height="560" fill="url(#floor)" />
              {/* material flow arrows */}
              <path d="M110 150 V170 M180 270 H200 M380 120 H400 M380 290 H400 M570 120 H590 M570 290 H590 M680 370 V390 M400 450 H380 M200 450 H180" stroke="rgba(255,163,26,.5)" strokeWidth="3" markerEnd="" />
              {data.zones.map((z) => {
                const s = statusBy.get(z.zone_id);
                const col = STATUS_FILL[s?.status ?? 'OK'];
                const ms = machinesBy.get(z.zone_id) ?? [];
                const sel = z.zone_id === zoneId;
                return (
                  <g key={z.zone_id} onClick={() => setZoneId(z.zone_id)} className="cursor-pointer" role="button" aria-label={t(z.zone_name)}>
                    <rect x={z.x} y={z.y} width={z.w} height={z.h} rx="8" fill={col} fillOpacity={s?.status === 'ALERT' ? 0.28 : 0.14}
                      stroke={sel ? '#ffffff' : col} strokeWidth={sel ? 2.5 : 1.2} className={s?.status === 'ALERT' ? 'pulse-dot' : ''} />
                    <text x={z.x + 8} y={z.y + 18} fontSize="12" fontWeight="600" fill="#eef1f6">{t(z.zone_name)}</text>
                    {z.zone_type === 'machine' && s?.util != null && <text x={z.x + 8} y={z.y + 34} fontSize="10" fill="rgba(238,241,246,.65)">{t('util')} {Math.round(s.util)}% · {s.vib?.toFixed(1)} mm/s</text>}
                    {z.zone_type === 'storage' && s?.fill != null && (
                      <g>
                        <rect x={z.x + 8} y={z.y + z.h - 22} width={z.w - 16} height="8" rx="4" fill="rgba(255,255,255,.1)" />
                        <rect x={z.x + 8} y={z.y + z.h - 22} width={((z.w - 16) * s.fill) / 100} height="8" rx="4" fill={s.fill < 30 ? 'var(--chart-3)' : 'var(--chart-2)'} />
                        <text x={z.x + 8} y={z.y + 34} fontSize="10" fill="rgba(238,241,246,.65)">{t('fill')} {Math.round(s.fill)}%</text>
                      </g>
                    )}
                    {z.zone_type === 'dock' && s?.trucks != null && (
                      <g>
                        <text x={z.x + 8} y={z.y + 34} fontSize="10" fill="rgba(238,241,246,.65)">{s.trucks} {t('trucks')}</text>
                        {Array.from({ length: s.trucks }).map((_, i) => <rect key={i} x={z.x + 10 + (i % 3) * 40} y={z.y + 48 + Math.floor(i / 3) * 22} width="32" height="14" rx="3" fill="rgba(255,163,26,.55)" />)}
                      </g>
                    )}
                    {ms.map((m, i) => {
                      const cols = Math.max(1, Math.min(ms.length, Math.floor((z.w - 20) / 44)));
                      const cx = z.x + 26 + (i % cols) * 44 + (m.status === 'RUNNING' ? Math.sin((phase + i * 13) / 4) * 1.5 : 0);
                      const cy = z.y + z.h - 30 - Math.floor(i / cols) * 34;
                      return (
                        <g key={m.equnr}>
                          <circle cx={cx} cy={cy} r="13" fill={machineColor(m)} fillOpacity={0.25} className={m.alert ? 'pulse-dot' : ''} />
                          <circle cx={cx} cy={cy} r="8" fill={machineColor(m)} stroke="#0b0e14" strokeWidth="2" />
                          <text x={cx} y={cy + 24} textAnchor="middle" fontSize="9" fill="rgba(238,241,246,.7)">{m.equipment_id}</text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>
            <div className="flex flex-wrap gap-4 px-2 pt-3 text-xs text-muted-foreground">
              {[['OK', t('Normal')], ['WARNING', t('Warning (vibration > 4.5 mm/s or machine at risk)')], ['ALERT', t('Alert (overheating, vibration > 7.1, line stop)')]].map(([k, l]) => (
                <span key={k} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_FILL[k] }} />{l}</span>
              ))}
            </div>
          </Panel>

          <div className="min-w-0 space-y-6">
            <Panel title={zone ? t(zone.zone_name) : t('Zone')} subtitle={zs?.alert ? t(zs.alert) : t('No open alert in this zone')}>
              {zone?.zone_type === 'machine' ? (
                <ul className="space-y-3">
                  {zMachines.map((m) => (
                    <li key={m.equnr} className="rounded-lg border p-3">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: machineColor(m) }} />
                        <span className="font-medium">{m.equipment_name}</span>
                        <span className="ml-auto rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold">{t('Health')} {m.health}</span>
                        <Link href={`/predictive?eq=${m.equipment_id}`} className="rounded border px-1.5 py-0.5 text-[10px] font-semibold hover:border-primary hover:text-primary">{t('Open in 3D')}</Link>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        <span><span className="block text-muted-foreground">{t('Temp')}</span><span className={cn('font-semibold tabular', m.temp > m.temp_limit && 'text-risk')}>{m.temp}°C</span></span>
                        <span><span className="block text-muted-foreground">{t('Vibration')}</span><span className={cn('font-semibold tabular', m.vib > m.vib_limit ? 'text-risk' : m.vib > 4.5 && 'text-warning')}>{m.vib} mm/s</span></span>
                        <span><span className="block text-muted-foreground">{t('Power')}</span><span className="font-semibold tabular">{m.kw} kW</span></span>
                      </div>
                      <p className="mt-2 text-[11px] text-muted-foreground">EQUNR {m.equnr} · {m.device_id} · {t('Last PM')} {m.last_pm ?? '—'} · {t(m.action)}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {zone?.zone_type === 'storage' ? t('Fill level from SAP MARD stock vs reorder point (raw material) or finished-goods bin occupancy.') : t('Dock activity: trucks at the gate, from the yard system.')}
                </p>
              )}
              {zHist.length > 1 && (
                <div className="mt-4 h-20">
                  <p className="text-[11px] text-muted-foreground">{zone?.zone_type === 'machine' ? t('Max vibration · last 30 min') : t('Fill · last 30 min')}</p>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={zHist}>
                      <YAxis hide domain={['auto', 'auto']} />
                      <Line dataKey={zone?.zone_type === 'machine' ? 'vib' : 'fill'} stroke="var(--chart-1)" dot={false} strokeWidth={2} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel title={t('Machines needing attention')} subtitle={t('Live IoT alert or IoT + SAP PM risk')}>
              {alerts.length === 0 ? <p className="text-sm text-muted-foreground">{t('All machines in this plant are healthy.')}</p> : (
                <ul className="space-y-2 text-sm">
                  {alerts.map((m) => (
                    <li key={m.equnr}>
                      <button type="button" onClick={() => setZoneId(m.zone_id)} className="flex w-full items-center gap-2 rounded-md p-1.5 text-left hover:bg-secondary">
                        <AlertTriangle className={cn('h-4 w-4 shrink-0', m.risk_level === 'Critical' || m.alert ? 'text-risk' : 'text-warning')} />
                        <span className="min-w-0 flex-1 truncate">{m.equipment_name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{m.alert ? t(m.alert) : t(m.risk_level)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title={t('Lines in this plant')} subtitle={t('OEE last 14 days · 30-day utilization (SAP + forecast)')}>
              <ul className="space-y-2 text-sm">
                {data.lines.map((l) => (
                  <li key={l.line_id} className="flex items-center gap-2"><Cpu className="h-4 w-4 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{l.line_name}</span><span className="tabular">{pct(l.oee, 0)}</span><span className={cn('w-12 text-right tabular', l.utilization > 1 && 'font-semibold text-risk')}>{pct(l.utilization, 0)}</span></li>
                ))}
              </ul>
            </Panel>

            {withPayload?.payload && (
              <Panel title={t('Raw IoT payload')} subtitle={t('Latest JSON from {d}, stored as VARIANT', { d: withPayload.device_id })}>
                <pre className="overflow-x-auto rounded-lg bg-panel p-3 text-[11px] leading-relaxed text-panel-foreground"><Radio className="mb-1 h-3.5 w-3.5 text-signal" />{(() => { try { return JSON.stringify(JSON.parse(withPayload.payload), null, 2); } catch { return withPayload.payload; } })()}</pre>
              </Panel>
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
