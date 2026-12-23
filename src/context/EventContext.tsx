"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from "react";
import { CalendarEvent } from "@/types/events";
import { isEventOngoing } from "@/lib/eventService";

// How often to check whether an event has started or finished, for a page
// that's been left open
const CLOCK_INTERVAL_MS = 30_000;

type EventContextType = {
  events: CalendarEvent[];
  /** Everything happening right now - usually nothing, sometimes more than one */
  currentEvents: CalendarEvent[];
  loading: boolean;
  error: string | null;
};

const EventContext = createContext<EventContextType | null>(null);

export function EventProvider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [currentEvents, setCurrentEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/events");

        if (!res.ok) {
          throw new Error("Failed to fetch events");
        }

        const data: CalendarEvent[] = await res.json();
        setEvents(data);
      } catch (err) {
        console.error("Failed to load events:", err);
        setError(err instanceof Error ? err.message : "Unknown error");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    const update = () => {
      const now = new Date();
      const ongoing = events.filter((event) => isEventOngoing(event, now));
      // The same array back when nothing changed, so the page doesn't re-render
      setCurrentEvents((current) =>
        current.length === ongoing.length && current.every((event, i) => event === ongoing[i])
          ? current
          : ongoing
      );
    };

    update();
    const timer = setInterval(update, CLOCK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [events]);

  return (
    <EventContext.Provider value={{ events, currentEvents, loading, error }}>
      {children}
    </EventContext.Provider>
  );
}

export function useEvents() {
  const context = useContext(EventContext);
  if (!context) {
    throw new Error("useEvents must be used within EventProvider");
  }
  return context;
}
