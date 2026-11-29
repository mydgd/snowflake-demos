'use client';

import { useCopilot } from '@/components/snw/copilot';
import { anchor, GEO, MapBase, standPos, type Pt } from '@/components/snw/map-base';
import { Badge, Empty, ErrorNote, hhmm, LoadingBlock, Panel, RiskBadge, StatusBadge, useJson } from '@/components/snw/ui-kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Search, Sparkles } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';

type Bag = {
  tag: string; type: string; transfer: boolean; priority: string; weight: number; connectMin: number | null;
  inbound: { id: string; no: string; from: string; est: string; gate: string; status: string } | null;
  outbound: { id: string; no: string; to: string; est: string; gate: string; status: string } | null;
  scans: { type: string; zone: string; zoneName: string; ts: string }[];
  exceptions: { type: string; status: string; ts: string; notes: string }[];
};
type AtRisk = {
  tag: string; priority: string; inbound: string; inboundStatus: string; outbound: string; destination: string; outboundEst: string;
  outboundGate: string; lastEvent: string; lastZone: string | null; minutesToDeparture: number; slack: number; risk: string;
};

function scanPoint(zone: string): Pt | null {
  return GEO.gates.some((g) => g.id === zone) ? standPos(zone) : anchor(zone);
}

export function BagTracker() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tag = params.get('tag');
  const [draft, setDraft] = useState(tag ?? '');
  const { data: bag, error: bagError, isFetching } = useJson<Bag>(['bag', tag], tag ? `/api/bag/${encodeURIComponent(tag)}` : null);
  const { data: risk, error: riskError, isPending: riskPending } = useJson<AtRisk[]>(['at-risk'], '/api/bags/at-risk', 30_000);
  const queryClient = useQueryClient();
  const { ask } = useCopilot();
  const [actionMsg, setActionMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busyTag, setBusyTag] = useState<string | null>(null);
  const { t, tx } = useT();
  const scanLabel = (type: string) => tx(`scan.${type}`, type);

  const open = (bagTag: string) => {
    setDraft(bagTag);
    router.replace(`${pathname}?tag=${encodeURIComponent(bagTag)}`, { scroll: false });
  };

  async function rebook(bagTag: string, outbound: string) {
    if (!window.confirm(t('bg.confirm', { tag: bagTag, flight: outbound }))) return;
    setBusyTag(bagTag);
    try {
      const r = await fetch('/api/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'rebook', bagTag, reason: `Will miss ${outbound} (Baggage Tracker)` }),
      });
      const body = await r.json();
      const ok = r.ok && body.status === 'OK';
      setActionMsg((m) => ({ ...m, [bagTag]: { ok, text: body.message ?? body.error ?? t('common.requestFailed') } }));
      if (ok) {
        await queryClient.invalidateQueries({ queryKey: ['at-risk'] });
        await queryClient.invalidateQueries({ queryKey: ['bag', bagTag] });
      }
    } finally {
      setBusyTag(null);
    }
  }

  const pts = (bag?.scans ?? []).map((s) => ({ s, p: scanPoint(s.zone) })).filter((x): x is { s: Bag['scans'][number]; p: Pt } => !!x.p);
  const highCount = risk?.filter((r) => r.risk === 'HIGH').length ?? 0;

  return (
    <div className="space-y-4">
      <form
        className="glass flex flex-wrap items-center gap-3 px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) open(draft.trim());
        }}
      >
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="bag-tag" className="sr-only">{t('bg.tag')}</label>
          <input
            id="bag-tag"
            value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 12))}
            inputMode="numeric"
            placeholder={t('bg.tagPh')}
            className="num h-10 w-full rounded-lg border bg-background pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <button type="submit" className="h-10 rounded-lg bg-brand px-4 text-sm font-semibold text-[#06121a]">{t('bg.trace')}</button>
        {risk && risk[0] && (
          <button type="button" onClick={() => open(risk[0].tag)} className="text-sm text-muted-foreground hover:text-foreground">
            {t('bg.tryRisk')} <span className="num text-brand">{risk[0].tag}</span>
          </button>
        )}
      </form>

      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Panel
          title={bag ? t('bg.bagTitle', { tag: bag.tag, last: bag.scans.length ? scanLabel(bag.scans[bag.scans.length - 1].type) : t('bg.noScans') }) : t('bg.journey')}
          sub={bag ? t('bg.bagSub', { type: tx(`bgt.${bag.type}`, bag.type.toLowerCase()), priority: tx(`bgp.${bag.priority}`, bag.priority.toLowerCase()), kg: bag.weight }) + (bag.connectMin !== null ? t('bg.connSub', { n: bag.connectMin }) : '') : t('bg.journeySub')}
          chip="BAG_SCAN_EVENTS"
          bodyClassName="space-y-4"
        >
          {bagError ? (
            <ErrorNote error={bagError} />
          ) : !tag ? (
            <Empty>{t('bg.enter')}</Empty>
          ) : isFetching && !bag ? (
            <LoadingBlock className="h-80" />
          ) : bag ? (
            <>
              <div className="overflow-x-auto rounded-xl border">
                <MapBase className="h-auto w-full min-w-[640px]" ariaLabel={t('bg.aria', { tag: bag.tag })}>
                  {pts.length > 1 && (
                    <polyline points={pts.map(({ p }) => p.join(',')).join(' ')} fill="none" stroke="var(--brand)" strokeWidth={4} strokeLinejoin="round" strokeDasharray="3 9" strokeLinecap="round" className="animate-flow" />
                  )}
                  {pts.map(({ s, p }, i) => (
                    <g key={s.ts + s.type}>
                      <circle cx={p[0]} cy={p[1]} r={i === pts.length - 1 ? 13 : 10} fill={i === pts.length - 1 ? 'var(--brand)' : 'var(--card)'} stroke="var(--brand)" strokeWidth={3} />
                      <text x={p[0]} y={p[1] + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill={i === pts.length - 1 ? '#06121a' : 'var(--brand)'}>{i + 1}</text>
                      {i === pts.length - 1 && <circle cx={p[0]} cy={p[1]} r={14} fill="none" stroke="var(--brand)" strokeWidth={2} className="animate-pulse-ring" />}
                    </g>
                  ))}
                </MapBase>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {[bag.inbound && bag.type !== 'ARRIVAL' ? { k: t('bg.inbound'), f: bag.inbound, where: t('bg.fromTo.from', { x: bag.inbound.from }) } : null,
                  bag.outbound ? { k: t('bg.outbound'), f: bag.outbound, where: t('bg.fromTo.to', { x: bag.outbound.to }) } : null,
                  bag.type === 'ARRIVAL' && bag.inbound ? { k: t('bg.arrivedOn'), f: bag.inbound, where: t('bg.fromTo.from', { x: bag.inbound.from }) } : null]
                  .filter(Boolean)
                  .map((x) => (
                    <div key={x!.k} className="rounded-xl bg-muted/70 p-3 text-sm">
                      <div className="label">{x!.k}</div>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <b>{x!.f.no}</b>
                        <StatusBadge status={x!.f.status} />
                      </div>
                      <div className="num mt-0.5 text-xs text-muted-foreground">{t('bg.gateEst', { where: x!.where, gate: x!.f.gate, est: hhmm(x!.f.est) })}</div>
                    </div>
                  ))}
              </div>
              <ol className="space-y-2">
                {bag.scans.map((s, i) => (
                  <li key={s.ts + s.type} className="flex items-center gap-3 text-sm">
                    <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{scanLabel(s.type)} · <span className="text-muted-foreground">{GEO.gates.some((g) => g.id === s.zone) ? t('map.gate', { id: s.zone }) : s.zoneName}</span></span>
                    <span className="num text-muted-foreground">{hhmm(s.ts)}</span>
                  </li>
                ))}
                {bag.scans.length === 0 && <Empty>{t('bg.ahead')}</Empty>}
              </ol>
              {bag.exceptions.map((e) => (
                <div key={e.ts + e.type} className="flex flex-wrap items-center gap-2 rounded-xl border border-risk/30 bg-risk/5 px-3 py-2 text-sm">
                  <Badge color={e.status === 'OPEN' ? 'var(--risk)' : 'var(--ok)'}>{tx(`exc.${e.type}`, e.type.replace('_', ' ').toLowerCase())} · {tx(`excs.${e.status}`, e.status.toLowerCase())}</Badge>
                  <span className="text-muted-foreground">{e.notes}</span>
                </div>
              ))}
            </>
          ) : null}
        </Panel>

        <Panel
          title={risk ? t('bg.riskTitle', { n: highCount }) : t('bg.riskTitleNone')}
          sub={t('bg.riskSub')}
          chip="V_AT_RISK_BAGS"
          bodyClassName="space-y-3"
        >
          {riskError ? (
            <ErrorNote error={riskError} />
          ) : riskPending || !risk ? (
            <LoadingBlock className="h-80" />
          ) : risk.length === 0 ? (
            <Empty>{t('bg.riskEmpty')}</Empty>
          ) : (
            <>
              <button
                type="button"
                onClick={() => ask(t('bg.triageQ'))}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
              >
                <Sparkles className="h-4 w-4" /> {t('bg.triage')}
              </button>
              <div className="max-h-[640px] overflow-y-auto rounded-xl border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('bg.h.bag')}</TableHead>
                      <TableHead>{t('bg.h.conn')}</TableHead>
                      <TableHead numeric>{t('bg.h.slack')}</TableHead>
                      <TableHead>{t('bg.h.risk')}</TableHead>
                      <TableHead><span className="sr-only">{t('bg.h.action')}</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {risk.slice(0, 30).map((r) => (
                      <TableRow key={r.tag} className={cn(tag === r.tag && 'bg-muted/70')}>
                        <TableCell>
                          <button type="button" onClick={() => open(r.tag)} className="num text-left font-medium hover:text-brand">{r.tag}</button>
                          <div className="text-xs text-muted-foreground">{scanLabel(r.lastEvent)}{r.priority !== 'STANDARD' ? ` · ${tx(`bgp.${r.priority}`, r.priority.toLowerCase())}` : ''}</div>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1 text-sm">{r.inbound} <ArrowRight className="h-3 w-3 text-muted-foreground" /> {r.outbound}</span>
                          <div className="num text-xs text-muted-foreground">{t('bg.etd', { dest: r.destination, time: hhmm(r.outboundEst), gate: r.outboundGate })}</div>
                        </TableCell>
                        <TableCell numeric className={r.slack < 0 ? 'text-risk' : undefined}>{r.slack}′</TableCell>
                        <TableCell><RiskBadge risk={r.risk} /></TableCell>
                        <TableCell>
                          {actionMsg[r.tag] ? (
                            <span className={cn('text-xs', actionMsg[r.tag].ok ? 'text-ok' : 'text-risk')}>{actionMsg[r.tag].ok ? t('bg.rebooked') : actionMsg[r.tag].text}</span>
                          ) : (
                            <button
                              type="button"
                              disabled={busyTag === r.tag}
                              onClick={() => rebook(r.tag, r.outbound)}
                              className="rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                            >
                              {busyTag === r.tag ? t('bg.rebooking') : t('bg.rebook')}
                            </button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {Object.entries(actionMsg).filter(([, m]) => m.ok).slice(-1).map(([bt, m]) => (
                <p key={bt} className="text-xs text-ok">{m.text}</p>
              ))}
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}
