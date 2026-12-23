import type { Metadata } from 'next';
import SettingsPage from './SettingsPage';

export const metadata: Metadata = {
  title: 'Settings | Open Sourcery',
};

export default function Page() {
  return <SettingsPage />;
}
