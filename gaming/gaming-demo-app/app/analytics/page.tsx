import { ProductAnalytics } from '@/app/analytics/product-analytics';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function AnalyticsPage() {
  return (
    <Suspense>
      <ProductAnalytics />
    </Suspense>
  );
}
