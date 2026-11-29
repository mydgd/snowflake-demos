'use client';

import { CHART_THEME } from '@/components/chart-utils';
import { SAMPLE_QUESTIONS, useCopilot } from '@/components/snw/copilot';
import { Empty, ErrorNote, fmt1, fmt2, fmtInt, fmtPct, hhmm, Kpi, LoadingBlock, Panel, Rich, useJson } from '@/components/snw/ui-kit';
import { useT } from '@/lib/i18n';
import { ArrowRight, Clock3, Luggage, MessageSquare, PlaneTakeoff, ShieldAlert, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Kpis = {
  clock: { simTs: string; speed: number };
  flights: { scheduled: number; operated: number; onTime: number; cancelled: number; moving: number; delayedPending: number; avgDelay: number | null; otp: number | null; otp7d: number | null };
  bags: { inSystem: number; seenToday: number; loaded: number; delivered: number; mishandled: number; depPax: number; mbr: number | null; mbr7d: number | null; atRiskHigh: number; atRiskMedium: number };
  queues: { id: string; type: string; length: number; wait: number; lanes: number }[];
  avgSecurityWait: number | null;
  gateConflicts: number;
  hourly: { hour: number; scheduled: number; operated: number; otp: number | null; otp7d: number | null; mishandled: number; secWait: number | null }[];
  delayCauses: { category: string; flights: number; avgDelay: number }[];
};

const CAUSE_COLORS = ['var(--risk)', 'var(--warn)', 'var(--blue)', 'var(--violet)', 'var(--brand)', 'var(--ok)', '#94a3b8', '#64748b'];

export default function OverviewPage() {
  const { data, error, isPending } = useJson<Kpis>(['kpis'], '/api/kpis', 30_000);
  const { ask } = useCopilot();
  const { t, tx } = useT();
  const cause = (c: string) => tx(`cause.${c}`, c);
  const hh = (h: number) => String(h).padStart(2, '0');
  const mins = (v: number) => t('common.min', { v: fmt1(v) });

  if (error) return <ErrorNote error={error} />;
  if (isPending || !data) {
    return (
      <div className="space-y-6">
        <LoadingBlock className="h-56" />
        <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-4">
          {[0, 1, 2, 3].map((i) => <LoadingBlock key={i} className="h-36" />)}
        </div>
        <LoadingBlock className="h-80" />
      </div>
    );
  }

  const { flights: f, bags: b } = data;
  const delta = f.otp !== null && f.otp7d !== null ? f.otp - f.otp7d : null;
  const topCause = data.delayCauses[0];
  const totalDelayed = data.delayCauses.reduce((s, c) => s + c.flights, 0);
  const worstHour = data.hourly.filter((h) => h.otp !== null && h.operated >= 5).sort((a, b) => (a.otp ?? 0) - (b.otp ?? 0))[0];
  const secT2 = data.queues.find((q) => q.id === 'SEC_T2');

  return (
    <div className="space-y-6">
      {/* HERO */}
      <section className="hero-gradient animate-rise relative overflow-hidden rounded-[20px] px-[clamp(20px,3vw,28px)] py-[clamp(18px,2.6vw,24px)] text-white">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full blur-[60px]" style={{ background: 'color-mix(in oklab, var(--brand) 32%, transparent)' }} />
        <div className="relative grid items-end gap-4 md:grid-cols-[1fr_auto]">
          <div className="min-w-0">
            <p className="eyebrow flex items-center gap-2 text-[#9fdcf5]">
              <PlaneTakeoff className="h-3.5 w-3.5" /> {t('ov.eyebrow', { time: hhmm(data.clock.simTs) })}
            </p>
            <h1 className="mt-2 text-[clamp(18px,2vw,22px)] font-semibold">{t('ov.heroTitle')}</h1>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
              <span className="num text-[clamp(40px,5vw,56px)] font-bold leading-none">
                {f.otp === null ? '—' : fmtPct(f.otp)}
              </span>
              {delta !== null && (
                <span
                  className="num inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-medium"
                  style={{ background: delta < 0 ? 'rgba(244,63,94,.18)' : 'rgba(52,211,153,.18)', color: delta < 0 ? '#fda4af' : '#6ee7b7' }}
                >
                  {delta < 0 ? <TrendingDown className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
                  {t('ov.delta', { delta: `${delta > 0 ? '+' : ''}${fmt1(delta)}`, base: fmt1(f.otp7d ?? 0) })}
                </span>
              )}
            </div>
            <p className="mt-2 max-w-[820px] text-[13px] leading-relaxed text-white/75">
              <Rich boldClass="text-white" text={t('ov.heroOnTime', { onTime: '**' + fmtInt(f.onTime) + '**', operated: fmtInt(f.operated) })} />
              {topCause && (
                <>
                  {' '}
                  <Rich boldClass="text-white" text={t('ov.heroCause', { cause: '**' + cause(topCause.category) + '**', n: fmtInt(topCause.flights), total: fmtInt(totalDelayed) })} />
                  {worstHour && t('ov.heroWorst', { hour: hh(worstHour.hour), otp: fmt1(worstHour.otp ?? 0) })}.
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 md:justify-end">
            <Link
              href="/map"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-[#06121a] shadow-[0_8px_24px_-8px_var(--brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {t('ov.openMap')} <ArrowRight className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => ask(t('ov.askWhyQ'))}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/25 bg-white/5 px-4 text-sm font-medium text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Sparkles className="h-4 w-4" /> {t('ov.askWhy')}
            </button>
          </div>
        </div>
      </section>

      {/* KPIs */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-4">
        <Kpi
          accent
          label={t('kpi.flights')}
          value={f.operated}
          format={fmtInt}
          icon={PlaneTakeoff}
          delay={60}
          hint={t('kpi.flightsHint', { scheduled: fmtInt(f.scheduled), cancelled: fmtInt(f.cancelled), delayed: fmtInt(f.delayedPending) })}
        />
        <Kpi
          label={t('kpi.bags')}
          value={b.inSystem}
          format={fmtInt}
          icon={Luggage}
          delay={120}
          hint={t('kpi.bagsHint', { loaded: fmtInt(b.loaded), delivered: fmtInt(b.delivered) })}
        />
        <Kpi
          label={t('kpi.mbr')}
          value={b.mbr}
          format={fmt2}
          icon={ShieldAlert}
          delay={180}
          tone={b.mbr !== null && b.mbr > 5 ? 'var(--risk)' : undefined}
          hint={t('kpi.mbrHint', { n: fmtInt(b.mishandled), base: b.mbr7d === null ? '—' : fmt2(b.mbr7d) })}
        />
        <Kpi
          label={t('kpi.wait')}
          value={data.avgSecurityWait}
          format={mins}
          icon={Clock3}
          delay={240}
          tone={data.avgSecurityWait !== null && data.avgSecurityWait > 15 ? 'var(--warn)' : undefined}
          hint={secT2 ? t('kpi.waitHint', { wait: fmt1(secT2.wait), lanes: secT2.lanes }) : t('kpi.waitHintNone')}
        />
      </div>

      {/* TREND + CAUSES */}
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Panel
          title={worstHour ? t('ov.trendTitleWorst', { hour: hh(worstHour.hour) }) : t('ov.trendTitle')}
          sub={t('ov.trendSub')}
          chip="DEMO.AIRPORT.FLIGHTS"
          delay={300}
        >
          <div className="h-[280px]" role="img" aria-label={t('ov.trendAria')}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.hourly.map((h) => ({ ...h, otp: h.operated >= 5 ? h.otp : null }))} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
                <defs>
                  <linearGradient id="opsBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--blue)" stopOpacity={0.55} />
                    <stop offset="100%" stopColor="var(--blue)" stopOpacity={0.12} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                <XAxis dataKey="hour" tickFormatter={(h) => `${String(h).padStart(2, '0')}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                <YAxis yAxisId="f" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={36} />
                <YAxis yAxisId="p" orientation="right" domain={[0, 100]} tickFormatter={(v) => fmtPct(v, 0)} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={40} />
                <Tooltip content={<HourTip />} cursor={{ fill: 'color-mix(in oklab, var(--brand) 8%, transparent)' }} />
                <Bar yAxisId="f" dataKey="operated" name={t('ov.series.operated')} fill="url(#opsBar)" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                <Line yAxisId="p" dataKey="otp7d" name={t('ov.series.otp7d')} stroke="var(--muted-foreground)" strokeDasharray="4 4" dot={false} strokeWidth={1.5} isAnimationActive={false} />
                <Line yAxisId="p" dataKey="otp" name={t('ov.series.otp')} stroke="var(--brand)" strokeWidth={2.5} dot={{ r: 2.5, fill: 'var(--brand)' }} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 flex items-start gap-2 text-sm text-muted-foreground">
            <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
            <span>
              <Rich text={t('ov.trendNote', { otp: f.otp === null ? '—' : `**${fmtPct(f.otp)}**`, base: f.otp7d === null ? '—' : `**${fmtPct(f.otp7d)}**`, delay: f.avgDelay === null ? '—' : mins(f.avgDelay) })} />
            </span>
          </p>
        </Panel>

        <Panel title={topCause ? t('ov.causesTitle', { cause: cause(topCause.category) }) : t('ov.causesTitleNone')} sub={t('ov.causesSub')} chip={t('ov.causesChip')} delay={360}>
          {data.delayCauses.length === 0 ? (
            <Empty>{t('ov.causesEmpty')}</Empty>
          ) : (
            <>
              <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={t('ov.causesAria')}>
                {data.delayCauses.map((c, i) => (
                  <div key={c.category} className="animate-grow-x h-full" style={{ width: `${(100 * c.flights) / totalDelayed}%`, background: CAUSE_COLORS[i % CAUSE_COLORS.length], animationDelay: `${i * 80}ms` }} />
                ))}
              </div>
              <ul className="mt-4 space-y-2.5">
                {data.delayCauses.map((c, i) => (
                  <li key={c.category} className="flex items-center gap-3 text-sm">
                    <i className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: CAUSE_COLORS[i % CAUSE_COLORS.length] }} />
                    <span className="min-w-0 flex-1 truncate">{cause(c.category)}</span>
                    <span className="num w-12 text-right text-muted-foreground">{fmtPct((100 * c.flights) / totalDelayed)}</span>
                    <b className="num w-10 text-right">{c.flights}</b>
                    <span className="num hidden w-16 text-right text-xs text-muted-foreground sm:inline">{t('ov.avg', { v: c.avgDelay })}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>
      </div>

      {/* QUEUES + BAGGAGE + ASSISTANT */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title={t('ov.queuesTitle')} sub={t('ov.queuesSub')} chip="PAX_FLOW" delay={420}>
          <ul className="space-y-3">
            {data.queues.map((qu) => {
              const color = qu.wait > 25 ? 'var(--risk)' : qu.wait > 15 ? 'var(--warn)' : 'var(--ok)';
              return (
                <li key={qu.id}>
                  <div className="flex items-center justify-between text-sm">
                    <span>{tx(`cp.${qu.id}`, qu.id)}</span>
                    <span className="num text-muted-foreground">
                      {fmtInt(qu.length)} {t('common.pax')} · <b style={{ color }}>{mins(qu.wait)}</b>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                    <div className="animate-grow-x h-full rounded-full" style={{ width: `${Math.min(100, (qu.wait / 30) * 100)}%`, background: `linear-gradient(90deg, var(--brand2), ${color})` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel title={t('ov.riskTitle', { n: fmtInt(b.atRiskHigh) })} sub={t('ov.riskSub')} chip="V_AT_RISK_BAGS" delay={480}>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-muted/70 p-3">
              <div className="label">{t('ov.highRisk')}</div>
              <div className="num mt-1 text-2xl font-semibold text-risk">{fmtInt(b.atRiskHigh)}</div>
            </div>
            <div className="rounded-xl bg-muted/70 p-3">
              <div className="label">{t('ov.mediumRisk')}</div>
              <div className="num mt-1 text-2xl font-semibold text-warn">{fmtInt(b.atRiskMedium)}</div>
            </div>
            <div className="rounded-xl bg-muted/70 p-3">
              <div className="label">{t('ov.conflicts')}</div>
              <div className="num mt-1 text-2xl font-semibold" style={{ color: data.gateConflicts ? 'var(--risk)' : undefined }}>{fmtInt(data.gateConflicts)}</div>
            </div>
            <div className="rounded-xl bg-muted/70 p-3">
              <div className="label">{t('ov.moving')}</div>
              <div className="num mt-1 text-2xl font-semibold">{fmtInt(f.moving)}</div>
            </div>
          </div>
          <Link href="/baggage" className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
            {t('ov.openRisk')} <ArrowRight className="h-4 w-4" />
          </Link>
        </Panel>

        <Panel title={t('ov.copilotTitle')} sub="DEMO.AIRPORT.AIRPORT_OPS_AGENT · Cortex Agent" delay={540}>
          <div className="space-y-2">
            {SAMPLE_QUESTIONS.map((qq) => (
              <button
                key={qq}
                type="button"
                onClick={() => ask(t(qq))}
                className="flex w-full items-start gap-2 rounded-xl border bg-muted/60 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-brand" /> {t(qq)}
              </button>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function HourTip({ active, payload, label }: { active?: boolean; payload?: { payload: Kpis['hourly'][number] }[]; label?: number }) {
  const { t } = useT();
  if (!active || !payload?.length) return null;
  const h = payload[0].payload;
  return (
    <div className="rounded-xl border bg-popover/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
      <b className="text-sm">{String(label).padStart(2, '0')}:00</b>
      <div className="num mt-1 space-y-0.5 text-muted-foreground">
        <div><Rich text={t('tip.operated', { n: `**${h.operated}**`, of: h.scheduled })} /></div>
        <div>{t('tip.otp')} <b style={{ color: 'var(--brand)' }}>{h.otp === null ? '—' : fmtPct(h.otp)}</b></div>
        <div>{t('tip.otp7d')} <b className="text-foreground">{h.otp7d === null ? '—' : fmtPct(h.otp7d)}</b></div>
        {h.secWait !== null && <div>{t('tip.wait')} <b className="text-foreground">{t('common.min', { v: fmt1(h.secWait) })}</b></div>}
      </div>
    </div>
  );
}
