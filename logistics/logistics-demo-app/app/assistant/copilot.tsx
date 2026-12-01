'use client';

import { ChatPanel } from '@/components/chat-panel';
import { Hero, Page } from '@/components/kit';
import { useT } from '@/components/language-provider';

export function Copilot() {
  const { t } = useT();
  return (
    <Page className="max-w-4xl">
      <Hero
        eyebrow={t('Snow Logistics CoWork · Cortex Agent')}
        title={t('Ask anything about your European network')}
        lede={t(
          'Powered by the Cortex Agent DEMO.LOGISTICS.LOGISTICS_AGENT over the LOGISTICS_SV semantic view — governed shipment metrics, hub capacity, the ML forecast and the linehaul plan, in plain English.',
        )}
      />
      <section className="rise flex h-[calc(100vh-16rem)] min-h-[480px] flex-col overflow-hidden rounded-2xl border bg-card">
        <ChatPanel className="flex-1" />
      </section>
    </Page>
  );
}
