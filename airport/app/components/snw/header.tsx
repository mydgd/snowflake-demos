'use client';

import { ThemeToggle } from '@/components/theme-toggle';
import { hhmm, useJson } from '@/components/snw/ui-kit';
import { useT, type Lang, type MsgKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Gauge, Luggage, Map as MapIcon, PlaneTakeoff } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV: { href: string; label: MsgKey; icon: typeof Gauge }[] = [
  { href: '/', label: 'nav.overview', icon: Gauge },
  { href: '/map', label: 'nav.map', icon: MapIcon },
  { href: '/flights', label: 'nav.flights', icon: PlaneTakeoff },
  { href: '/baggage', label: 'nav.baggage', icon: Luggage },
];

/** EN / TR segmented switch. */
function LanguageToggle() {
  const { lang, setLang, t } = useT();
  return (
    <div className="flex shrink-0 rounded-full border p-0.5" role="group" aria-label={t('lang.label')}>
      {(['en', 'tr'] as Lang[]).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => setLang(l)}
          className={cn(
            'rounded-full px-2.5 py-1 text-xs font-semibold uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            lang === l ? 'bg-brand text-[#06121a]' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function AppHeader() {
  const path = usePathname();
  const { t } = useT();
  const { data: clock } = useJson<{ simTs: string; speed: number }>(['clock'], '/api/clock', 15_000);
  return (
    <header
      className="sticky top-0 z-30 border-b"
      style={{ background: 'color-mix(in oklab, var(--background) 72%, transparent)', backdropFilter: 'blur(18px)' }}
    >
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-[clamp(16px,3vw,32px)]">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
          <span className="hidden leading-tight sm:block">
            <b className="block text-sm">SnowPort SNW</b>
            <small className="block text-[11px] text-muted-foreground">{t('brand.sub')}</small>
          </span>
        </Link>
        <nav aria-label={t('nav.sections')} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {NAV.map(({ href, label, icon: Icon }) => {
            const on = href === '/' ? path === '/' : path.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  on ? 'text-brand' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
                style={on ? { background: 'color-mix(in oklab, var(--brand) 15%, transparent)' } : undefined}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden md:inline">{t(label)}</span>
              </Link>
            );
          })}
        </nav>
        <div
          className="hidden shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs sm:flex"
          title={t('clock.title')}
        >
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-ok" />
          </span>
          <span className="text-muted-foreground">{t('clock.live')}</span>
          <b className="num text-sm">{hhmm(clock?.simTs)}</b>
          {clock && <span className="text-muted-foreground">{clock.speed}×</span>}
        </div>
        <LanguageToggle />
        <ThemeToggle />
      </div>
    </header>
  );
}

export function AppFooter() {
  const { t } = useT();
  return (
    <footer className="mx-auto max-w-[1440px] px-[clamp(16px,3vw,32px)] pb-8 text-xs text-muted-foreground">
      {t('footer.sources')}: DEMO.AIRPORT (FLIGHTS, BAGS, BAG_SCAN_EVENTS, PAX_FLOW, DT_OTP, DT_BAG_KPIS) · {t('footer.agent')}{' '}
      DEMO.AIRPORT.AIRPORT_OPS_AGENT · {t('footer.note')}
    </footer>
  );
}
