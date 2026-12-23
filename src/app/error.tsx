'use client';

import { useEffect } from 'react';
import MessagePage, { MESSAGE_BUTTON } from '@components/MessagePage';

/** Stands in for a page that crashed, leaving the navbar and footer working */
export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error('Page crashed:', error);
  }, [error]);

  return (
    <MessagePage
      title="Something went wrong"
      message="This page ran into a problem. Trying again usually sorts it out."
    >
      <button onClick={reset} className={MESSAGE_BUTTON}>
        Try again
      </button>
    </MessagePage>
  );
}
