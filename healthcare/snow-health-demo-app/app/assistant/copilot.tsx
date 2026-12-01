'use client';

import { ChatPanel } from '@/components/chat-panel';
import { Hero, Page } from '@/components/kit';
import { useT } from '@/components/language-provider';

export function Copilot() {
  const { t } = useT();
  return (
    <Page className="max-w-4xl">
      <Hero
        eyebrow={t('Snow Health CoWork · Cortex Agent')}
        title={t('Ask anything about beds, patient flow, supplies and the forecast')}
        lede={t(
          'Powered by the Cortex Agent DEMO.HEALTHCARE.HC_AGENT over the HC_SV semantic view — admissions, bed occupancy, ED waits, staffing, medical supplies, the ML admissions forecast and the capacity plan, in plain English.',
        )}
      />
      <section className="rise flex h-[calc(100vh-16rem)] min-h-[480px] flex-col overflow-hidden rounded-2xl border bg-card">
        <ChatPanel className="flex-1" />
      </section>
    </Page>
  );
}
