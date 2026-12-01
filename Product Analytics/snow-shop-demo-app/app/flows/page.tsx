import { UserFlows } from '@/app/flows/user-flows';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function FlowsPage() {
  return (
    <Suspense>
      <UserFlows />
    </Suspense>
  );
}
