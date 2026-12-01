'use client';

import { EVENT_STYLE } from '@/app/command-center';
import { Failed, Hero, Loading, Page, Panel, Segmented, Select, num, pct, regionOptions, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight, EyeOff, GitBranch, LogOut, Route, X } from 'lucide-react';
import { useMemo, useState } from 'react';

type Node = { step: number; ev: string; bd: string; n: number };
type Edge = { step: number; from: string; to: string; n: number };
type Data = { anchor: string; before: boolean; steps: number; days: number; breakdown: string; hide: string[]; collapse: boolean; nodes: Node[]; edges: Edge[]; paths: { path: string; n: number }[] };

const EVENTS = ['session_start', 'search', 'view_item', 'add_to_cart', 'begin_checkout', 'purchase', 'checkout_error', 'session_end'];
const label = (ev: string) => t(EVENT_STYLE[ev]?.label ?? ev);
const BD_COLORS: Record<string, string> = { Web: 'var(--chart-1)', iOS: 'var(--chart-2)', Android: 'var(--chart-3)' };
const PALETTE = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-axis)'];

// Layout constants (px)
const COL_W = 250;
const BAR_W = 16;
const TOP = 40;
const H = 560;
const GAP = 16;

type Placed = { step: number; ev: string; n: number; y: number; h: number; parts: { bd: string; n: number }[] };

function useLayout(d: Data | undefined) {
  return useMemo(() => {
    if (!d) return null;
    const bds = Array.from(new Set(d.nodes.map((n) => n.bd))).sort((a, b) => (a === 'Web' ? -1 : b === 'Web' ? 1 : a.localeCompare(b)));
    const color = (bd: string) => BD_COLORS[bd] ?? PALETTE[bds.indexOf(bd) % PALETTE.length];
    const total = d.nodes.filter((n) => n.step === 0).reduce((s, n) => s + n.n, 0) || 1;
    const cols: Placed[][] = [];
    for (let k = 0; k < d.steps; k++) {
      const byEv = new Map<string, Placed>();
      for (const n of d.nodes.filter((x) => x.step === k)) {
        const p = byEv.get(n.ev) ?? { step: k, ev: n.ev, n: 0, y: 0, h: 0, parts: [] };
        p.n += n.n;
        p.parts.push({ bd: n.bd, n: n.n });
        byEv.set(n.ev, p);
      }
      const rank = (e: string) => (e === 'Drop-off' ? 2 : e === 'Other events' ? 1 : 0);
      const list = Array.from(byEv.values()).sort((a, b) => rank(a.ev) - rank(b.ev) || b.n - a.n);
      const scale = (H - GAP * Math.max(0, list.length - 1)) / total;
      let y = TOP;
      for (const p of list) {
        p.parts.sort((a, b) => bds.indexOf(a.bd) - bds.indexOf(b.bd));
        p.y = y;
        p.h = Math.max(3, p.n * scale);
        y += p.h + GAP;
      }
      cols.push(list);
    }
    // Ribbons: stack outgoing from the top of the source bar and incoming from the top of the target bar.
    const out = new Map<string, number>(), inc = new Map<string, number>();
    const find = (k: number, ev: string) => cols[k]?.find((p) => p.ev === ev);
    const ribbons = [...d.edges].sort((a, b) => b.n - a.n).flatMap((e) => {
      const s = find(e.step, e.from), tg = find(e.step + 1, e.to);
      if (!s || !tg) return [];
      const ws = (e.n / s.n) * s.h, wt = (e.n / tg.n) * tg.h;
      const ks = `${s.step}|${s.ev}`, kt = `${tg.step}|${tg.ev}`;
      const ys = s.y + (out.get(ks) ?? 0), yt = tg.y + (inc.get(kt) ?? 0);
      out.set(ks, (out.get(ks) ?? 0) + ws);
      inc.set(kt, (inc.get(kt) ?? 0) + wt);
      return [{ e, s, tg, ys, yt, ws, wt }];
    });
    const height = Math.max(...cols.map((c) => (c.length ? c[c.length - 1].y + c[c.length - 1].h : 0))) + 30;
    return { cols, ribbons, total, bds, color, height };
  }, [d]);
}

export function UserFlows() {
  const [anchor, setAnchor] = useUrlParam('anchor', 'session_start');
  const [dir, setDir] = useUrlParam('dir', 'after');
  const [steps, setSteps] = useUrlParam('steps', '5');
  const [rowsP, setRows] = useUrlParam('rows', '4');
  const [days, setDays] = useUrlParam('days', '7');
  const [breakdown, setBreakdown] = useUrlParam('breakdown', 'platform');
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [hideP, setHide] = useUrlParam('hide', '');
  const [collapse, setCollapse] = useUrlParam('collapse', '1');
  const hide = hideP ? hideP.split(',') : [];
  const qs = new URLSearchParams({ anchor, dir, steps, rows: rowsP, days, breakdown, region, hide: hideP, collapse }).toString();
  const { data, error, isPending, isFetching } = useApi<Data>(`/api/flows?${qs}`);
  const L = useLayout(data);
  const [menu, setMenu] = useState<{ step: number; ev: string; x: number; y: number } | null>(null);
  const [focus, setFocus] = useState<{ step: number; ev: string } | null>(null);
  const [hover, setHover] = useState<{ text: string; x: number; y: number } | null>(null);
  // Path picked in the side list; its events by step are highlighted in the diagram.
  const [picked, setPicked] = useState<string | null>(null);
  const pickedEvs = useMemo(() => {
    if (!picked || !data?.paths.some((p) => p.path === picked)) return null;
    return picked.split(' → ');
  }, [picked, data]);
  const onPath = (step: number, ev: string) => pickedEvs?.[step] === ev;

  const nSteps = Number(steps);
  const before = dir === 'before';
  const PAD = before ? 190 : 20;
  const colX = (k: number) => PAD + (before ? nSteps - 1 - k : k) * COL_W;
  const W = PAD + nSteps * COL_W + (before ? 0 : 0);

  const insights = useMemo(() => {
    if (!data || !L) return [];
    const out: { icon: typeof Route; title: string; body: string }[] = [];
    const top = data.paths[0];
    if (top) out.push({ icon: Route, title: t('Most common path'), body: `${top.path.split(' → ').map(label).join(' → ')} · ${pct(top.n / L.total, 1)}` });
    const buy = data.paths.find((p) => p.path.includes('purchase'));
    if (buy) out.push({ icon: GitBranch, title: t('Top path to a purchase'), body: `${buy.path.split(' → ').map(label).join(' → ')} · ${num(buy.n)} ${t('sessions')}` });
    const drops = L.cols.map((c, k) => ({ k, n: c.filter((p) => p.ev === 'Drop-off' || p.ev === 'session_end').reduce((s, p) => s + p.n, 0) })).filter((x) => x.k > 0);
    const worst = drops.sort((a, b) => b.n - a.n)[0];
    if (worst?.n) out.push({ icon: LogOut, title: t('Biggest exit step'), body: t('Step {k}: {p} of sessions end or drop off', { k: worst.k + 1, p: pct(worst.n / L.total, 1) }) });
    const errOut = data.edges.filter((e) => e.from === 'checkout_error');
    const errN = errOut.reduce((s, e) => s + e.n, 0);
    if (errN) {
      const saved = errOut.filter((e) => e.to === 'purchase').reduce((s, e) => s + e.n, 0);
      out.push({ icon: X, title: t('After a checkout error'), body: t('{p} of shoppers still complete the order; {q} abandon', { p: pct(saved / errN, 0), q: pct(1 - saved / errN, 0) }) });
    }
    if (data.breakdown === 'platform') {
      const rate = (bd: string) => {
        const start = data.nodes.filter((n) => n.step === 0 && n.bd === bd).reduce((s, n) => s + n.n, 0);
        const p = data.nodes.filter((n) => n.ev === 'purchase' && n.bd === bd).reduce((s, n) => s + n.n, 0);
        return start ? p / start : null;
      };
      const w = rate('Web'), i = rate('iOS'), a = rate('Android');
      if (w != null && i != null && a != null) out.push({ icon: GitBranch, title: t('Web vs iOS vs Android'), body: t('Purchase within the flow: Web {w} · iOS {i} · Android {a}', { w: pct(w, 2), i: pct(i, 2), a: pct(a, 2) }) });
    }
    return out;
  }, [data, L]);

  const focusPaths = useMemo(() => {
    if (!data || !focus) return [];
    return data.paths.filter((p) => p.path.split(' → ')[focus.step] === focus.ev).slice(0, 12);
  }, [data, focus]);

  return (
    <Page className="max-w-[1600px]">
      <Hero
        eyebrow={t('User Flows · what shoppers do next')}
        title={t('How do sessions actually unfold?')}
        lede={t('A Mixpanel-style flow over the raw clickstream in Snowflake: every session is ordered, anchored on an event and followed step by step, split by platform, region, acquisition channel or country.')}
      />

      <div className="rise flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        <Segmented label={t('Period')} value={days} onChange={setDays} options={[{ value: '1', label: t('Last day') }, { value: '3', label: '3D' }, { value: '7', label: '7D' }]} />
        <Select label={t('Start')} value={anchor} onChange={setAnchor} options={EVENTS.map((e) => ({ value: e, label: label(e) }))} />
        <Segmented label={t('Direction')} value={dir} onChange={setDir} options={[{ value: 'after', label: t('Steps after') }, { value: 'before', label: t('Steps before') }]} />
        <div className="flex items-center gap-1 rounded-lg border px-1">
          <button type="button" aria-label={t('Remove a step')} disabled={nSteps <= 3} onClick={() => setSteps(String(nSteps - 1))} className="rounded p-1 hover:bg-secondary disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
          <span className="px-1 text-xs tabular">{t('{n} steps', { n: nSteps })}</span>
          <button type="button" aria-label={t('Add a step')} disabled={nSteps >= 6} onClick={() => setSteps(String(nSteps + 1))} className="rounded p-1 hover:bg-secondary disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <Select label={t('Rows')} value={rowsP} onChange={setRows} options={[3, 4, 5, 6, 8].map((n) => ({ value: String(n), label: t('{n} rows', { n }) }))} />
        <Select label={t('Breakdown')} value={breakdown} onChange={setBreakdown} options={[{ value: 'platform', label: t('Platform') }, { value: 'region', label: t('Region') }, { value: 'channel', label: t('Acquisition channel') }, { value: 'country', label: t('Country') }]} />
        <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
        <button type="button" role="switch" aria-checked={collapse === '1'} onClick={() => setCollapse(collapse === '1' ? '0' : '1')} className={cn('rounded-lg border px-2.5 py-1.5 text-xs', collapse === '1' ? 'border-primary/60 bg-primary/10 text-primary' : 'text-muted-foreground')}>
          {t('Collapse repeats')}
        </button>
        {hide.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 text-xs">
            <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
            {hide.map((h) => (
              <button key={h} type="button" onClick={() => setHide(hide.filter((x) => x !== h).join(','))} className="flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 hover:bg-secondary/70">
                {label(h)} <X className="h-3 w-3" />
              </button>
            ))}
          </div>
        )}
        {isFetching && <span className="ml-auto text-xs text-muted-foreground">{t('Loading…')}</span>}
      </div>

      {error ? <Failed error={error} /> : isPending || !data || !L ? <Loading h={600} /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {insights.map((i) => {
              const Icon = i.icon;
              return (
                <div key={i.title} className="rise rounded-xl border bg-card p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-primary"><Icon className="h-3.5 w-3.5" />{i.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{i.body}</p>
                </div>
              );
            })}
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
            <section className="rise relative overflow-x-auto rounded-2xl border bg-card" onClick={() => setMenu(null)}>
              <div className="flex flex-wrap items-center gap-3 px-4 pt-3 text-xs">
                {L.bds.map((b) => <span key={b} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: L.color(b) }} />{t(b)}</span>)}
                <span className="ml-auto text-muted-foreground">{t('{n} sessions anchored on {e} · last {d} days', { n: num(L.total), e: label(data.anchor), d: data.days })}</span>
              </div>
              <div className="relative" style={{ width: W, height: L.height }}>
                <svg width={W} height={L.height} className="absolute inset-0">
                  <defs>
                    <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="var(--muted-foreground)" strokeWidth="2" opacity="0.5" /></pattern>
                  </defs>
                  {L.ribbons.map(({ e, s, tg, ys, yt, ws, wt }) => {
                    const x1 = before ? colX(s.step) : colX(s.step) + BAR_W;
                    const x2 = before ? colX(tg.step) + BAR_W : colX(tg.step);
                    const mx = (x1 + x2) / 2;
                    const d = `M${x1},${ys} C${mx},${ys} ${mx},${yt} ${x2},${yt} L${x2},${yt + wt} C${mx},${yt + wt} ${mx},${ys + ws} ${x1},${ys + ws} Z`;
                    const hot = focus && ((focus.step === s.step && focus.ev === s.ev) || (focus.step === tg.step && focus.ev === tg.ev));
                    const lit = pickedEvs ? onPath(s.step, s.ev) && onPath(tg.step, tg.ev) : false;
                    return (
                      <path key={`${e.step}-${e.from}-${e.to}`} d={d} fill={lit ? 'var(--primary)' : 'var(--muted-foreground)'}
                        fillOpacity={pickedEvs ? (lit ? 0.6 : 0.05) : hot ? 0.38 : focus ? 0.07 : 0.16}
                        className="transition-[fill-opacity] hover:fill-opacity-40"
                        onMouseMove={(m) => setHover({ text: `${label(e.from)} → ${label(e.to)}: ${num(e.n)} ${t('sessions')} · ${pct(e.n / s.n, 1)} ${t('of')} ${label(e.from)}`, x: m.nativeEvent.offsetX, y: m.nativeEvent.offsetY })}
                        onMouseLeave={() => setHover(null)} />
                    );
                  })}
                  {L.cols.flat().map((p) => {
                    let y = p.y;
                    const x = colX(p.step);
                    const dim = pickedEvs && !onPath(p.step, p.ev) ? 0.25 : 1;
                    if (p.ev === 'Drop-off') return <rect key={`${p.step}-d`} x={x} y={p.y} width={BAR_W} height={p.h} rx={2} fill="var(--muted-foreground)" opacity={0.55} />;
                    if (p.ev === 'Other events') return <rect key={`${p.step}-o`} x={x} y={p.y} width={BAR_W} height={p.h} rx={2} fill="url(#hatch)" stroke="var(--muted-foreground)" strokeOpacity={0.5} />;
                    return p.parts.map((part) => {
                      const h = (part.n / p.n) * p.h;
                      const r = <rect key={`${p.step}-${p.ev}-${part.bd}`} x={x} y={y} width={BAR_W} height={Math.max(0.5, h)} fill={L.color(part.bd)} opacity={dim} />;
                      y += h;
                      return r;
                    });
                  })}
                </svg>
                {L.cols.flat().map((p) => {
                  const x = colX(p.step) + (before ? -168 : BAR_W + 6);
                  const st = EVENT_STYLE[p.ev];
                  const Icon = st?.icon;
                  return (
                    <button key={`${p.step}-${p.ev}-l`} type="button"
                      onClick={(e) => { e.stopPropagation(); setMenu({ step: p.step, ev: p.ev, x: x, y: p.y + 30 }); }}
                      className={cn('absolute flex w-[162px] items-center gap-1.5 rounded-md border bg-card/95 px-2 py-1 text-left text-xs shadow-sm hover:border-primary/60',
                        focus?.step === p.step && focus.ev === p.ev && 'border-primary ring-1 ring-primary/40',
                        pickedEvs && (onPath(p.step, p.ev) ? 'border-primary bg-primary/10 ring-2 ring-primary/50' : 'opacity-40'))}
                      style={{ left: x, top: p.y }}>
                      {Icon ? <Icon className={cn('h-3.5 w-3.5 shrink-0', st.cls)} /> : p.ev === 'Drop-off' ? <LogOut className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <EyeOff className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                      <span className="min-w-0 flex-1 truncate font-medium">{label(p.ev)}</span>
                      <span className="shrink-0 tabular text-muted-foreground">{pct(p.n / L.total, 1)}</span>
                    </button>
                  );
                })}
                {Array.from({ length: nSteps }, (_, k) => (
                  <p key={k} className="absolute text-[11px] font-semibold uppercase tracking-wider text-muted-foreground" style={{ left: colX(k), top: 12 }}>
                    {k === 0 ? label(data.anchor) : t(before ? 'Step -{k}' : 'Step {k}', { k })}
                  </p>
                ))}
                {menu && (
                  <div className="absolute z-10 w-52 rounded-lg border bg-popover p-1 text-sm shadow-xl" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-secondary" onClick={() => { setFocus({ step: menu.step, ev: menu.ev }); setMenu(null); }}><Route className="h-4 w-4" />{t('Show paths through here')}</button>
                    {EVENTS.includes(menu.ev) && menu.ev !== anchor && (
                      <>
                        <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-secondary" onClick={() => { setAnchor(menu.ev); setMenu(null); setFocus(null); }}><GitBranch className="h-4 w-4" />{t('Start flow from this event')}</button>
                        <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-secondary" onClick={() => { setHide([...hide, menu.ev].join(',')); setMenu(null); setFocus(null); }}><EyeOff className="h-4 w-4" />{t('Hide event')}</button>
                      </>
                    )}
                  </div>
                )}
                {hover && <div className="pointer-events-none absolute z-20 rounded-md border bg-popover px-2 py-1 text-xs shadow-lg" style={{ left: hover.x + 12, top: hover.y + 12 }}>{hover.text}</div>}
              </div>
            </section>

            <Panel title={focus ? t('Paths through {e}', { e: label(focus.ev) }) : t('Top paths')} subtitle={focus ? t('Step {k} · click another node to change', { k: focus.step + 1 }) : t('Most frequent full paths · click one to highlight it')}
              action={focus || picked ? <button type="button" onClick={() => { setFocus(null); setPicked(null); }} className="text-xs text-muted-foreground hover:text-foreground">{t('Clear')}</button> : undefined}>
              <ol className="space-y-2">
                {(focus ? focusPaths : data.paths.slice(0, 12)).map((p) => (
                  <li key={p.path}>
                   <button type="button" aria-pressed={picked === p.path} onClick={() => setPicked(picked === p.path ? null : p.path)}
                    className={cn('w-full rounded-lg border p-2 text-left text-xs transition-colors hover:border-primary/60',
                      picked === p.path && 'border-primary bg-primary/10 ring-1 ring-primary/40')}>
                    <p className="flex flex-wrap items-center gap-1">
                      {p.path.split(' → ').map((ev, i) => (
                        <span key={i} className="flex items-center gap-1">
                          {i > 0 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                          <span className={cn('rounded px-1.5 py-0.5', ev === 'purchase' ? 'bg-signal/15 font-semibold text-signal' : ev === 'checkout_error' ? 'bg-risk/15 text-risk' : 'bg-secondary')}>{label(ev)}</span>
                        </span>
                      ))}
                    </p>
                    <p className="mt-1 tabular text-muted-foreground">{num(p.n)} {t('sessions')} · {pct(p.n / L.total, 2)}</p>
                   </button>
                  </li>
                ))}
              </ol>
            </Panel>
          </div>
        </>
      )}
    </Page>
  );
}
