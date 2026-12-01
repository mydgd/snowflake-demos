'use client';

import { ChatPanel } from '@/components/chat-panel';
import { Hero, Page } from '@/components/kit';
import { useT } from '@/components/language-provider';

export function Copilot() {
  const { t } = useT();
  return (
    <Page className="max-w-4xl">
      <Hero
        eyebrow={t('Snow Shop CoWork · Cortex Agent')}
        title={t('Ask anything about shoppers, orders, tests and marketing')}
        lede={t(
          'Powered by the Cortex Agent DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_AGENT over the SNOW_SHOP_SV semantic view — KPIs, funnels, retention cohorts, A/B tests, marketing spend, LTV, checkout health, capacity and the ML forecast, in plain English.',
        )}
      />
      <section className="rise flex h-[calc(100vh-16rem)] min-h-[480px] flex-col overflow-hidden rounded-2xl border bg-card">
        <ChatPanel className="flex-1" />
      </section>
    </Page>
  );
}
