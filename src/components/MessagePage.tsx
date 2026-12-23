import { ReactNode } from 'react';

/** A short message with somewhere to go next, for the 404 and error pages */
export default function MessagePage({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="mb-4 text-4xl font-semibold text-graphite sm:text-5xl">{title}</h1>
      <p className="mb-8 max-w-md text-lg text-graphite-soft">{message}</p>
      {children}
    </main>
  );
}

export const MESSAGE_BUTTON = 'y2k-button inline-flex px-8 py-3 font-semibold text-white';
