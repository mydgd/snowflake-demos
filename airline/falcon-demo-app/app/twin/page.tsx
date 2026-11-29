import { DigitalTwin } from '@/app/twin/digital-twin';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function TwinPage() {
  return (
    <Suspense>
      <DigitalTwin />
    </Suspense>
  );
}
