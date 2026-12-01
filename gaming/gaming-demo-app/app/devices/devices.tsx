'use client';

import { CHART_THEME } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, num, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Data = {
  devices: { device: string; platform: string; os: string; tier: string | null; sessions: number; crashes: number; crash_pct: number; fps: number; latency: number }[];
  os: { os: string; platform: string; sessions: number; crash_pct: number; fps: number }[];
  liveDevices: { device: string; platform: string; events: number; crashes: number; sessions: number; fps: number; latency: number }[];
  fps: { bucket: number; n: number }[];
  latency: { country: string; avg_ms: number; p95_ms: number; events: number }[];
};

const TIP = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };
const crashCls = (p: number) => (p >= 5 ? 'text-risk' : p >= 2.5 ? 'text-warning' : 'text-success');

export function Devices() {
  const { tick } = useLive();
  // Live sections refresh with every stream batch (every ~5 s while LIVE is on).
  const { data, error, isPending } = useApi<Data>('/api/devices', { key: [Math.floor(tick / 2)] });
  const sessions = data?.devices.reduce((s, d) => s + d.sessions, 0) ?? 0;
  const crashes = data?.devices.reduce((s, d) => s + d.crashes, 0) ?? 0;
  const fps = data ? data.devices.reduce((s, d) => s + d.fps * d.sessions, 0) / (sessions || 1) : null;
  const liveEvents = data?.liveDevices.reduce((s, d) => s + d.events, 0) ?? 0;
  const worst = data?.devices[0];

  return (
    <Page>
      <Hero
        eyebrow={t('Device Telemetry · crashes, FPS and latency from player devices')}
        title={t('Which phones and OS versions hurt the player experience?')}
        lede={t('Every session start, crash, frame-rate sample and network round-trip from iOS and Android devices lands in Snowflake within seconds — joined with revenue, so quality issues are measured in dollars.')}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={480} /> : (
        <>
          <Panel bodyClassName="grid grid-cols-2 gap-5 sm:grid-cols-5">
            <Kpi label={t('Sessions · 7 days')} value={num(sessions)} />
            <Kpi label={t('Crash-free sessions')} value={`${(100 - (100 * crashes) / (sessions || 1)).toFixed(2)}%`} hint={t('{n} crashes', { n: num(crashes) })} />
            <Kpi label={t('Avg FPS')} value={fps != null ? fps.toFixed(0) : '—'} hint={t('session-weighted')} />
            <Kpi label={t('Worst device')} value={worst?.device ?? '—'} hint={worst ? `${worst.os} · ${worst.crash_pct}% ${t('crash rate')}` : undefined} />
            <Kpi label={t('Live events · 30 min')} value={num(liveEvents)} hint={t('refreshes with the stream')} />
          </Panel>

          <div className="grid gap-6 lg:grid-cols-3">
            <Panel className="lg:col-span-2" title={t('Device health · last 7 days')} subtitle={t('Sorted by crash rate · from V_DEVICE_HEALTH over GAME_EVENTS')} delay={60}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground"><tr>
                    {['Device', 'OS', 'Tier', 'Sessions', 'Crashes', 'Crash rate', 'Avg FPS', 'Latency'].map((h, i) => <th key={h} className={cn('py-1.5 font-medium', i > 2 ? 'text-right' : 'text-left')}>{t(h)}</th>)}
                  </tr></thead>
                  <tbody>
                    {data.devices.map((d) => (
                      <tr key={`${d.device}-${d.os}`} className="border-t">
                        <td className="py-2 font-medium">{d.device}</td>
                        <td className="text-muted-foreground">{d.os}</td>
                        <td className="text-muted-foreground">{d.tier ? t(d.tier) : '—'}</td>
                        <td className="text-right tabular">{num(d.sessions)}</td>
                        <td className="text-right tabular">{num(d.crashes)}</td>
                        <td className={cn('text-right font-semibold tabular', crashCls(d.crash_pct))}>{d.crash_pct.toFixed(2)}%</td>
                        <td className="text-right tabular">{d.fps.toFixed(0)}</td>
                        <td className="text-right tabular">{d.latency.toFixed(0)} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
            <Panel title={t('Crash rate by OS version')} subtitle={t('% of sessions ending in a crash')} delay={100}>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.os} layout="vertical" margin={{ top: 0, right: 24, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} horizontal={false} />
                    <XAxis type="number" tick={CHART_THEME.tick} tickFormatter={(v) => `${v}%`} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="os" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={84} />
                    <Tooltip contentStyle={TIP} formatter={(v) => [`${Number(v).toFixed(2)}%`, t('Crash rate')]} />
                    <Bar dataKey="crash_pct" radius={[0, 4, 4, 0]}>
                      {data.os.map((o) => <Cell key={o.os} fill={o.crash_pct >= 5 ? 'var(--risk)' : o.crash_pct >= 2.5 ? 'var(--warning)' : 'var(--chart-2)'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Panel title={t('Live FPS distribution · 30 min')} subtitle={t('Frames per second reported by devices')} delay={140}>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.fps} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="bucket" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={36} />
                    <Tooltip contentStyle={TIP} labelFormatter={(b) => `${b}–${Number(b) + 9} fps`} formatter={(v) => [num(Number(v)), t('Events')]} />
                    <Bar dataKey="n" radius={[4, 4, 0, 0]}>
                      {data.fps.map((f) => <Cell key={f.bucket} fill={f.bucket < 30 ? 'var(--risk)' : f.bucket < 50 ? 'var(--warning)' : 'var(--chart-1)'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title={t('Network latency by country · 30 min')} subtitle={t('Average and p95 round-trip')} delay={160}>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.latency} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="country" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={(v) => `${v}`} axisLine={false} tickLine={false} width={36} />
                    <Tooltip contentStyle={TIP} formatter={(v, n) => [`${v} ms`, n === 'avg_ms' ? t('Average') : 'p95']} />
                    <Bar dataKey="avg_ms" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="p95_ms" fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title={t('Live by device · 30 min')} subtitle={t('Streaming right now')} delay={180}>
              <ul className="space-y-1.5 text-sm">
                {data.liveDevices.slice(0, 9).map((d) => (
                  <li key={d.device} className="flex items-center justify-between gap-2">
                    <span className="truncate"><span className={cn('mr-2 inline-block h-2 w-2 rounded-full', d.platform === 'iOS' ? 'bg-chart-1' : 'bg-chart-2')} />{d.device}</span>
                    <span className="shrink-0 text-xs tabular text-muted-foreground">{num(d.events)} · {d.fps} fps · <span className={d.crashes ? 'font-semibold text-risk' : ''}>{d.crashes} {t('crashes')}</span></span>
                  </li>
                ))}
                {!data.liveDevices.length && <li className="text-muted-foreground">{t('Waiting for the first minutes of stream…')}</li>}
              </ul>
            </Panel>
          </div>
        </>
      )}
    </Page>
  );
}
