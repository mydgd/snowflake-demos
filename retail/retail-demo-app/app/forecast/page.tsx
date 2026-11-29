import { ForecastLab } from '@/app/forecast/forecast-lab';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function ForecastPage() {
  return (
    <Suspense>
      <ForecastLab />
    </Suspense>
  );
}
