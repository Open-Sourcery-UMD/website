import { CLUB_TIME_ZONE } from '@/data';
import { isEventOngoing, UPCOMING_EVENTS } from '@/lib/eventService';
import { CalendarEvent } from '@/types/events';
import { adminDb } from './firebaseAdmin';
import { HttpError } from './httpErrors';

const CALENDAR_ID =
  '5b7a58404c2af1d793dbe615db518ec7deb99af922a4ef506a653a47c31341d6@group.calendar.google.com';

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&amp;': '&',
};

/** Google Calendar's editor writes descriptions as HTML; the site shows text */
function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>|<\/(?:p|div|li|ul|ol)>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(?:nbsp|lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity])
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Google omits the title of an untitled event */
function toEvent(item: Partial<CalendarEvent>): CalendarEvent | null {
  const { id, start, end } = item;
  if (!id || !(start?.dateTime || start?.date) || !(end?.dateTime || end?.date)) return null;

  const description = plainText(item.description ?? '');
  return {
    id,
    summary: item.summary?.trim() || 'Untitled event',
    ...(description && { description }),
    ...(item.location && { location: item.location }),
    start,
    end,
  };
}

async function calendarRequest(path: string, params: Record<string, string>): Promise<Response> {
  const key = process.env.GOOGLE_CALENDAR_API_KEY;
  if (!key) throw new Error('Missing Google Calendar API key');

  return fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDAR_ID)}/events` +
      `${path}?${new URLSearchParams({ key, timeZone: CLUB_TIME_ZONE, ...params })}`,
    { cache: 'no-store' }
  );
}

/** timeMin filters on end time, so an event happening now still comes back */
export async function getUpcomingEvents(): Promise<CalendarEvent[]> {
  const response = await calendarRequest('', {
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: new Date().toISOString(),
    maxResults: String(UPCOMING_EVENTS),
  });
  if (!response.ok) {
    throw new Error(`Google Calendar API error: ${response.status} ${await response.text()}`);
  }

  const items: Partial<CalendarEvent>[] = (await response.json()).items ?? [];
  return items.map(toEvent).filter((event) => event !== null);
}

export async function checkInToEvent(uid: string, eventId: unknown): Promise<CalendarEvent> {
  if (typeof eventId !== 'string' || !/^\w+$/.test(eventId)) {
    throw new HttpError(400, 'eventId is required');
  }

  const response = await calendarRequest(`/${eventId}`, {});
  if (response.status === 404) throw new HttpError(404, 'That event is no longer on the calendar.');
  if (!response.ok) throw new Error(`Google Calendar API error: ${response.status}`);

  const item: Partial<CalendarEvent> & { status?: string } = await response.json();
  const event = item.status === 'cancelled' ? null : toEvent(item);
  if (!event || !isEventOngoing(event)) {
    throw new HttpError(409, 'You can only check in while an event is happening.');
  }

  const ref = adminDb().collection('users').doc(uid);
  await adminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new HttpError(404, 'Finish setting up your account first.');

    const attended: CalendarEvent[] = snapshot.data()!.eventsAttended ?? [];
    if (attended.some((past) => past.id === event.id)) return;
    transaction.update(ref, { eventsAttended: [...attended, event] });
  });

  return event;
}
