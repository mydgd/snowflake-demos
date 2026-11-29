'use client';

import { ChatPanel } from '@/components/chat-panel';
import { Hero, Page } from '@/components/kit';
import { useT } from '@/components/language-provider';

export function Copilot() {
  const { t } = useT();
  return (
    <Page className="max-w-4xl">
      <Hero
        eyebrow={t('Snow Bank CoWork · Cortex Agent')}
        title={t('Ask anything about branches, products, ATM cash and fraud')}
        lede={t(
          'Powered by the Cortex Agent DEMO.BANKING.BANKING_AGENT over the BANKING_SV semantic view — governed metrics, the ML forecasts, the cash replenishment plan and live fraud flags, in plain English.',
        )}
      />
      <section className="rise flex h-[calc(100vh-16rem)] min-h-[480px] flex-col overflow-hidden rounded-2xl border bg-card">
        <ChatPanel className="flex-1" />
      </section>
    </Page>
  );
}
