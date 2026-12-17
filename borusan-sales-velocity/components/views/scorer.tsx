'use client';

import { Eyebrow, Hero, Panel, SpeedGauge } from '@/components/kit';
import { useT } from '@/components/lang-provider';
import { Tip } from '@/components/views/pulse';
import { Gauge as GaugeIcon, Sparkles } from 'lucide-react';
import { CHART_THEME } from '@/components/chart-utils';
import { ErrorState, getJson, Loading } from '@/components/states';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type ModelOpt = { brand: string; model: string; fuel: string; segment: string; isBorusan: boolean; launchYear: number };
type Point = { price: number; ratio: number; p7: number; days: number; recommended: boolean };
export type ScoreResult = {
  notFound?: boolean;
  vehicle: { brand: string; model: string; fuel: string; segment: string };
  marketPrice: number;
  activeListings: number;
  asking: Point;
  recommended: Point | null;
  sweep: Point[];
};
export type ScoreInput = {
  brand: string; model: string; fuel: string; year: number; km: number; price: number | null;
  painted: number; lokal: number; degisen: number; damage: number; city: string;
};

export const scoreListing = (input: ScoreInput) =>
  getJson<ScoreResult>('/api/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });

const CITIES = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Antalya', 'Kocaeli', 'Konya', 'Adana', 'Gaziantep', 'Mersin', 'Kayseri', 'Eskişehir', 'Samsun', 'Trabzon'];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
      {label}
      {children}
    </label>
  );
}
const inputCls = 'h-10 rounded-xl border border-border bg-background/60 px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring';

export function ScorerView() {
  const { t, v, fmtTry, fmtPct, fmtNum } = useT();
  const models = useQuery({ queryKey: ['models'], queryFn: () => getJson<ModelOpt[]>('/api/models'), staleTime: Infinity });
  const [f, setF] = useState<ScoreInput>({
    brand: 'BMW', model: '3 Serisi', fuel: 'Benzin', year: 2021, km: 60000, price: 2_900_000,
    painted: 1, lokal: 0, degisen: 0, damage: 0, city: 'İstanbul',
  });
  const score = useMutation({ mutationFn: scoreListing });

  const brands = useMemo(() => [...new Set((models.data ?? []).map((m) => m.brand))], [models.data]);
  const modelNames = useMemo(() => [...new Set((models.data ?? []).filter((m) => m.brand === f.brand).map((m) => m.model))], [models.data, f.brand]);
  const fuels = useMemo(() => (models.data ?? []).filter((m) => m.brand === f.brand && m.model === f.model).map((m) => m.fuel), [models.data, f.brand, f.model]);

  // keep the cascade consistent when the brand or model changes
  useEffect(() => {
    if (modelNames.length && !modelNames.includes(f.model)) setF((p) => ({ ...p, model: modelNames[0] }));
  }, [modelNames, f.model]);
  useEffect(() => {
    if (fuels.length && !fuels.includes(f.fuel)) setF((p) => ({ ...p, fuel: fuels[0] }));
  }, [fuels, f.fuel]);

  const set = <K extends keyof ScoreInput>(k: K, val: ScoreInput[K]) => setF((p) => ({ ...p, [k]: val }));
  const numIn = (k: keyof ScoreInput, min = 0) => (
    <input type="number" inputMode="numeric" min={min} className={inputCls} value={(f[k] as number | null) ?? ''}
      onChange={(e) => set(k, (e.target.value === '' ? null : Number(e.target.value)) as never)} />
  );

  const r = score.data && !score.data.notFound ? score.data : null;
  const curve = r?.sweep.map((s) => ({ ...s, pct: Math.round(s.ratio * 100), p7pct: s.p7 * 100 })) ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <Panel title={t('scorer.title')} subtitle={t('scorer.sub')} action={<GaugeIcon className="h-4 w-4 text-primary" />}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          score.mutate(f);
        }}
      >
        {models.isPending ? (
          <Loading className="h-40" />
        ) : models.error ? (
          <ErrorState message={models.error.message} onRetry={() => models.refetch()} />
        ) : (
          <>
            <Field label={t('scorer.brand')}>
              <select className={inputCls} value={f.brand} onChange={(e) => set('brand', e.target.value)}>
                {brands.map((b) => <option key={b}>{b}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('scorer.model')}>
                <select className={inputCls} value={f.model} onChange={(e) => set('model', e.target.value)}>
                  {modelNames.map((m) => <option key={m}>{m}</option>)}
                </select>
              </Field>
              <Field label={t('scorer.fuel')}>
                <select className={inputCls} value={f.fuel} onChange={(e) => set('fuel', e.target.value)}>
                  {fuels.map((x) => <option key={x} value={x}>{v(x)}</option>)}
                </select>
              </Field>
              <Field label={t('scorer.year')}>{numIn('year', 2005)}</Field>
              <Field label={t('scorer.km')}>{numIn('km')}</Field>
            </div>
            <Field label={t('scorer.price')}>
              <input type="number" inputMode="numeric" className={inputCls} placeholder={t('scorer.pricePh')} value={f.price ?? ''}
                onChange={(e) => set('price', e.target.value === '' ? null : Number(e.target.value))} />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label={t('scorer.painted')}>{numIn('painted')}</Field>
              <Field label={t('scorer.lokal')}>{numIn('lokal')}</Field>
              <Field label={t('scorer.degisen')}>{numIn('degisen')}</Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('scorer.damage')}>{numIn('damage')}</Field>
              <Field label={t('scorer.city')}>
                <select className={inputCls} value={f.city} onChange={(e) => set('city', e.target.value)}>
                  {CITIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
            </div>
            <button type="submit" disabled={score.isPending}
              className="h-11 w-full rounded-full bg-primary font-semibold text-primary-foreground shadow-lg shadow-[#f26522]/30 transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60">
              {score.isPending ? t('scorer.scoring') : t('scorer.submit')}
            </button>
          </>
        )}
      </form>
      </Panel>

      <section className="min-w-0 space-y-6" aria-live="polite">
        {score.error ? (
          <ErrorState message={score.error.message} onRetry={() => score.mutate(f)} />
        ) : score.data?.notFound ? (
          <p className="py-16 text-center text-muted-foreground">{t('scorer.notFound')}</p>
        ) : score.isPending && !r ? (
          <Loading className="h-96" label={t('scorer.scoring')} />
        ) : !r ? (
          <div className="glass flex h-full min-h-80 items-center justify-center rounded-2xl p-8 text-center text-muted-foreground">{t('scorer.empty')}</div>
        ) : (
          <div className={`space-y-6 ${score.isPending ? 'opacity-60' : ''}`}>
            <Hero>
              <div className="grid items-center gap-6 sm:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <Eyebrow icon={Sparkles}>{r.vehicle.brand} {r.vehicle.model} · {v(r.vehicle.fuel)} · {v(r.vehicle.segment)}</Eyebrow>
                  <p className="mt-3 text-sm text-white/70">{t('scorer.p7')}</p>
                  <p className="num text-6xl font-bold tracking-tight text-white">{fmtPct(r.asking.p7, 0)}</p>
                  <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
                    <div><dt className="text-xs text-white/60">{t('scorer.median')}</dt><dd className="num text-xl font-semibold">{fmtNum(r.asking.days, 1)} {t('common.days')}</dd></div>
                    <div><dt className="text-xs text-white/60">{t('scorer.market')}</dt><dd className="num text-xl font-semibold">{fmtTry(r.marketPrice)}</dd></div>
                    <div><dt className="text-xs text-white/60">{t('scorer.ratio')}</dt><dd className="num text-xl font-semibold">{fmtPct(r.asking.ratio, 0)}</dd></div>
                  </dl>
                </div>
                <SpeedGauge value={r.asking.p7} label={t('scorer.gaugeLabel')} text={fmtPct(r.asking.p7, 0)} size={220} />
              </div>
            </Hero>

            {r.recommended && (
              <div className="glass glow-brand flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t('scorer.recommend')}</p>
                  <p className="num text-4xl font-bold text-primary">{fmtTry(r.recommended.price)}</p>
                  <p className="text-xs text-muted-foreground">{t('scorer.recommendNote')}</p>
                </div>
                <div className="text-sm tabular-nums">
                  <p>{fmtPct(r.recommended.p7, 0)} · {fmtNum(r.recommended.days, 1)} {t('common.days')}</p>
                  <p className="text-muted-foreground">
                    {t('scorer.delta')}: {fmtTry(r.recommended.price - r.asking.price)}
                  </p>
                </div>
              </div>
            )}

            <Panel title={t('scorer.curve')} subtitle={t('scorer.curveSub')}>
              <div className="h-64" role="img" aria-label={t('scorer.curve')}>
                <ResponsiveContainer>
                  <LineChart data={curve} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="pct" type="number" domain={[85, 110]} tick={CHART_THEME.tick} axisLine={false} tickLine={false} tickFormatter={(x) => `${x}%`} />
                    <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={40} domain={[0, 'auto']} tickFormatter={(x) => `${Math.round(x)}%`} />
                    <Tooltip content={<Tip fmt={(x) => fmtPct(x / 100, 0)} />} labelFormatter={(x) => `${x}%`} />
                    <ReferenceLine y={40} stroke="var(--chart-4)" strokeDasharray="4 4" />
                    <Line dataKey="p7pct" name={t('scorer.p7')} stroke="var(--brand-primary)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                    {r.recommended && (
                      <ReferenceDot x={Math.round(r.recommended.ratio * 100)} y={r.recommended.p7 * 100} r={6} fill="var(--brand-primary)" stroke="var(--background)" />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              {r.asking.ratio > 1.1 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t('scorer.atAsking')}: {fmtPct(r.asking.ratio, 0)} → {fmtPct(r.asking.p7, 0)}
                </p>
              )}
            </Panel>
          </div>
        )}
      </section>
    </div>
  );
}
