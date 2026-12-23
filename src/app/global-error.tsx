'use client';

import MessagePage, { MESSAGE_BUTTON } from '@components/MessagePage';
import '@styles/globals.css';

/** Replaces the whole document, so it needs its own html and body */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body className="font-sans text-graphite">
        <title>Something Went Wrong | Open Sourcery</title>
        <MessagePage
          title="Something went wrong"
          message="The site ran into a problem. Trying again usually sorts it out."
        >
          <button onClick={reset} className={MESSAGE_BUTTON}>
            Try again
          </button>
        </MessagePage>
      </body>
    </html>
  );
}
