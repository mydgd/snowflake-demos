import { BagTracker } from '@/components/snw/bag-tracker';
import { LoadingBlock, PageIntro } from '@/components/snw/ui-kit';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function BaggagePage() {
  return (
    <div className="space-y-4">
      <PageIntro eyebrow="bg.eyebrow" title="bg.title" intro="bg.intro" />
      <Suspense fallback={<LoadingBlock className="h-[600px]" />}>
        <BagTracker />
      </Suspense>
    </div>
  );
}
