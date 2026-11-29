import { NetworkView } from '@/app/network/network-view';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function NetworkPage() {
  return (
    <Suspense>
      <NetworkView />
    </Suspense>
  );
}
