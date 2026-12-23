import { clubDate } from '@/data';
import { CalendarEvent } from '@/types/events';

export const UPCOMING_EVENTS = 4;

type EventTime = CalendarEvent['start'];

/** An all-day event ends the day after its last one */
export function eventTime(time: EventTime): Date {
  return time.dateTime ? new Date(time.dateTime) : clubDate(time.date!);
}

export function isAllDayEvent(event: CalendarEvent): boolean {
  return !event.start.dateTime;
}

export function isEventOngoing(event: CalendarEvent, now: Date = new Date()): boolean {
  return now >= eventTime(event.start) && now < eventTime(event.end);
}
