'use client';

import { ChartTooltip } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Panel, Select, money, num, pct, useApi } from '@/components/kit';
import { LIVE_INTERVAL_MS, useLive } from '@/components/live-provider';
import { Badge } from '@/components/ui/badge';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { AlertTriangle, History, Radio, Thermometer, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';

type Zone = {
  zone_id: string;
  zone_name: string;
  category: string;
  zone_type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  occupancy: number | null;
  temperature_c: number | null;
  shelf_fill_pct: number | null;
  queue_length: number | null;
  alert: string | null;
  ts: string | null;
};
type Snap = { ts: string; zone_id: string; occupancy: number; temperature_c: number; shelf_fill_pct: number; queue_length: number; alert: string | null };
type Twin = {
  store: number;
  stores: { store_id: number; store_name: string; city: string; state: string; region: string; store_format: string; sqft: number }[];
  zones: Zone[];
  history: Snap[];
  lowStock: { category: string; sku: string; product_name: string; on_hand_units: number; reorder_point: number; days_of_supply: number; stock_status: string }[];
  live: { txns: number; revenue: number; units: number };
  recent: { ts: string; product_name: string; category: string; units: number; revenue: number; channel: string }[];
};

function fillColor(f: number | null) {
  if (f == null) return 'var(--chart-axis)';
  if (f < 30) return 'var(--chart-3)';
  if (f < 60) return 'var(--chart-4)';
  return 'var(--chart-1)';
}

// Deterministic pseudo-random so shoppers don't jump on every render.
function rand(seed: number) {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

function FloorPlan({ zones, selected, onSelect }: { zones: Zone[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <svg viewBox="0 0 810 560" className="h-auto w-full" role="img" aria-label="Store floor plan with live shelf fill, shoppers and sensor alerts">
      <defs>
        <pattern id="floor" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0V24" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        </pattern>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <rect x="10" y="10" width="790" height="540" rx="16" fill="url(#floor)" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
      {zones.map((z, zi) => {
        const isShelf = !['checkout', 'entrance'].includes(z.zone_type);
        const color = isShelf ? fillColor(z.shelf_fill_pct) : z.zone_type === 'checkout' ? 'var(--chart-5)' : 'var(--chart-2)';
        const people = Math.min(40, z.occupancy ?? 0);
        const breach = !!z.alert;
        const sel = selected === z.zone_id;
        return (
          <g
            key={z.zone_id}
            tabIndex={0}
            role="button"
            aria-label={`${t(z.zone_name)}: ${isShelf ? `${Math.round(z.shelf_fill_pct ?? 0)}%, ` : ''}${z.occupancy ?? 0} ${t('shoppers')}${z.alert ? `, ${t(z.alert)}` : ''}`}
            onClick={() => onSelect(z.zone_id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(z.zone_id)}
            className="cursor-pointer outline-none"
          >
            <rect x={z.x} y={z.y} width={z.w} height={z.h} rx="10" fill={color} fillOpacity={sel ? 0.32 : 0.16} stroke={sel ? 'var(--signal)' : color} strokeWidth={sel ? 2.5 : 1.2} />
            {isShelf && (
              <rect x={z.x + 8} y={z.y + z.h - 14} width={(z.w - 16) * Math.max(0.02, (z.shelf_fill_pct ?? 0) / 100)} height="5" rx="2.5" fill={color} style={{ transition: 'width 0.8s ease' }} />
            )}
            {breach && (
              <rect x={z.x - 3} y={z.y - 3} width={z.w + 6} height={z.h + 6} rx="12" fill="none" stroke="var(--chart-3)" strokeWidth="2" filter="url(#glow)">
                <animate attributeName="opacity" values="1;0.2;1" dur="1.4s" repeatCount="indefinite" />
              </rect>
            )}
            {Array.from({ length: people }).map((_, i) => (
              <circle
                key={i}
                cx={z.x + 10 + rand(zi * 100 + i + (z.occupancy ?? 0)) * (z.w - 20)}
                cy={z.y + 28 + rand(zi * 100 + i * 7 + 3 + (z.occupancy ?? 0)) * Math.max(4, z.h - 50)}
                r="2.6"
                fill="#eef1f6"
                fillOpacity="0.85"
                style={{ transition: 'cx 1.2s ease, cy 1.2s ease' }}
              />
            ))}
            <text x={z.x + 10} y={z.y + 18} fontSize="12" fontWeight="600" fill="#eef1f6">{t(z.zone_name)}</text>
            <text x={z.x + z.w - 10} y={z.y + 18} fontSize="11" textAnchor="end" fill="rgba(238,241,246,.7)">
              {z.zone_type === 'cooler' && z.temperature_c != null
                ? `${z.temperature_c.toFixed(1)}°C`
                : z.zone_type === 'checkout'
                  ? `${t('Queue').toLowerCase()} ${z.queue_length ?? 0}`
                  : isShelf && z.shelf_fill_pct != null
                    ? `${Math.round(z.shelf_fill_pct)}%`
                    : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function DigitalTwin() {
  const [storeParam, setStore] = useUrlParam('store', '3');
  const { live, tick } = useLive();
  const { data, error, isPending } = useApi<Twin>(`/api/twin?store=${storeParam}`, { refetchMs: live ? LIVE_INTERVAL_MS : undefined, key: [live ? 0 : tick] });
  const [selected, setSelected] = useState<string | null>('Z08');
  const [replay, setReplay] = useState<number | null>(null);

  const frames = useMemo(() => Array.from(new Set((data?.history ?? []).map((h) => h.ts))), [data]);
  useEffect(() => setReplay(null), [storeParam]);

  const zones: Zone[] = useMemo(() => {
    if (!data) return [];
    if (replay == null || !frames[replay]) return data.zones;
    const at = frames[replay];
    return data.zones.map((z) => {
      const s = data.history.find((h) => h.ts === at && h.zone_id === z.zone_id);
      return s ? { ...z, ...s } : z;
    });
  }, [data, replay, frames]);

  const store = data?.stores.find((s) => s.store_id === data.store);
  const sel = zones.find((z) => z.zone_id === selected);
  const shoppers = zones.reduce((s, z) => s + (z.occupancy ?? 0), 0);
  const alerts = zones.filter((z) => z.alert);
  const shelfZones = zones.filter((z) => z.shelf_fill_pct != null && !['checkout', 'entrance'].includes(z.zone_type));
  const avgFill = shelfZones.length ? shelfZones.reduce((s, z) => s + (z.shelf_fill_pct ?? 0), 0) / shelfZones.length : null;
  const zoneHistory = (data?.history ?? []).filter((h) => h.zone_id === selected);
  const zoneLow = (data?.lowStock ?? []).filter((l) => l.category === sel?.category);
  const noStream = data && data.zones.every((z) => z.ts == null);

  return (
    <Page>
      <Hero
        eyebrow={t('Store digital twin')}
        title={store ? t('Snow Mart {c}, live from the floor', { c: store.city }) : t('Store digital twin')}
        lede={t('Every aisle mirrored from shelf-weight, cooler and queue sensors plus POS. Shelf colour = fill level, dots = shoppers, pulsing outline = alert. Click a zone to see what needs restocking.')}
        actions={
          data && (
            <Select
              label={t('Store')}
              value={String(data.store)}
              onChange={setStore}
              options={data.stores.map((s) => ({ value: String(s.store_id), label: `${s.city} · ${t(s.store_format)}` }))}
            />
          )
        }
      />

      {error ? (
        <Failed error={error} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
          <section className="rise relative min-w-0 overflow-hidden rounded-2xl bg-panel p-4 text-panel-foreground sm:p-5">
            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              <span className="flex items-center gap-2 font-semibold">
                {replay == null ? (
                  <><Radio className="h-4 w-4 text-signal" /> {live ? t('Live') : t('Paused')} · {data?.zones[0]?.ts ?? '—'}</>
                ) : (
                  <><History className="h-4 w-4 text-chart-4" /> {t('Replay')} · {frames[replay]}</>
                )}
              </span>
              <span className="flex items-center gap-1.5 text-panel-foreground/70"><Users className="h-4 w-4" /> <b className="tabular text-panel-foreground">{num(shoppers)}</b> {t('shoppers')}</span>
              <span className="text-panel-foreground/70">{t('Avg shelf fill')} <b className="tabular text-panel-foreground">{avgFill != null ? `${avgFill.toFixed(0)}%` : '—'}</b></span>
              <span className="text-panel-foreground/70">{t('POS today')} <b className="tabular text-signal">{data ? money(data.live.revenue) : '—'}</b></span>
              <span className="ml-auto flex items-center gap-3 text-[11px] text-panel-foreground/60">
                <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-chart-1" /> {t('healthy')}</span>
                <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-chart-4" /> {t('low')}</span>
                <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-chart-3" /> {t('critical')}</span>
              </span>
            </div>
            {isPending || !data ? <Loading h={420} /> : <FloorPlan zones={zones} selected={selected} onSelect={setSelected} />}
            {noStream && (
              <p className="mt-2 text-center text-xs text-panel-foreground/60">{t('No sensor stream yet — turn on LIVE in the header to start streaming store events.')}</p>
            )}
            {frames.length > 1 && (
              <div className="mt-3 flex items-center gap-3">
                <label htmlFor="replay" className="shrink-0 text-xs text-panel-foreground/70">{t('Last 30 min')}</label>
                <input
                  id="replay"
                  type="range"
                  min={0}
                  max={frames.length - 1}
                  value={replay ?? frames.length - 1}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setReplay(v === frames.length - 1 ? null : v);
                  }}
                  className="w-full accent-[var(--signal)]"
                />
                <button
                  onClick={() => setReplay(null)}
                  className={cn('shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold', replay == null ? 'bg-signal text-black' : 'border border-white/20 text-panel-foreground')}
                >
                  {t('LIVE')}
                </button>
              </div>
            )}
          </section>

          <div className="min-w-0 space-y-6">
            <Panel title={sel ? t(sel.zone_name) : t('Select a zone')} subtitle={sel ? `${t(sel.category)} · ${t(sel.zone_type)}` : t('Click any zone on the floor plan')} delay={60}>
              {sel ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-lg bg-secondary p-2">
                      <p className="text-[11px] text-muted-foreground">{t('Shoppers')}</p>
                      <p className="font-display text-xl font-semibold tabular">{sel.occupancy ?? '—'}</p>
                    </div>
                    <div className="rounded-lg bg-secondary p-2">
                      <p className="text-[11px] text-muted-foreground">{sel.zone_type === 'checkout' ? t('Queue') : t('Shelf fill')}</p>
                      <p className="font-display text-xl font-semibold tabular">
                        {sel.zone_type === 'checkout' ? (sel.queue_length ?? '—') : sel.shelf_fill_pct != null ? `${Math.round(sel.shelf_fill_pct)}%` : '—'}
                      </p>
                    </div>
                    <div className="rounded-lg bg-secondary p-2">
                      <p className="text-[11px] text-muted-foreground">{t('Temp')}</p>
                      <p className={cn('font-display text-xl font-semibold tabular', sel.zone_type === 'cooler' && (sel.temperature_c ?? 0) > 7 && 'text-risk')}>
                        {sel.temperature_c != null ? `${sel.temperature_c.toFixed(1)}°` : '—'}
                      </p>
                    </div>
                  </div>
                  {sel.alert && (
                    <p className="flex items-center gap-2 rounded-lg bg-risk/10 px-3 py-2 text-sm text-risk"><AlertTriangle className="h-4 w-4" /> {t(sel.alert)}</p>
                  )}
                  {zoneHistory.length > 1 && (
                    <div className="h-20" aria-label="Zone occupancy over the last 30 minutes">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={zoneHistory}>
                          <YAxis hide domain={['auto', 'auto']} />
                          <Tooltip content={<ChartTooltip />} />
                          <Line dataKey="occupancy" name={t('Shoppers')} stroke="var(--chart-2)" dot={false} strokeWidth={2} isAnimationActive={false} />
                          <Line dataKey={sel.zone_type === 'cooler' ? 'temperature_c' : 'shelf_fill_pct'} name={sel.zone_type === 'cooler' ? t('Temp °C') : t('Fill %')} stroke="var(--chart-1)" dot={false} strokeWidth={2} isAnimationActive={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                  {zoneLow.length > 0 ? (
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('Restock first')}</p>
                      <ul className="space-y-1.5">
                        {zoneLow.map((l) => (
                          <li key={l.sku} className="flex items-center justify-between gap-2 text-sm">
                            <span className="min-w-0 truncate">{l.product_name}</span>
                            <Badge variant={l.stock_status === 'Out of Stock' ? 'destructive' : 'warning'}>
                              {l.stock_status === 'Out of Stock' ? t('OOS') : t('{n} left', { n: num(l.on_hand_units) })}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    sel.zone_type !== 'checkout' && sel.zone_type !== 'entrance' && <p className="text-sm text-muted-foreground">{t('No low-stock SKUs in this zone.')}</p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t('Nothing selected.')}</p>
              )}
            </Panel>

            <Panel title={t('Open alerts')} subtitle={t('{n} in this store right now', { n: alerts.length })} delay={100}>
              {alerts.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('No alerts — store running smoothly.')}</p>
              ) : (
                <ul className="space-y-2">
                  {alerts.map((z) => (
                    <li key={z.zone_id}>
                      <button onClick={() => setSelected(z.zone_id)} className="flex w-full items-center gap-2 rounded-md p-1.5 text-left text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {z.alert?.startsWith('Cooler') ? <Thermometer className="h-4 w-4 text-risk" /> : z.alert?.startsWith('Long') ? <Users className="h-4 w-4 text-warning" /> : <AlertTriangle className="h-4 w-4 text-flow" />}
                        <span className="min-w-0 flex-1 truncate">{t(z.alert ?? '')}</span>
                        <span className="text-xs text-muted-foreground">{t(z.zone_name)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title={t('Tills')} subtitle={data ? t('{t} transactions · {u} units streamed today', { t: num(data.live.txns), u: num(data.live.units) }) : ''} delay={140}>
              <ul className="space-y-1.5">
                {(data?.recent ?? []).map((r, i) => (
                  <li key={`${r.ts}-${i}`} className="flash-in flex items-center gap-2 rounded px-1 text-sm">
                    <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{r.ts}</span>
                    <span className="min-w-0 flex-1 truncate">{r.product_name}</span>
                    <span className="font-semibold tabular">{money(r.revenue)}</span>
                  </li>
                ))}
                {data && data.recent.length === 0 && <li className="text-sm text-muted-foreground">{t('No live sales in this store yet.')}</li>}
              </ul>
              {data && store && <p className="mt-3 text-[11px] text-muted-foreground">{t('{f} · {s} sq ft · {r} · fill {p}', { f: t(store.store_format), s: num(store.sqft), r: t(store.region), p: pct((avgFill ?? 0) / 100, 0) })}</p>}
            </Panel>
          </div>
        </div>
      )}
    </Page>
  );
}
