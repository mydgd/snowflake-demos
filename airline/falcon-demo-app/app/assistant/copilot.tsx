'use client';

import { ChatPanel } from '@/components/chat-panel';
import { Hero, Page } from '@/components/kit';
import { useT } from '@/components/language-provider';

export function Copilot() {
  const { t } = useT();
  return (
    <Page className="max-w-4xl">
      <Hero
        eyebrow={t('Falcon Airways CoWork · Cortex Agent')}
        title={t('Ask anything about the network, the hub and demand')}
        lede={t(
          'Powered by the Cortex Agent DEMO.AIRLINE.FALCON_AGENT over the FALCON_SV semantic view — governed network metrics, the live DXB flight board, crew, the ML forecast and the capacity plan, in plain English.',
        )}
      />
      <section className="rise flex h-[calc(100vh-16rem)] min-h-[480px] flex-col overflow-hidden rounded-2xl border bg-card">
        <ChatPanel className="flex-1" />
      </section>
    </Page>
  );
}
