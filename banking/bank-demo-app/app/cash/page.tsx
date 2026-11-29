import { CashView } from '@/app/cash/cash-view';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <Suspense>
      <CashView />
    </Suspense>
  );
}
