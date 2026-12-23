import type { Metadata } from 'next';
import { getCurrentSemester } from '@data';
import OurProjectsPage from './OurProjectsPage';

export const metadata: Metadata = {
  title: 'Our Projects | Open Sourcery',
};

// The semester is rendered on the server, so it has to be refreshed
export const revalidate = 3600;

export default function Page() {
  return <OurProjectsPage semester={getCurrentSemester()} />;
}
