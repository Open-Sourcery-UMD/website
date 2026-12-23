import type { Metadata } from 'next';
import Link from 'next/link';
import MessagePage, { MESSAGE_BUTTON } from '@components/MessagePage';

export const metadata: Metadata = {
  title: 'Page Not Found | Open Sourcery',
};

export default function NotFound() {
  return (
    <MessagePage
      title="Page not found"
      message="There's nothing at this address. It may have moved, or the link may be mistyped."
    >
      <Link href="/" className={MESSAGE_BUTTON}>
        Go to the home page
      </Link>
    </MessagePage>
  );
}
