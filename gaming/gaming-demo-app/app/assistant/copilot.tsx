'use client';

import { ChatPanel } from '@/components/chat-panel';
import { Hero, Page } from '@/components/kit';
import { useT } from '@/components/language-provider';

export function Copilot() {
  const { t } = useT();
  return (
    <Page className="max-w-4xl">
      <Hero
        eyebrow={t('Snow Studios CoWork · Cortex Agent')}
        title={t('Ask anything about players, revenue, tests and UA')}
        lede={t(
          'Powered by the Cortex Agent DEMO.MOBILE_GAMING.GAMING_AGENT over the GAMING_SV semantic view — game KPIs, retention cohorts, funnels, A/B tests, UA spend, LTV predictions, device health and the ML forecast, in plain English.',
        )}
      />
      <section className="rise flex h-[calc(100vh-16rem)] min-h-[480px] flex-col overflow-hidden rounded-2xl border bg-card">
        <ChatPanel className="flex-1" />
      </section>
    </Page>
  );
}
