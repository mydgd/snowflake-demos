import { FlightBoard } from '@/components/snw/flight-board';
import { LoadingBlock, PageIntro } from '@/components/snw/ui-kit';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function FlightsPage() {
  return (
    <div className="space-y-4">
      <PageIntro eyebrow="fb.eyebrow" title="fb.title" intro="fb.intro" />
      <Suspense fallback={<LoadingBlock className="h-[600px]" />}>
        <FlightBoard />
      </Suspense>
    </div>
  );
}
