'use client';

import { ChatPanel } from '@/components/chat-panel';
import { useT } from '@/components/language-provider';
import { cn } from '@/lib/utils';
import { Bot, Maximize2, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

/**
 * Floating "Ask CoWork" button + chat window available on every page (hidden on /assistant,
 * which already shows the full chat). The chat stays mounted while closed so the conversation survives.
 */
export function AgentPopup() {
  const { t } = useT();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [chatKey, setChatKey] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onAsk = () => setOpen(true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('cowork:ask', onAsk);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('cowork:ask', onAsk);
    };
  }, []);

  if (path.startsWith('/assistant')) return null;

  return (
    <>
      <div
        role="dialog"
        aria-label={t('Ask CoWork')}
        aria-hidden={!open}
        className={cn(
          'fixed bottom-24 right-4 z-50 flex h-[min(620px,calc(100vh-8rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl transition-all duration-200 sm:right-6',
          open ? 'pointer-events-auto translate-y-0 opacity-100' : 'pointer-events-none translate-y-4 opacity-0',
        )}
      >
        <div className="flex items-center gap-2.5 border-b bg-panel px-4 py-3 text-panel-foreground">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-signal text-black"><Bot className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-semibold">{t('Snow Shop CoWork · Cortex Agent')}</p>
            <p className="truncate text-[11px] text-panel-foreground/60">DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_AGENT</p>
          </div>
          <button onClick={() => setChatKey((k) => k + 1)} className="rounded-md px-2 py-1 text-[11px] text-panel-foreground/70 hover:bg-white/10 hover:text-panel-foreground">
            {t('New chat')}
          </button>
          <Link href="/assistant" onClick={() => setOpen(false)} aria-label={t('Open full page')} title={t('Open full page')} className="rounded-md p-1.5 text-panel-foreground/70 hover:bg-white/10 hover:text-panel-foreground">
            <Maximize2 className="h-4 w-4" />
          </Link>
          <button onClick={() => setOpen(false)} aria-label={t('Close')} className="rounded-md p-1.5 text-panel-foreground/70 hover:bg-white/10 hover:text-panel-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
        <ChatPanel key={chatKey} compact className="flex-1" />
      </div>

      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="fixed bottom-6 right-4 z-50 flex h-14 items-center gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground shadow-xl transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40 sm:right-6"
      >
        {open ? <X className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
        <span className="text-sm">{open ? t('Close') : t('Ask CoWork')}</span>
      </button>
    </>
  );
}
