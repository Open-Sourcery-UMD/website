import type { Metadata } from 'next';
import LogInPage from './LogInPage';

export const metadata: Metadata = {
  title: 'Log In | Open Sourcery',
};

export default function Page() {
  return <LogInPage />;
}
