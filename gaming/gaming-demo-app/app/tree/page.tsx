import { MetricTree } from '@/app/tree/metric-tree';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function TreePage() {
  return (
    <Suspense>
      <MetricTree />
    </Suspense>
  );
}
