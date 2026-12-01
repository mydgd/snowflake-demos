'use client';

import { Failed, Hero, Loading, Page, Panel, Segmented, Select, money, pct, shortDate, titleColor, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { Button } from '@/components/ui/button';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, Gift, Server } from 'lucide-react';
import { useState } from 'react';

type Data = {
  actions: { id: string; created: string; type: string; title: string | null; target: string; details: string; impact: number; status: string; created_by: string }[];
  events: { id: number; title: string; name: string; start_date: string; end_date: string; dau_lift: number; rev_lift: number }[];
  offers: { id: number; name: string; type: string; price: number }[];
  titles: { id: number; name: string }[];
};

const SEGMENTS = ['All players', 'Non-payers D7+', 'Lapsed payers', 'Whales'];
const TYPE_LABEL: Record<string, string> = { LAUNCH_OFFER: 'Offer', SCALE_CLUSTER: 'Scale servers', SHIP_AB_WINNER: 'Ship A/B winner', UA_BUDGET_SHIFT: 'UA budget' };

function useAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const r = await fetch('/api/liveops/actions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Failed');
      return j as { created: number };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/api/liveops'] }),
  });
}

function OfferBuilder({ data }: { data: Data }) {
  const [titleId, setTitleId] = useState(String(data.titles[0]?.id ?? 1));
  const [offerId, setOfferId] = useState(String(data.offers[0]?.id ?? 1));
  const [disc, setDisc] = useState(30);
  const [segment, setSegment] = useState(SEGMENTS[1]);
  const act = useAction();
  const offer = data.offers.find((o) => String(o.id) === offerId);
  return (
    <Panel title={t('Launch a targeted offer')} subtitle={t('Writes a row to LIVEOPS_ACTIONS; the server estimates the 7-day revenue impact from the last 7 days of IAP')} action={<Gift className="h-4 w-4 text-signal" />}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label={t('Title')} value={titleId} onChange={setTitleId} options={data.titles.map((x) => ({ value: String(x.id), label: x.name }))} />
          <Select label={t('Offer')} value={offerId} onChange={setOfferId} options={data.offers.map((o) => ({ value: String(o.id), label: `${t(o.name)} · $${o.price.toFixed(2)}` }))} />
        </div>
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">{t('Segment')}</p>
          <Segmented label={t('Segment')} value={segment} onChange={setSegment} options={SEGMENTS.map((s) => ({ value: s, label: t(s) }))} />
        </div>
        <label className="block">
          <span className="flex justify-between text-sm"><span className="font-medium">{t('Discount')}</span><span className="font-display font-semibold tabular text-primary">{disc}% · ${offer ? (offer.price * (1 - disc / 100)).toFixed(2) : '—'}</span></span>
          <input type="range" min={0} max={50} step={5} value={disc} onChange={(e) => setDisc(Number(e.target.value))} className="mt-2 w-full accent-[var(--primary)]" />
        </label>
        <Button className="w-full" disabled={act.isPending} onClick={() => act.mutate({ type: 'LAUNCH_OFFER', titleId: Number(titleId), offerId: Number(offerId), discountPct: disc, segment })}>
          <Gift className="h-4 w-4" /> {act.isPending ? t('Queuing…') : t('Launch offer for 7 days')}
        </Button>
        {act.data && <p className="flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" />{act.data.created ? t('Offer queued — see the action log') : t('Already queued in the last 24 hours')}</p>}
        {act.error && <p className="text-xs text-risk">{(act.error as Error).message}</p>}
      </div>
    </Panel>
  );
}

function ServerActions() {
  const { feed } = useLive();
  const act = useAction();
  const [done, setDone] = useState<Set<number>>(new Set());
  const hot = (feed?.servers ?? []).filter((s) => s.alert || s.util >= 75).slice(0, 6);
  return (
    <Panel title={t('Clusters needing attention')} subtitle={t('From the live server snapshot · alerts or ≥ 75% of CCU capacity')} action={<Server className="h-4 w-4 text-muted-foreground" />}>
      {hot.length ? (
        <ul className="space-y-2">
          {hot.map((s) => (
            <li key={s.cluster_id} className={cn('flex items-center justify-between gap-3 rounded-lg border p-3', s.alert && 'border-risk/50 bg-risk/5')}>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{s.title} · {t(s.region)}</p>
                <p className="truncate text-xs text-muted-foreground">{s.util}% {t('capacity')} · p95 {s.latency} ms{s.alert ? ` · ${t(s.alert)}` : ''}</p>
              </div>
              <Button size="sm" variant={s.alert ? 'default' : 'outline'} disabled={done.has(s.cluster_id) || act.isPending}
                onClick={() => act.mutate({ type: 'SCALE_CLUSTER', clusterId: s.cluster_id }, { onSuccess: () => setDone(new Set(done).add(s.cluster_id)) })}>
                {done.has(s.cluster_id) ? <><CheckCircle2 className="h-4 w-4" /> {t('Queued')}</> : t('Scale out')}
              </Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{feed ? t('All clusters below 75% capacity.') : t('Connecting to the stream…')}</p>}
      {act.error && <p className="mt-2 text-xs text-risk">{(act.error as Error).message}</p>}
    </Panel>
  );
}

export function LiveOps() {
  const { data, error, isPending } = useApi<Data>('/api/liveops');
  return (
    <Page>
      <Hero
        eyebrow={t('Live Ops · act on what the data says')}
        title={t('Launch offers, scale servers, ship winners')}
        lede={t('Every action from the app — offers, server scale-outs, A/B rollouts and UA budget shifts — is written back to Snowflake with its expected impact, so the team and CoWork see one shared log.')}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={480} /> : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <OfferBuilder data={data} />
            <ServerActions />
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <Panel className="lg:col-span-2" title={t('Action log')} subtitle={t('LIVEOPS_ACTIONS · newest first')}>
              {data.actions.length ? (
                <div className="max-h-[440px] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr>
                      {['When', 'Type', 'Title', 'Details', 'Expected impact', 'Status'].map((h, i) => <th key={h} className={cn('py-1.5 font-medium', i === 4 ? 'text-right' : 'text-left')}>{t(h)}</th>)}
                    </tr></thead>
                    <tbody>
                      {data.actions.map((a) => (
                        <tr key={a.id} className="border-t align-top">
                          <td className="whitespace-nowrap py-2 pr-2 text-xs tabular text-muted-foreground">{a.created.slice(5)}</td>
                          <td className="whitespace-nowrap pr-2 text-xs font-semibold">{t(TYPE_LABEL[a.type] ?? a.type)}</td>
                          <td className="whitespace-nowrap pr-2 text-xs">{a.title ?? '—'}</td>
                          <td className="pr-2 text-xs text-muted-foreground">{a.details}</td>
                          <td className={cn('whitespace-nowrap text-right text-xs font-semibold tabular', a.impact >= 0 ? 'text-success' : 'text-risk')}>{a.impact >= 0 ? '+' : ''}{money(a.impact)}</td>
                          <td className="pl-2"><span className="rounded-full bg-flow/15 px-2 py-0.5 text-[10px] font-semibold text-flow">{t(a.status)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-muted-foreground">{t('No actions yet — launch an offer, scale a cluster, ship an A/B winner or apply the UA budget plan.')}</p>}
            </Panel>
            <Panel title={t('Live-ops calendar')} subtitle={t('Recent events and their measured lift')} action={<CalendarDays className="h-4 w-4 text-muted-foreground" />}>
              <ul className="max-h-[440px] space-y-2 overflow-auto">
                {data.events.map((e) => (
                  <li key={e.id} className="rounded-lg border p-2.5">
                    <p className="flex items-center gap-2 text-sm font-semibold"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: titleColor(e.title) }} />{t(e.name)}</p>
                    <p className="text-xs text-muted-foreground">{e.title} · {shortDate(e.start_date)} – {shortDate(e.end_date)}</p>
                    <p className="mt-1 text-xs tabular">DAU <span className="font-semibold text-success">{pct(e.dau_lift, 0, true)}</span> · {t('Revenue')} <span className="font-semibold text-success">{pct(e.rev_lift, 0, true)}</span></p>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </>
      )}
    </Page>
  );
}
