'use client';

import { LangToggle, useT } from '@/components/lang-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { AdvisorView } from '@/components/views/advisor';
import { HealthView } from '@/components/views/health';
import { InventoryView } from '@/components/views/inventory';
import { PulseView } from '@/components/views/pulse';
import { ScorerView } from '@/components/views/scorer';
import { AS_OF, LOGO_SRC } from '@/lib/constants';
import { cn } from '@/lib/utils';
import { Bot, Gauge, HeartPulse, LayoutDashboard, TriangleAlert } from 'lucide-react';
import Image from 'next/image';
import type { MsgKey } from '@/lib/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';

const TABS = [
  ['pulse', 'nav.pulse'],
  ['scorer', 'nav.scorer'],
  ['inventory', 'nav.inventory'],
  ['health', 'nav.health'],
  ['advisor', 'nav.advisor'],
] as const satisfies readonly (readonly [string, MsgKey])[];
type Tab = (typeof TABS)[number][0];
export type { Tab };
const ICONS = [LayoutDashboard, Gauge, TriangleAlert, HeartPulse, Bot];

/** Tab, brand filter and open car live in the query string so a view can be shared and Back works. */
type UrlState = { tab: Tab; brand: string; car: string };

function useUrlState() {
  const read = () => {
    const p = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
    const tab = (TABS.find(([k]) => k === p.get('tab'))?.[0] ?? 'pulse') as Tab;
    const car = p.get('car') ?? '';
    return { tab, brand: p.get('brand') ?? '', car: /^V\d{6,12}$/.test(car) ? car : '' };
  };
  const [state, setState] = useState<UrlState>({ tab: 'pulse', brand: '', car: '' });
  const stateRef = useRef(state);
  useEffect(() => {
    const sync = () => {
      stateRef.current = read();
      setState(stateRef.current);
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const update = useCallback((next: Partial<UrlState>) => {
    const s = { ...stateRef.current, ...next };
    if (next.tab && next.tab !== stateRef.current.tab) s.car = '';   // leaving the tab closes the car drawer
    stateRef.current = s;
    const p = new URLSearchParams();
    if (s.tab !== 'pulse') p.set('tab', s.tab);
    if (s.brand) p.set('brand', s.brand);
    if (s.car) p.set('car', s.car);
    const qs = p.toString();
    window.history.pushState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    setState(s);
  }, []);
  return [state, update] as const;
}

export function Cockpit() {
  const { t, fmtDate } = useT();
  const [{ tab, brand, car }, update] = useUrlState();

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-border/70 bg-background/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
          <button type="button" onClick={() => update({ tab: 'pulse' })} className="flex min-w-0 shrink-0 items-center gap-2.5 text-left">
            <Image src={LOGO_SRC} alt="Borusan Oto" width={32} height={32} className="shrink-0" />
            <span className="hidden min-w-0 leading-tight sm:block">
              <span className="block truncate text-sm font-semibold tracking-tight">Borusan Oto</span>
              <span className="block truncate text-[11px] font-medium uppercase tracking-[0.14em] text-primary">{t('app.title')}</span>
            </span>
          </button>
          <nav aria-label={t('app.title')} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {TABS.map(([key, label], i) => {
              const Icon = ICONS[i];
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => update({ tab: key })}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                    active ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span className="hidden lg:inline">{t(label)}</span>
                </button>
              );
            })}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <LangToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {tab === 'pulse' && <PulseView go={(next) => update({ tab: next })} />}
        {tab === 'scorer' && <ScorerView />}
        {tab === 'inventory' && <InventoryView brand={brand} setBrand={(b) => update({ brand: b, car: '' })} car={car} setCar={(c) => update({ car: c })} />}
        {tab === 'health' && <HealthView />}
        {tab === 'advisor' && <AdvisorView />}
        <footer className="mt-12 flex flex-wrap justify-between gap-2 border-t border-border/70 pt-4 text-xs text-muted-foreground">
          <span>{t('app.subtitle')} · {t('app.asOf', { date: fmtDate(AS_OF) })}</span>
          <span>{t('app.synthetic')}</span>
        </footer>
      </main>
    </>
  );
}
