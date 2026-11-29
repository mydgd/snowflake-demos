import { ProductionView } from '@/app/production/production-view';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function ProductionPage() {
  return (
    <Suspense>
      <ProductionView />
    </Suspense>
  );
}
