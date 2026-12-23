import { getCurrentSemester } from '@data';
import type { Metadata } from 'next';
import GemsPage from './GemsPage';

export const metadata: Metadata = {
  title: 'Gems | Open Sourcery',
};

// Prerendered, so the semester is worked out on the server and regenerated
// hourly rather than frozen at the build date (see our-projects/page.tsx)
export const revalidate = 3600;

export default function Page() {
  return <GemsPage semester={getCurrentSemester()} />;
}
