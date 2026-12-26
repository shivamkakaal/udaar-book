import { Suspense } from 'react';
import { DashboardClient } from '@/components/DashboardClient';

export default function HomePage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">Loading Udhaar Book...</div>}>
      <DashboardClient />
    </Suspense>
  );
}
