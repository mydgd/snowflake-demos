'use client';

import { useT } from '@/components/language-provider';
import { useLive } from '@/components/live-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { APP_TITLE, LOGO_SRC, NAV_ITEMS } from '@/lib/constants';
import type { Lang } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

function LiveSwitch() {
  const { live, setLive, error } = useLive();
  const { t } = useT();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={live}
      onClick={() => setLive(!live)}
      title={live ? t('Streaming new DXB passenger and terminal events every 5 s — click to pause') : t('Paused — click to resume streaming')}
      className={cn(
        'flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-semibold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        live ? 'border-primary/50 bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <span className={cn('h-2 w-2 rounded-full', error ? 'bg-risk' : live ? 'bg-primary pulse-dot' : 'bg-muted-foreground')} />
      {error ? t('FEED ERROR') : live ? t('LIVE') : t('PAUSED')}
    </button>
  );
}

function LangSwitch() {
  const { lang, setLang, t } = useT();
  const opts: { v: Lang; label: string }[] = [
    { v: 'en', label: 'EN' },
    { v: 'tr', label: 'TR' },
  ];
  return (
    <div role="radiogroup" aria-label={t('Language')} className="flex h-9 items-center rounded-full border p-0.5">
      {opts.map((o) => (
        <button
          key={o.v}
          role="radio"
          aria-checked={lang === o.v}
          onClick={() => setLang(o.v)}
          className={cn(
            'h-7 rounded-full px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            lang === o.v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function AppHeader() {
  const path = usePathname();
  const { t } = useT();
  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/70 bg-background/80 backdrop-blur-lg">
      <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex min-w-0 shrink-0 items-center gap-2.5">
          <Image src={LOGO_SRC} alt="" width={28} height={28} className="shrink-0" />
          <span className="hidden truncate font-display text-sm font-semibold tracking-tight xl:inline">{APP_TITLE}</span>
        </Link>
        <nav aria-label="Main" className="ml-2 flex min-w-0 items-center gap-0.5 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = item.href === '/' ? path === '/' : path.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'bg-secondary font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(item.label)}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <LiveSwitch />
          <LangSwitch />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
