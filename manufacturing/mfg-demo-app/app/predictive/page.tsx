import { PredictiveView } from '@/app/predictive/predictive-view';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function PredictivePage() {
  return (
    <Suspense>
      <PredictiveView />
    </Suspense>
  );
}
