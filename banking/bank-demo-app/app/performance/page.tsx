import { PerformanceView } from '@/app/performance/performance-view';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <Suspense>
      <PerformanceView />
    </Suspense>
  );
}
