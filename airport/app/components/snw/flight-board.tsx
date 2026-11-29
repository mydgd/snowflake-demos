'use client';

import { FlightDrawer } from '@/components/snw/flight-drawer';
import { Badge, Empty, ErrorNote, hhmm, LoadingBlock, Rich, StatusBadge, useJson } from '@/components/snw/ui-kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT, type MsgKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { PlaneLanding, PlaneTakeoff, Search } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

type Flight = {
  id: string; no: string; airline: string; airlineName: string; dir: 'DEP' | 'ARR'; other: string; type: string; terminal: string;
  gate: string; runway: string; pax: number; status: string; delayCode: string | null; delayCategory: string | null; cancelled: boolean;
  sched: string; est: string | null; actual: string | null; delay: number | null;
};

const STATUS_FILTERS = ['open', 'all', 'active', 'delayed', 'done', 'cancelled'] as const;
const ACTIVE = new Set(['BOARDING', 'GATE_CLOSED', 'TAXI_OUT', 'TAKEOFF', 'APPROACH', 'TAXI_IN', 'ON_BLOCK']);
const PAGE = 40;

export function FlightBoard() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const dir = (params.get('dir') ?? 'DEP') as 'DEP' | 'ARR';
  const status = params.get('status') ?? 'open';
  const term = params.get('q') ?? '';
  const terminal = params.get('terminal') ?? 'all';
  const flightId = params.get('flight');
  const limit = Number(params.get('n') ?? PAGE);
  const { t, tx } = useT();
  const { data, error, isPending } = useJson<Flight[]>(['flights'], '/api/flights', 30_000);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false });
  };

  if (error) return <ErrorNote error={error} />;
  if (isPending || !data) return <LoadingBlock className="h-[600px]" />;

  const needle = term.trim().toUpperCase();
  const rows = data.filter((f) => {
    if (f.dir !== dir) return false;
    if (terminal !== 'all' && f.terminal !== terminal) return false;
    if (status === 'open' && (f.cancelled || ['DEPARTED', 'ARRIVED'].includes(f.status))) return false;
    if (status === 'active' && !ACTIVE.has(f.status)) return false;
    if (status === 'delayed' && !((f.delay ?? 0) >= 15 && !f.cancelled)) return false;
    if (status === 'done' && !['DEPARTED', 'ARRIVED'].includes(f.status)) return false;
    if (status === 'cancelled' && !f.cancelled) return false;
    if (needle && !(f.no.includes(needle) || f.other.includes(needle) || f.gate === needle || f.airlineName.toUpperCase().includes(needle))) return false;
    return true;
  });
  const all = data.filter((f) => f.dir === dir);
  const delayed = all.filter((f) => (f.delay ?? 0) >= 15 && !f.cancelled).length;

  return (
    <div className="space-y-4">
      <div className="glass flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="flex rounded-full bg-muted p-1" role="group" aria-label={t('fb.direction')}>
          {(['DEP', 'ARR'] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={dir === d}
              onClick={() => set({ dir: d === 'DEP' ? null : d, n: null })}
              className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium', dir === d ? 'bg-card text-foreground shadow' : 'text-muted-foreground')}
            >
              {d === 'DEP' ? <PlaneTakeoff className="h-4 w-4" /> : <PlaneLanding className="h-4 w-4" />}
              {d === 'DEP' ? t('fb.departures') : t('fb.arrivals')}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('fb.statusFilter')}>
          {STATUS_FILTERS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={status === id}
              onClick={() => set({ status: id === 'open' ? null : id, n: null })}
              className={cn('rounded-full border px-3 py-1 text-xs font-medium', status === id ? 'border-transparent text-brand' : 'text-muted-foreground hover:bg-muted')}
              style={status === id ? { background: 'color-mix(in oklab, var(--brand) 15%, transparent)' } : undefined}
            >
              {t(`fb.f.${id}` as MsgKey)}
            </button>
          ))}
        </div>
        <label htmlFor="terminal-filter" className="sr-only">{t('fb.terminal')}</label>
        <select id="terminal-filter" value={terminal} onChange={(e) => set({ terminal: e.target.value === 'all' ? null : e.target.value, n: null })} className="h-8 rounded-lg border bg-background px-2 text-sm">
          <option value="all">{t('fb.allTerminals')}</option>
          <option value="T1">{t('fb.t1')}</option>
          <option value="T2">{t('fb.t2')}</option>
        </select>
        <div className="relative ml-auto min-w-[200px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="flight-search" className="sr-only">{t('fb.search')}</label>
          <input
            id="flight-search"
            value={term}
            onChange={(e) => set({ q: e.target.value || null, n: null })}
            placeholder={t('fb.searchPh')}
            className="h-9 w-full rounded-lg border bg-background pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        <Rich text={t(dir === 'DEP' ? 'fb.summaryDep' : 'fb.summaryArr', { n: `**${rows.length}**`, all: all.length, delayed })} />
      </p>

      <div className="glass overflow-hidden p-0">
        {rows.length === 0 ? (
          <div className="p-6"><Empty>{t('fb.empty')}</Empty></div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('fb.h.flight')}</TableHead>
                <TableHead>{dir === 'DEP' ? t('fb.h.to') : t('fb.h.from')}</TableHead>
                <TableHead numeric>{t('fb.h.sched')}</TableHead>
                <TableHead numeric>{t('fb.h.est')}</TableHead>
                <TableHead numeric className="hidden sm:table-cell">{t('fb.h.actual')}</TableHead>
                <TableHead>{t('fb.h.gate')}</TableHead>
                <TableHead>{t('fb.h.status')}</TableHead>
                <TableHead numeric className="hidden md:table-cell">{t('fb.h.delay')}</TableHead>
                <TableHead className="hidden lg:table-cell">{t('fb.h.cause')}</TableHead>
                <TableHead numeric className="hidden lg:table-cell">{t('fb.h.pax')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(0, limit).map((f) => (
                <TableRow key={f.id} className="cursor-pointer" onClick={() => set({ flight: f.id })} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && set({ flight: f.id })}>
                  <TableCell>
                    <b>{f.no}</b>
                    <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">{f.airlineName}</span>
                  </TableCell>
                  <TableCell>{f.other}</TableCell>
                  <TableCell numeric>{hhmm(f.sched)}</TableCell>
                  <TableCell numeric className={(f.delay ?? 0) >= 15 ? 'text-warn' : undefined}>{f.cancelled ? '—' : hhmm(f.est)}</TableCell>
                  <TableCell numeric className="hidden sm:table-cell">{hhmm(f.actual)}</TableCell>
                  <TableCell><span className="num">{f.gate}</span></TableCell>
                  <TableCell><StatusBadge status={f.status} /></TableCell>
                  <TableCell numeric className="hidden md:table-cell">
                    {f.cancelled || f.delay === null ? '—' : f.delay >= 15 ? <Badge color="var(--warn)">+{f.delay}′</Badge> : <span className="text-muted-foreground">{f.delay > 0 ? `+${f.delay}′` : `${f.delay}′`}</span>}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell text-muted-foreground">{f.delayCategory ? tx(`cause.${f.delayCategory}`, f.delayCategory) : ''}</TableCell>
                  <TableCell numeric className="hidden lg:table-cell">{f.pax}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {rows.length > limit && (
        <div className="text-center">
          <button type="button" onClick={() => set({ n: String(limit + PAGE) })} className="rounded-full border px-4 py-2 text-sm hover:bg-muted">
            {t('fb.more', { n: Math.min(PAGE, rows.length - limit) })}
          </button>
        </div>
      )}
      <FlightDrawer flightId={flightId} onClose={() => set({ flight: null })} />
    </div>
  );
}
