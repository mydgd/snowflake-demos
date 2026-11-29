'use client';

/** Turnaround timeline drawer for one flight (GET /api/flight/:id). Used by the map and the board. */
import { useCopilot } from '@/components/snw/copilot';
import { Badge, ErrorNote, fmtInt, hhmm, LoadingBlock, StatusBadge, useJson } from '@/components/snw/ui-kit';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Check, Circle, Sparkles } from 'lucide-react';

type FlightDetail = {
  id: string; no: string; airline: string; airlineName: string; dir: 'DEP' | 'ARR'; origin: string; destination: string;
  type: string; typeName: string; body: string; terminal: string; pier: string; gate: string; runway: string; pax: number;
  status: string; delayCode: string | null; delayCategory: string | null; delayDescription: string | null;
  sched: string; est: string | null; actual: string | null; delay: number | null;
  events: { type: string; ts: string; done: boolean }[];
  bags: { total: number; transfer: number; scanned: number; complete: number; exceptions: number };
  assignments: { gate: string; by: string; at: string; current: boolean }[];
};

export function FlightDrawer({ flightId, onClose }: { flightId: string | null; onClose: () => void }) {
  const { data, error, isPending } = useJson<FlightDetail>(['flight', flightId], flightId ? `/api/flight/${flightId}` : null, 20_000);
  const { ask } = useCopilot();
  const { t, tx } = useT();
  return (
    <Sheet open={!!flightId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-[440px]">
        {error ? (
          <div className="pt-8"><ErrorNote error={error} /></div>
        ) : isPending || !data ? (
          <div className="space-y-3 pt-8"><LoadingBlock className="h-16" /><LoadingBlock className="h-64" /></div>
        ) : (
          <>
            <SheetHeader className="text-left">
              <SheetTitle className="flex items-center gap-2 text-xl">
                {data.no} <StatusBadge status={data.status} />
              </SheetTitle>
              <SheetDescription>
                {data.airlineName} · {data.dir === 'DEP' ? `SNW → ${data.destination}` : `${data.origin} → SNW`} · {data.typeName}
              </SheetDescription>
            </SheetHeader>

            <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">
              {[
                [t('fd.sched'), hhmm(data.sched)],
                [t('fd.est'), hhmm(data.est)],
                [data.dir === 'DEP' ? t('fd.offBlock') : t('fd.onBlock'), hhmm(data.actual)],
                [t('fd.gate'), data.gate],
                [t('fd.runway'), data.runway],
                [t('fd.pax'), fmtInt(data.pax)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-muted/70 p-2.5">
                  <dt className="label text-[11px]">{k}</dt>
                  <dd className="num mt-0.5 font-semibold">{v}</dd>
                </div>
              ))}
            </dl>

            {data.delay !== null && data.delay >= 15 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <Badge color="var(--warn)">+{data.delay} min</Badge>
                {data.delayCategory && <span className="text-muted-foreground">{tx(`cause.${data.delayCategory}`, data.delayCategory)} ({data.delayCode}) — {data.delayDescription}</span>}
              </div>
            )}

            <h3 className="mt-6 text-sm font-semibold">{t('fd.timeline')}</h3>
            <ol className="mt-3 space-y-0">
              {data.events.map((e, i) => (
                <li key={e.type} className="relative flex gap-3 pb-4">
                  {i < data.events.length - 1 && (
                    <span className={cn('absolute left-[11px] top-6 h-[calc(100%-12px)] w-0.5', e.done ? 'bg-brand' : 'bg-border')} />
                  )}
                  <span
                    className={cn('relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full', e.done ? 'bg-brand text-[#06121a]' : 'border bg-background text-muted-foreground')}
                  >
                    {e.done ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-2.5 w-2.5" />}
                  </span>
                  <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                    <span className={cn('text-sm', !e.done && 'text-muted-foreground')}>{tx(`ev.${e.type}`, e.type)}</span>
                    <span className="num text-sm text-muted-foreground">{e.done ? hhmm(e.ts) : t('fd.plan', { time: hhmm(e.ts) })}</span>
                  </div>
                </li>
              ))}
            </ol>

            <h3 className="mt-2 text-sm font-semibold">{t('fd.baggage')}</h3>
            <div className="mt-2">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{data.dir === 'DEP' ? t('fd.loaded') : t('fd.delivered')}</span>
                <span className="num">
                  <b>{fmtInt(data.bags.complete)}</b> / {fmtInt(data.bags.total)} · {t('fd.transfer', { n: fmtInt(data.bags.transfer) })}
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-brand" style={{ width: `${data.bags.total ? (100 * data.bags.complete) / data.bags.total : 0}%` }} />
              </div>
              {data.bags.exceptions > 0 && <p className="mt-2 text-sm text-risk">{t('fd.exceptions', { n: data.bags.exceptions })}</p>}
            </div>

            {data.assignments.length > 1 && (
              <>
                <h3 className="mt-5 text-sm font-semibold">{t('fd.history')}</h3>
                <ul className="mt-2 space-y-1 text-sm">
                  {data.assignments.map((a) => (
                    <li key={a.at + a.gate} className="flex justify-between">
                      <span className={a.current ? 'font-semibold' : 'text-muted-foreground line-through'}>{a.gate}</span>
                      <span className="text-muted-foreground">{a.by}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                ask(t('fd.briefQ', { no: data.no }));
              }}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium hover:bg-muted"
            >
              <Sparkles className="h-4 w-4 text-brand" /> {t('fd.brief', { no: data.no })}
            </button>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
