import { Experiments } from '@/app/experiments/experiments';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function ExperimentsPage() {
  return (
    <Suspense>
      <Experiments />
    </Suspense>
  );
}
