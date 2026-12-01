'use client';

import { CHART_THEME } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Segmented, Select, money, num, pct, platformOptions, shortDate, titleColor, titleOptions, useApi } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { tr as t } from '@/lib/i18n';
import { METRICS, addSums, children, corr, strength, type Fmt, type MetricDef, type Sums } from '@/lib/metric-tree';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { ArrowDownRight, ArrowUpRight, Bot, FlaskConical, Maximize, Minus, Plus, Rocket, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Row = Partial<Sums> & { d?: string; title?: string };
type Data = {
  days: number;
  daily: Row[];
  byTitle: Row[];
  ab: { id: number; name: string; title: string; metric: string; lift: number; p: number; verdict: string; status: string }[];
  plan: { scale_up: number; cut: number; delta_day: number; current_day: number } | null;
  events: { title: string; name: string; start_date: string; dau_lift: number; rev_lift: number }[];
};
type Computed = { def: MetricDef; value: number | null; prev: number | null; yoy: number | null; series: { d: string; v: number | null }[] };

const fmtv = (f: Fmt, v: number | null | undefined) =>
  f === 'money' ? money(v) : f === 'money2' ? money(v, 2) : f === 'num' ? num(v) : f === 'pct' ? pct(v, 1) : pct(v, 2);
const rel = (a: number | null, b: number | null) => (a != null && b ? a / b - 1 : null);

// Canvas layout (px in canvas space).
const NODE_W = 196;
const COL = 214;
const Y = { 1: 30, 2: 290, 3: 560 } as const;
const STRAT_Y = 790;
const CANVAS_W = 8 * COL + 40;
const CANVAS_H = 960;

function layout() {
  const leaves = METRICS.filter((m) => m.level === 3);
  const pos = new Map<string, { x: number; y: number }>();
  leaves.forEach((m, i) => pos.set(m.id, { x: 20 + i * COL, y: Y[3] }));
  for (const m of METRICS.filter((x) => x.level === 2)) {
    const xs = children(m.id).map((c) => pos.get(c.id)!.x);
    pos.set(m.id, { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Y[2] });
  }
  const l2 = METRICS.filter((x) => x.level === 2).map((m) => pos.get(m.id)!.x);
  pos.set('revenue', { x: (Math.min(...l2) + Math.max(...l2)) / 2, y: Y[1] });
  return pos;
}
const POS = layout();

function Chip({ v }: { v: number | null }) {
  if (v == null || !Number.isFinite(v)) return <span className="text-[11px] text-muted-foreground">—</span>;
  const Icon = v >= 0 ? ArrowUpRight : ArrowDownRight;
  return <span className={cn('inline-flex items-center text-[11px] font-semibold tabular', v >= 0 ? 'text-success' : 'text-risk')}><Icon className="h-3 w-3" />{pct(Math.abs(v), 1)}</span>;
}

function Spark({ series, color }: { series: { d: string; v: number | null }[]; color: string }) {
  return (
    <div className="h-10">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series.slice(-90)} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs><linearGradient id={`sg-${color.replace(/[^a-z0-9]/gi, '')}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.35} /><stop offset="100%" stopColor={color} stopOpacity={0} /></linearGradient></defs>
          <YAxis hide domain={['auto', 'auto']} />
          <Area dataKey="v" stroke={color} strokeWidth={1.5} fill={`url(#sg-${color.replace(/[^a-z0-9]/gi, '')})`} isAnimationActive={false} connectNulls />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function NodeCard({ c, days, selected, onClick }: { c: Computed; days: number; selected: boolean; onClick: () => void }) {
  const p = POS.get(c.def.id)!;
  const big = c.def.level === 1;
  const color = big ? 'var(--chart-1)' : c.def.level === 2 ? 'var(--chart-2)' : 'var(--chart-5)';
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerDown={(e) => e.stopPropagation()}
      style={{ left: p.x, top: p.y, width: NODE_W }}
      className={cn(
        'absolute rounded-xl border bg-card p-3 text-left shadow-sm transition-shadow hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'border-primary ring-2 ring-primary/40',
        big && 'border-primary/60',
      )}
    >
      <p className="flex items-center gap-1.5 truncate text-xs font-semibold"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />{t(c.def.label)}</p>
      <p className={cn('mt-1 font-display font-semibold tracking-tight tabular', big ? 'text-4xl' : 'text-2xl')}>{fmtv(c.def.fmt, c.value)}</p>
      <Spark series={c.series} color={color} />
      <div className="mt-1 grid grid-cols-2 gap-1 border-t pt-1.5">
        <div><p className="text-[10px] text-muted-foreground">{t('vs prev {n}d', { n: days })}</p><Chip v={rel(c.value, c.prev)} /></div>
        <div><p className="text-[10px] text-muted-foreground">{t('YoY')}</p><Chip v={rel(c.value, c.yoy)} /></div>
      </div>
      {c.def.lag ? <p className="mt-1 text-[10px] text-muted-foreground">{t('cohorts ≥ {n} days old', { n: c.def.lag })}</p> : null}
    </button>
  );
}

type Card = { anchor: string; icon: typeof FlaskConical; kicker: string; title: string; body: string; href: string; cta: string };

function strategyCards(d: Data): Card[] {
  const cards: Card[] = [];
  const wins = d.ab.filter((a) => a.verdict === 'Treatment wins');
  const sp = wins.find((a) => a.name === 'Starter Pack Price');
  if (sp) cards.push({ anchor: 'fp7', icon: FlaskConical, kicker: t('A/B winner'), title: t(sp.name), body: t('{m}: {l} lift (p < 0.001) in {g}', { m: t(sp.metric), l: pct(sp.lift, 0, true), g: sp.title }), href: '/experiments?exp=' + sp.id, cta: t('Ship winner') });
  const tu = wins.find((a) => a.name === 'Short Tutorial');
  if (tu) cards.push({ anchor: 'tutorial', icon: FlaskConical, kicker: t('A/B winner'), title: t(tu.name), body: t('{m}: {l} lift (p < 0.001) in {g}', { m: t(tu.metric), l: pct(tu.lift, 0, true), g: tu.title }), href: '/experiments?exp=' + tu.id, cta: t('Ship winner') });
  if (d.plan) cards.push({ anchor: 'installs', icon: Wallet, kicker: t('UA budget plan'), title: t('Shift spend to high-LTV campaigns'), body: t('{u} campaigns to scale, {c} to cut · net {d}/day', { u: d.plan.scale_up, c: d.plan.cut, d: `${d.plan.delta_day >= 0 ? '+' : ''}${money(d.plan.delta_day)}` }), href: '/growth', cta: t('Open plan') });
  const ev = d.events[0];
  if (ev) cards.push({ anchor: 'stickiness', icon: Rocket, kicker: t('Live-ops'), title: t(ev.name), body: t('{g} · {s} · DAU {a}, revenue {r}', { g: ev.title, s: shortDate(ev.start_date), a: pct(ev.dau_lift, 0, true), r: pct(ev.rev_lift, 0, true) }), href: '/liveops', cta: t('Plan next event') });
  return cards;
}

export function MetricTree() {
  const [title, setTitle] = useUrlParam('title', 'ALL');
  const [platform, setPlatform] = useUrlParam('platform', 'ALL');
  const [daysP, setDays] = useUrlParam('days', '30');
  const [sel, setSel] = useUrlParam('metric', 'revenue');
  const { data, error, isPending } = useApi<Data>(`/api/tree?title=${title}&platform=${platform}&days=${daysP}`);

  const computed = useMemo(() => {
    if (!data) return null;
    const rows = [...data.daily].sort((a, b) => String(a.d).localeCompare(String(b.d)));
    const n = data.days;
    const last = rows.length - 1;
    const slice = (from: number, to: number) => addSums(rows.slice(Math.max(0, from), Math.max(0, to + 1)));
    const out = new Map<string, Computed>();
    for (const def of METRICS) {
      const end = last - (def.lag ?? 0);
      const cur = slice(end - n + 1, end);
      const prev = slice(end - 2 * n + 1, end - n);
      const yoy = end - 365 - n + 1 >= 0 ? slice(end - 365 - n + 1, end - 365) : null;
      const series: { d: string; v: number | null }[] = [];
      for (let i = Math.max(6, end - 179); i <= end; i++) series.push({ d: String(rows[i].d), v: def.value(slice(i - 6, i)) });
      out.set(def.id, { def, value: def.value(cur), prev: def.value(prev), yoy: yoy ? def.value(yoy) : null, series });
    }
    return out;
  }, [data]);

  const links = useMemo(() => {
    if (!computed) return [];
    return METRICS.filter((m) => m.parent).map((m) => {
      const a = computed.get(m.id)!.series, b = computed.get(m.parent!)!.series;
      const bm = new Map(b.map((x) => [x.d, x.v]));
      const r = corr(a.map((x) => x.v), a.map((x) => bm.get(x.d) ?? null));
      return { from: m.parent!, to: m.id, r, s: strength(r) };
    });
  }, [computed]);

  // Pan & zoom
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ k: 0.7, x: 0, y: 0 });
  const fit = () => {
    const w = box.current?.clientWidth ?? 1200;
    const k = Math.min(1, (w - 32) / CANVAS_W);
    setView({ k, x: (w - CANVAS_W * k) / 2, y: 16 });
  };
  useEffect(() => { fit(); }, [computed != null]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useRef<{ x: number; y: number } | null>(null);

  const selected = computed?.get(sel) ?? computed?.get('revenue');
  const cards = data ? strategyCards(data) : [];
  const titleRows = useMemo(() => {
    if (!data || !selected) return [];
    return data.byTitle.map((r) => ({ title: String(r.title), v: selected.def.value(addSums([r])) })).sort((a, b) => (b.v ?? 0) - (a.v ?? 0));
  }, [data, selected]);
  const maxT = Math.max(...titleRows.map((r) => r.v ?? 0), 1e-9);

  const ask = (q: string) => window.dispatchEvent(new CustomEvent('cowork:ask', { detail: t(q) }));

  return (
    <Page className="max-w-[1600px]">
      <Hero
        eyebrow={t('Metric Tree · how every input rolls up to revenue')}
        title={t('Which lever moves revenue the most?')}
        lede={t('A Mixpanel-style KPI tree on governed Snowflake data: each node is computed live from DAILY_KPIS and player cohorts, and link strength is the measured correlation of the two metrics over the last 180 days.')}
        actions={
          <>
            <Select label={t('Title')} value={title} onChange={setTitle} options={titleOptions()} />
            <Select label={t('Platform')} value={platform} onChange={setPlatform} options={platformOptions()} />
            <Segmented label={t('Period')} value={daysP} onChange={setDays} options={[{ value: '7', label: t('7d') }, { value: '30', label: t('30d') }, { value: '90', label: t('90d') }]} />
          </>
        }
      />
      {error ? <Failed error={error} /> : isPending || !computed || !data ? <Loading h={640} /> : (
        <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
          <div
            ref={box}
            className="rise relative h-[760px] cursor-grab touch-none overflow-hidden rounded-2xl border bg-card active:cursor-grabbing"
            onPointerDown={(e) => { drag.current = { x: e.clientX - view.x, y: e.clientY - view.y }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}
            onPointerMove={(e) => { if (drag.current) { const d = drag.current; setView((v) => ({ ...v, x: e.clientX - d.x, y: e.clientY - d.y })); } }}
            onPointerUp={() => { drag.current = null; }}
            onWheel={(e) => { const k = Math.min(1.6, Math.max(0.35, view.k * (e.deltaY < 0 ? 1.08 : 0.92))); setView((v) => ({ ...v, k })); }}
          >
            <div className="bg-dotgrid pointer-events-none absolute inset-0 opacity-40" />
            <div className="absolute left-0 top-0 origin-top-left" style={{ width: CANVAS_W, height: CANVAS_H, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
              {(['Level 1 metric', 'Level 2 drivers', 'Level 3 inputs', 'Strategy'] as const).map((l, i) => (
                <p key={l} className="absolute left-0 font-display text-sm font-semibold text-muted-foreground" style={{ top: [Y[1], Y[2], Y[3], STRAT_Y][i] - 24 }}>{t(l)}</p>
              ))}
              <svg width={CANVAS_W} height={CANVAS_H} className="pointer-events-none absolute inset-0">
                {links.map((l) => {
                  const a = POS.get(l.from)!, b = POS.get(l.to)!;
                  const x1 = a.x + NODE_W / 2, y1 = a.y + (l.from === 'revenue' ? 196 : 178), x2 = b.x + NODE_W / 2, y2 = b.y - 4;
                  const my = (y1 + y2) / 2;
                  const col = l.s === 'Strong' ? 'var(--chart-1)' : l.s === 'Moderate' ? 'var(--chart-2)' : 'var(--muted-foreground)';
                  return <path key={l.to} d={`M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`} fill="none" stroke={col} strokeWidth={l.s === 'Strong' ? 2.2 : 1.5} strokeDasharray={l.s === 'Weak' ? '4 4' : undefined} opacity={0.8} />;
                })}
                {cards.map((c) => {
                  const b = POS.get(c.anchor)!;
                  return <path key={c.anchor} d={`M${b.x + NODE_W / 2},${b.y + 196} L${b.x + NODE_W / 2},${STRAT_Y - 4}`} stroke="var(--signal)" strokeDasharray="3 4" strokeWidth={1.4} fill="none" />;
                })}
              </svg>
              {links.map((l) => {
                const a = POS.get(l.from)!, b = POS.get(l.to)!;
                const x = (a.x + b.x) / 2 + NODE_W / 2, y = ((a.y + (l.from === 'revenue' ? 196 : 178)) + b.y) / 2;
                return (
                  <span key={l.to} title={l.r != null ? `r = ${l.r.toFixed(2)}` : undefined}
                    className={cn('absolute -translate-x-1/2 -translate-y-1/2 rounded-full border bg-card px-2 py-0.5 text-[10px] font-semibold shadow-sm',
                      l.s === 'Strong' ? 'border-primary/60 text-primary' : l.s === 'Moderate' ? 'border-flow/60 text-flow' : 'text-muted-foreground')}
                    style={{ left: x, top: y }}>
                    {t(l.s)}{l.r != null ? ` · ${l.r >= 0 ? '+' : '−'}${Math.abs(l.r).toFixed(2)}` : ''}
                  </span>
                );
              })}
              {Array.from(computed.values()).map((c) => <NodeCard key={c.def.id} c={c} days={data.days} selected={selected?.def.id === c.def.id} onClick={() => setSel(c.def.id)} />)}
              {cards.map((c) => {
                const b = POS.get(c.anchor)!;
                const Icon = c.icon;
                return (
                  <div key={c.anchor} onPointerDown={(e) => e.stopPropagation()} className="absolute rounded-xl border border-dashed border-signal/60 bg-card/95 p-3 text-xs shadow-sm" style={{ left: b.x - 6, top: STRAT_Y, width: NODE_W + 12 }}>
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-signal"><Icon className="h-3.5 w-3.5" />{c.kicker}</p>
                    <p className="mt-1 font-display text-sm font-semibold">{c.title}</p>
                    <p className="mt-1 text-muted-foreground">{c.body}</p>
                    <Link href={c.href} className="mt-2 inline-block font-semibold text-primary hover:underline">{c.cta} →</Link>
                  </div>
                );
              })}
            </div>
            <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border bg-card p-1 shadow-lg" onPointerDown={(e) => e.stopPropagation()}>
              <button type="button" aria-label={t('Zoom out')} onClick={() => setView((v) => ({ ...v, k: Math.max(0.35, v.k * 0.85) }))} className="rounded-full p-2 hover:bg-secondary"><Minus className="h-4 w-4" /></button>
              <button type="button" aria-label={t('Fit to screen')} onClick={fit} className="rounded-full p-2 hover:bg-secondary"><Maximize className="h-4 w-4" /></button>
              <button type="button" aria-label={t('Zoom in')} onClick={() => setView((v) => ({ ...v, k: Math.min(1.6, v.k * 1.15) }))} className="rounded-full p-2 hover:bg-secondary"><Plus className="h-4 w-4" /></button>
              <span className="px-2 text-xs tabular text-muted-foreground">{Math.round(view.k * 100)}%</span>
            </div>
            <div className="absolute right-4 top-4 flex gap-2 rounded-lg border bg-card/90 px-3 py-1.5 text-[10px]" onPointerDown={(e) => e.stopPropagation()}>
              <span className="font-semibold text-primary">{t('Strong')} |r| ≥ 0.6</span><span className="font-semibold text-flow">{t('Moderate')} ≥ 0.3</span><span className="text-muted-foreground">{t('Weak')}</span>
            </div>
          </div>

          {selected && (
            <aside className="rise space-y-4 rounded-2xl border bg-card p-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">{t(selected.def.level === 1 ? 'Level 1 metric' : selected.def.level === 2 ? 'Level 2 drivers' : 'Level 3 inputs')}</p>
                <h2 className="font-display text-2xl font-semibold">{t(selected.def.label)}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{t(selected.def.description)}</p>
              </div>
              <div className="flex items-baseline gap-3">
                <span className="font-display text-4xl font-semibold tabular">{fmtv(selected.def.fmt, selected.value)}</span>
                <span className="text-xs">{t('vs prev {n}d', { n: data.days })} <Chip v={rel(selected.value, selected.prev)} /></span>
                <span className="text-xs">{t('YoY')} <Chip v={rel(selected.value, selected.yoy)} /></span>
              </div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={selected.series} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={50} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={(v) => fmtv(selected.def.fmt, v)} axisLine={false} tickLine={false} width={56} domain={['auto', 'auto']} />
                    <Tooltip contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} labelFormatter={(l) => shortDate(String(l))} formatter={(v) => [fmtv(selected.def.fmt, Number(v)), t('7-day rolling')]} />
                    <Line dataKey="v" stroke="var(--chart-1)" strokeWidth={2} dot={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="-mt-2 text-[11px] text-muted-foreground">{t('Last 180 days, 7-day rolling')}</p>
              <div>
                <p className="mb-2 text-xs font-semibold">{t('By title · last {n} days', { n: data.days })}</p>
                <ul className="space-y-1.5">
                  {titleRows.map((r) => (
                    <li key={r.title} className="text-xs">
                      <div className="flex justify-between"><span>{r.title}</span><span className="font-semibold tabular">{fmtv(selected.def.fmt, r.v)}</span></div>
                      <div className="mt-0.5 h-1.5 rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${(100 * (r.v ?? 0)) / maxT}%`, background: titleColor(r.title) }} /></div>
                    </li>
                  ))}
                </ul>
              </div>
              {children(selected.def.id).length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold">{t('Drivers')}</p>
                  <ul className="space-y-1 text-xs">
                    {children(selected.def.id).map((ch) => {
                      const l = links.find((x) => x.to === ch.id);
                      return (
                        <li key={ch.id}>
                          <button type="button" onClick={() => setSel(ch.id)} className="flex w-full justify-between rounded-md px-2 py-1 hover:bg-secondary">
                            <span>{t(ch.label)}</span><span className="text-muted-foreground">{t(l?.s ?? 'Weak')}{l?.r != null ? ` · r ${l.r.toFixed(2)}` : ''}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              <div className="rounded-lg bg-secondary/60 p-3 text-xs">
                <p><span className="font-semibold">{t('Formula')}:</span> {t(selected.def.formula)}</p>
                <p className="mt-1"><span className="font-semibold">{t('Source')}:</span> <code>DEMO.MOBILE_GAMING.{selected.def.source}</code></p>
              </div>
              <Button className="w-full" onClick={() => ask(selected.def.ask)}><Bot className="h-4 w-4" /> {t('Ask CoWork about this metric')}</Button>
            </aside>
          )}
        </div>
      )}
    </Page>
  );
}
