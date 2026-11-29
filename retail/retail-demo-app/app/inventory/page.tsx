import { InventoryView } from '@/app/inventory/inventory-view';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function InventoryPage() {
  return (
    <Suspense>
      <InventoryView />
    </Suspense>
  );
}
