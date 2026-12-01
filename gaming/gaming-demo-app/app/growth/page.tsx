import { Growth } from '@/app/growth/growth';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function GrowthPage() {
  return (
    <Suspense>
      <Growth />
    </Suspense>
  );
}
