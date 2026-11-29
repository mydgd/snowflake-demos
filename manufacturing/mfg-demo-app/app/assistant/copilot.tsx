'use client';

import { ChatPanel } from '@/components/chat-panel';
import { Hero, Page } from '@/components/kit';
import { useT } from '@/components/language-provider';

export function Copilot() {
  const { t } = useT();
  return (
    <Page className="max-w-4xl">
      <Hero
        eyebrow={t('Snow Factory CoWork · Cortex Agent')}
        title={t('Ask anything about sales, stock and demand')}
        lede={t(
          'Powered by the Cortex Agent DEMO.MANUFACTURING.MFG_AGENT over the MFG_SV semantic view — SAP production, quality and maintenance data joined with IoT machine telemetry, the ML forecast and the action plan, in plain English.',
        )}
      />
      <section className="rise flex h-[calc(100vh-16rem)] min-h-[480px] flex-col overflow-hidden rounded-2xl border bg-card">
        <ChatPanel className="flex-1" />
      </section>
    </Page>
  );
}
