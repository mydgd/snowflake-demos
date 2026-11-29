import { AirportMap } from '@/components/snw/airport-map';
import { LoadingBlock, PageIntro } from '@/components/snw/ui-kit';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function MapPage() {
  return (
    <div className="space-y-4">
      <PageIntro eyebrow="map.eyebrow" title="map.title" intro="map.intro" />
      <Suspense fallback={<LoadingBlock className="h-[640px]" />}>
        <AirportMap />
      </Suspense>
    </div>
  );
}
