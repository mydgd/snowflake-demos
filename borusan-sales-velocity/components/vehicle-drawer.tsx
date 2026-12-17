'use client';

import { Eyebrow, SpeedGauge } from '@/components/kit';
import { useT } from '@/components/lang-provider';
import type { MsgKey } from '@/lib/i18n';
import { CHART_THEME } from '@/components/chart-utils';
import { ErrorState, getJson, Loading } from '@/components/states';
import { InspectionDiagram } from '@/components/inspection-diagram';
import { Tip } from '@/components/views/pulse';
import { scoreListing } from '@/components/views/scorer';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Sale = { id: string; year: number; km: number; damage: number; city: string; date: string; price: number; ratio: number; days: number; channel: string | null };
type Detail = {
  vehicle: {
    id: string; brand: string; model: string; fuel: string; segment: string; year: number; city: string; km: number;
    damage: number; damageBand: string | null; painted: number; lokal: number; degisen: number; listingDate: string;
    daysListed: number; expectedDays: number; p7AtListing: number; price: number; market: number; ratio: number;
    priceChanges: number; cumPriceChangePct: number; suggested: number; inspection: Record<string, string>;
  };
  priceHistory: { d: string; price: number; market: number }[];
  similar: { windowDays: number | null; n: number; medianPrice: number | null; medianRatio: number | null; medianDays: number | null; sales: Sale[] };
};

const STATUS_COLOR: Record<string, string> = {
  orijinal: 'var(--risk-dusuk)', lokal_boyali: 'var(--risk-orta)', boyali: 'var(--risk-yuksek)', degisen: 'var(--risk-kritik)',
};

/** "All 13 panels original" or "2 painted, 1 replaced: Bonnet, Roof, ..." */
function inspectionSummary(insp: Record<string, string>, t: (k: MsgKey, v?: Record<string, string | number>) => string) {
  const bad = Object.entries(insp).filter(([, x]) => x !== 'orijinal');
  if (!bad.length) return t('car.allOriginal', { n: Object.keys(insp).length });
  const counts = (['lokal_boyali', 'boyali', 'degisen'] as const)
    .map((x) => [x, bad.filter(([, y]) => y === x).length] as const).filter(([, c]) => c > 0)
    .map(([x, c]) => `${c} ${t(`status.${x}` as MsgKey).toLocaleLowerCase()}`).join(', ');
  return `${counts}: ${bad.map(([p]) => t(`part.${p}` as MsgKey)).join(', ')}`;
}

export function VehicleDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useT();
  const closeRef = useRef<HTMLButtonElement>(null);
  const q = useQuery({ queryKey: ['vehicle', id], queryFn: () => getJson<Detail>(`/api/vehicle/${id}`), staleTime: 5 * 60_000 });

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t('car.title')}>
      <button type="button" aria-label={t('car.close')} tabIndex={-1} onClick={onClose}
        className="absolute inset-0 bg-background/60 backdrop-blur-sm animate-in fade-in" />
      <aside className="glass absolute inset-y-0 right-0 flex w-full max-w-[540px] flex-col border-l border-border shadow-2xl animate-in slide-in-from-right duration-300">
        <div className="flex items-start justify-between gap-3 border-b border-border/70 px-5 py-4">
          <div className="min-w-0">
            <Eyebrow>{t('car.title')}</Eyebrow>
            {q.data ? (
              <>
                <h2 className="mt-1 truncate font-display text-xl font-semibold">{q.data.vehicle.year} {q.data.vehicle.brand} {q.data.vehicle.model}</h2>
                <p className="truncate text-xs text-muted-foreground">{q.data.vehicle.id} · {q.data.vehicle.city}</p>
              </>
            ) : (
              <h2 className="mt-1 font-display text-xl font-semibold">{id}</h2>
            )}
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t('car.close')}
            className="rounded-full border border-border p-2 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {q.isPending ? <Loading /> : q.error ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : <Body d={q.data} />}
        </div>
      </aside>
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

function Fact({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-background/40 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="num mt-0.5 text-sm font-semibold" style={tone ? { color: tone } : undefined}>{value}</div>
    </div>
  );
}

function Body({ d }: { d: Detail }) {
  const { t, v: val, fmtTry, fmtPct, fmtNum, fmtDate } = useT();
  const car = d.vehicle;
  const overdue = car.expectedDays ? car.daysListed / car.expectedDays : null;
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Fact label={t('car.price')} value={fmtTry(car.price)} />
        <Fact label={t('car.market')} value={fmtTry(car.market)} />
        <Fact label={t('inv.ratio')} value={fmtPct(car.ratio, 0)} tone={car.ratio > 1 ? 'var(--risk-yuksek)' : undefined} />
        <Fact label={t('inv.daysListed')} value={`${fmtNum(car.daysListed)} ${t('common.days')}`} />
        <Fact label={t('inv.expected')} value={`${fmtNum(car.expectedDays, 1)} ${t('common.days')}`} />
        <Fact label={t('inv.overdue')} value={overdue == null ? '–' : `${fmtNum(overdue, 1)}×`} tone={overdue != null && overdue >= 3 ? 'var(--risk-kritik)' : 'var(--risk-yuksek)'} />
        <Fact label={t('scorer.fuel')} value={val(car.fuel)} />
        <Fact label={t('scorer.km')} value={`${fmtNum(car.km)} km`} />
        <Fact label={t('car.damage')} value={fmtTry(car.damage)} />
        <Fact label={t('car.listed')} value={fmtDate(car.listingDate)} />
        <Fact label={t('car.priceChanges')} value={`${fmtNum(car.priceChanges)} · ${fmtPct(car.cumPriceChangePct, 1)}`} />
        <Fact label={t('car.p7AtListing')} value={fmtPct(car.p7AtListing, 0)} />
      </div>

      <Simulator d={d} />

      <Section title={t('car.similar')} sub={d.similar.n ? t('car.similarSub', { n: fmtNum(d.similar.n), days: fmtNum(d.similar.windowDays) }) : undefined}>
        {d.similar.n === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">{t('car.noSimilar')}</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Fact label={t('car.medPrice')} value={fmtTry(d.similar.medianPrice)} />
              <Fact label={t('car.medRatio')} value={fmtPct(d.similar.medianRatio, 0)} />
              <Fact label={t('car.medDays')} value={`${fmtNum(d.similar.medianDays)} ${t('common.days')}`} />
            </div>
            <p className="text-xs text-muted-foreground">
              {car.price > (d.similar.medianPrice ?? 0)
                ? t('car.vsMedianAbove', { diff: fmtTry(car.price - (d.similar.medianPrice ?? 0)) })
                : t('car.vsMedianBelow', { diff: fmtTry((d.similar.medianPrice ?? 0) - car.price) })}
            </p>
            <div className="overflow-x-auto rounded-xl border border-border/70">
              <table className="w-full table-fixed text-xs">
                <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="w-[27%] px-2.5 py-2 text-left font-medium">{t('car.sold')}</th>
                    <th className="px-2.5 py-2 text-left font-medium">{t('car.carCol')}</th>
                    <th className="px-2.5 py-2 text-right font-medium">{t('car.salePrice')}</th>
                    <th className="w-[13%] px-2.5 py-2 text-right font-medium">{t('car.daysCol')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.similar.sales.map((s) => (
                    <tr key={s.id} className="border-t border-border/60">
                      <td className="whitespace-nowrap px-2.5 py-2">{fmtDate(s.date)}<span className="block text-muted-foreground">{s.city}</span></td>
                      <td className="px-2.5 py-2">{s.year} · {fmtNum(s.km)} km<span className="block text-muted-foreground">{t('car.damage')} {fmtTry(s.damage)}</span>{s.channel && <span className="block text-muted-foreground">{val(s.channel)}</span>}</td>
                      <td className="num whitespace-nowrap px-2.5 py-2 text-right font-semibold">{fmtTry(s.price)}<span className="block font-normal text-muted-foreground">{fmtPct(s.ratio, 0)} {t('car.ofMarket')}</span></td>
                      <td className="num px-2.5 py-2 text-right">{fmtNum(s.days)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>

      <Section title={t('car.history')} sub={t('car.historySub')}>
        <div className="h-40">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={d.priceHistory} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
              <XAxis dataKey="d" tick={CHART_THEME.tick} axisLine={false} tickLine={false} tickFormatter={(x) => fmtDate(String(x)).replace(/,?\s\d{4}$/, '')} minTickGap={30} />
              <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={52} domain={['auto', 'auto']} tickFormatter={(x) => `${fmtNum(Number(x) / 1e6, 2)}M`} />
              <Tooltip content={<Tip fmt={(x) => fmtTry(x)} />} labelFormatter={(x) => fmtDate(String(x))} />
              <Line type="stepAfter" dataKey="price" name={t('car.price')} stroke="var(--primary)" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="market" name={t('car.market')} stroke="var(--muted-foreground)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Section>

      <Section title={t('car.inspection')} sub={car.damageBand ? `${t('car.damageBand')}: ${car.damageBand} ₺` : undefined}>
        <InspectionDiagram
          inspection={car.inspection}
          label={t('car.inspection')}
          partName={(p) => t(`part.${p}` as MsgKey)}
          statusName={(x) => t(`status.${x}` as MsgKey)}
          frontLabel={t('car.front')} rearLabel={t('car.rear')} rightLabel={t('car.rightSide')} leftLabel={t('car.leftSide')}
        />
        <p className="text-xs font-medium">{inspectionSummary(car.inspection, t)}</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
          {(['orijinal', 'lokal_boyali', 'boyali', 'degisen'] as const).map((x) => (
            <li key={x} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS_COLOR[x], opacity: x === 'orijinal' ? 0.5 : 1 }} />
              {t(`status.${x}` as MsgKey)} · {Object.values(car.inspection).filter((v) => v === x).length}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/** Modal confirmation above the drawer; Esc / backdrop cancel only the dialog. */
function ConfirmDialog({ title, body, detail, confirmLabel, cancelLabel, busy, error, onConfirm, onCancel }: {
  title: string; body: string; detail: string; confirmLabel: string; cancelLabel: string;
  busy: boolean; error: string | null; onConfirm: () => void; onCancel: () => void;
}) {
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();   // keep the drawer open
        if (!busy) onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [busy, onCancel]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
      <button type="button" aria-label={cancelLabel} tabIndex={-1} onClick={() => !busy && onCancel()}
        className="absolute inset-0 bg-background/70 backdrop-blur-sm animate-in fade-in" />
      <div className="glass relative w-full max-w-sm rounded-2xl border border-border p-5 shadow-2xl animate-in zoom-in-95 fade-in duration-200">
        <h4 id="confirm-title" className="font-display text-lg font-semibold">{title}</h4>
        <p id="confirm-body" className="mt-2 text-sm">{body}</p>
        <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        {error && <p className="mt-3 text-xs" style={{ color: 'var(--risk-kritik)' }}>{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel}
            className="rounded-full border border-border px-4 py-1.5 text-xs font-medium hover:text-foreground disabled:opacity-60">{cancelLabel}</button>
          <button ref={okRef} type="button" disabled={busy} onClick={onConfirm}
            className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60">{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/** Slider over the model's 85–110% price sweep (one SCORE_LISTING call, then instant). */
function Simulator({ d }: { d: Detail }) {
  const { t, fmtTry, fmtPct, fmtNum } = useT();
  const car = d.vehicle;
  const score = useQuery({
    queryKey: ['score-car', car.id],
    queryFn: () => scoreListing({
      brand: car.brand, model: car.model, fuel: car.fuel, year: car.year, km: car.km, price: car.price,
      painted: car.painted, lokal: car.lokal, degisen: car.degisen, damage: car.damage, city: car.city,
    }),
    staleTime: 10 * 60_000,
  });
  const sweep = useMemo(() => (score.data?.sweep ?? []).slice().sort((a, b) => a.ratio - b.ratio), [score.data]);
  const nearest = (ratio: number) =>
    sweep.reduce((best, p, i) => (Math.abs(p.ratio - ratio) < Math.abs(sweep[best].ratio - ratio) ? i : best), 0);
  const [idx, setIdx] = useState<number | null>(null);
  useEffect(() => {
    if (sweep.length) setIdx(nearest(car.ratio));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sweep, car.ratio]);

  const sugIdx = sweep.length ? nearest(car.suggested / (score.data?.marketPrice || car.market)) : 0;
  const curIdx = sweep.length ? nearest(car.ratio) : 0;
  const pt = idx != null ? sweep[idx] : null;

  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const save = useMutation({
    mutationFn: (p: { price: number; p7: number; days: number }) =>
      getJson<{ oldPrice: number; newPrice: number }>(`/api/vehicle/${car.id}/price`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p),
      }),
    onSuccess: () => {
      setConfirm(false);
      qc.invalidateQueries({ queryKey: ['vehicle', car.id] });
      qc.invalidateQueries({ queryKey: ['inventory'] });
    },
  });
  const same = !pt || pt.price === car.price;

  return (
    <Section title={t('car.sim')} sub={t('car.simSub')}>
      {score.isPending ? (
        <div className="space-y-2">
          <Loading />
          <p className="text-center text-xs text-muted-foreground">{t('car.simLoading')}</p>
        </div>
      ) : score.error || score.data?.notFound || !sweep.length ? (
        <ErrorState message={score.error?.message ?? t('scorer.notFound')} onRetry={() => score.refetch()} />
      ) : (
        <div className="space-y-4 rounded-2xl border border-border/70 bg-background/40 p-4">
          <div className="flex items-center gap-4">
            <SpeedGauge value={pt?.p7 ?? 0} label={t('scorer.gaugeLabel')} text={fmtPct(pt?.p7 ?? 0, 0)} size={150} />
            <div className="space-y-2">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{t('car.simPrice')}</div>
                <div className="num font-display text-2xl font-semibold text-primary">{fmtTry(pt?.price)}</div>
                <div className="text-xs text-muted-foreground">{fmtPct(pt?.ratio, 0)} {t('car.ofMarket')}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{t('scorer.median')}</div>
                <div className="num text-lg font-semibold">{fmtNum(pt?.days, 1)} {t('common.days')}</div>
              </div>
            </div>
          </div>
          <div>
            <input type="range" min={0} max={sweep.length - 1} step={1} value={idx ?? 0}
              onChange={(e) => setIdx(Number(e.target.value))}
              aria-label={t('car.simPrice')} aria-valuetext={`${fmtTry(pt?.price)}, ${fmtPct(pt?.p7, 0)}`}
              className="w-full accent-[var(--primary)]" />
            <div className="relative h-5 text-[10px] text-muted-foreground">
              <span className="absolute left-0">{fmtPct(sweep[0].ratio, 0)}</span>
              <span className="absolute right-0">{fmtPct(sweep[sweep.length - 1].ratio, 0)}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setIdx(curIdx)} className="rounded-full border border-border px-2.5 py-1 text-xs hover:text-foreground">
                {t('car.atCurrent')} · {fmtTry(car.price)}
              </button>
              <button type="button" onClick={() => setIdx(sugIdx)} className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/20">
                {t('car.atSuggested')} · {fmtTry(car.suggested)}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
            <button type="button" disabled={same || save.isPending} onClick={() => setConfirm(true)}
              className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40">
              {t('car.update', { price: fmtTry(pt?.price) })}
            </button>
            {confirm && pt && (
              <ConfirmDialog
                title={t('car.updateTitle')}
                body={t('car.updateConfirm', { from: fmtTry(car.price), to: fmtTry(pt.price) })}
                detail={t('car.updateDetail', { p: fmtPct(pt.p7, 0), d: fmtNum(pt.days, 1) })}
                confirmLabel={save.isPending ? t('car.updating') : t('car.yes')}
                cancelLabel={t('car.cancel')}
                busy={save.isPending}
                error={save.isError ? save.error.message : null}
                onConfirm={() => save.mutate({ price: pt.price, p7: pt.p7, days: pt.days })}
                onCancel={() => { setConfirm(false); save.reset(); }}
              />
            )}
            {save.isSuccess && !confirm && (
              <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--risk-dusuk)' }}>
                <Check className="h-3.5 w-3.5" />{t('car.updated', { from: fmtTry(save.data.oldPrice), to: fmtTry(save.data.newPrice) })}
              </span>
            )}
                      </div>
          <div className="h-36">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sweep} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                <XAxis dataKey="ratio" type="number" domain={['dataMin', 'dataMax']} tick={CHART_THEME.tick} axisLine={false} tickLine={false} tickFormatter={(x) => fmtPct(Number(x), 0)} />
                <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={36} tickFormatter={(x) => fmtPct(Number(x), 0)} />
                <Tooltip content={<Tip fmt={(x) => fmtPct(x, 0)} />} labelFormatter={(x) => fmtPct(Number(x), 0)} />
                <ReferenceLine x={sweep[curIdx].ratio} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
                <ReferenceLine x={sweep[sugIdx].ratio} stroke="var(--primary)" strokeDasharray="3 3" />
                <Line type="monotone" dataKey="p7" name={t('scorer.p7')} stroke="var(--primary)" strokeWidth={2} dot={false} />
                {pt && <ReferenceDot x={pt.ratio} y={pt.p7} r={5} fill="var(--primary)" stroke="var(--background)" strokeWidth={2} />}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </Section>
  );
}
