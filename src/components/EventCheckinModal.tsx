'use client';

import { CSSProperties, useState } from 'react';
import { useBodyScrollLock } from '@hooks/useBodyScrollLock';
import { useEscapeKey } from '@hooks/useEscapeKey';
import { CalendarEvent } from '@/types/events';
import { postAuthorized } from '@/lib/apiClient';

interface EventCheckinModalProps {
  event: CalendarEvent;
  onClose: () => void;
  /** The bar takes it from here: it shows the confirmation, then bows out */
  onCheckedIn: (attended: CalendarEvent) => void;
}

export default function EventCheckinModal({
  event,
  onClose,
  onCheckedIn,
}: EventCheckinModalProps) {
  // The page behind stays put while this is open
  useBodyScrollLock(true);

  const [status, setStatus] = useState<'loading' | 'error' | 'idle'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  useEscapeKey(status !== 'loading', onClose);

  const handleCheckin = async () => {
    if (status === 'loading') return;

    setStatus('loading');
    setErrorMessage('');

    try {
      // The server reads the event off the calendar itself, and records it
      onCheckedIn(
        await postAuthorized<CalendarEvent>('/api/events', {
          action: 'checkIn',
          eventId: event.id,
        })
      );
    } catch (error) {
      setStatus('error');
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to check in. Please try again.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/60"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkin-title"
        className="surface border rounded-2xl p-8 max-w-md w-full mx-4 max-h-[85dvh] overflow-y-auto overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="checkin-title" className="text-2xl font-bold text-graphite mb-2">
          Event Check-In
        </h2>
        <p className="text-graphite-soft mb-6">{event.summary}</p>

        {status === 'error' && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {errorMessage}
          </div>
        )}

        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-full border border-black/10 bg-white/80 px-4 py-3 text-graphite transition hover:bg-white"
          >
            Cancel
          </button>

          <button
            onClick={handleCheckin}
            disabled={status === 'loading'}
            className="y2k-button flex-1 px-4 py-3 font-semibold text-white disabled:opacity-50"
            style={{ '--btn-deep': '#39A393' } as CSSProperties}
          >
            {status === 'loading' ? 'Checking in...' : 'Check In'}
          </button>
        </div>
      </div>
    </div>
  );
}
