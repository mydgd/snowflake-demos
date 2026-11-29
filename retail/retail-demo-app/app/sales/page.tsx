import { SalesView } from '@/app/sales/sales-view';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function SalesPage() {
  return (
    <Suspense>
      <SalesView />
    </Suspense>
  );
}
