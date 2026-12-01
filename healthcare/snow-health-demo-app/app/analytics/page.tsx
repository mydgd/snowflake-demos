import { PatientFlow } from '@/app/analytics/patient-flow';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function AnalyticsPage() {
  return (
    <Suspense>
      <PatientFlow />
    </Suspense>
  );
}
