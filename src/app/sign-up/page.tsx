import type { Metadata } from 'next';
import SignUpPage from './SignUpPage';

export const metadata: Metadata = {
  title: 'Sign Up | Open Sourcery',
};

export default function Page() {
  return <SignUpPage />;
}
