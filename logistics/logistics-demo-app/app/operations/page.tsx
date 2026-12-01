import { OperationsView } from '@/app/operations/operations-view';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <Suspense>
      <OperationsView />
    </Suspense>
  );
}
