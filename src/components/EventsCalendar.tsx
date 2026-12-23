"use client";

import Link from "next/link";
import { GoArrowUpRight } from "react-icons/go";
import { useEvents } from "@/context/EventContext";
import { useState } from "react";
import { motion } from 'framer-motion';
import Image from "next/image";
import { CalendarEvent } from "@/types/events";
import { eventTime, isAllDayEvent } from "@/lib/eventService";
import { CLUB_TIME_ZONE } from "@/data";

// Both in the club's time zone: the events are in Maryland, wherever they're
// being read about from
function formatTime(date: Date) {
  return date.toLocaleTimeString("en-US", {
    timeZone: CLUB_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(date: Date) {
  return date.toLocaleDateString("en-US", {
    timeZone: CLUB_TIME_ZONE,
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/** "January 30, 2027 • 6:00 PM – 8:00 PM", or the days an all-day event covers */
function formatWhen(event: CalendarEvent): string {
  const start = eventTime(event.start);
  const end = eventTime(event.end);
  if (!isAllDayEvent(event)) return `${formatDate(start)} • ${formatTime(start)} – ${formatTime(end)}`;

  // It ends as the day after its last one begins
  const [first, last] = [formatDate(start), formatDate(new Date(end.getTime() - 1))];
  return `${first === last ? first : `${first} – ${last}`} • All Day`;
}

const EventCard = ({ event, isOngoing }: { event: CalendarEvent; isOngoing: boolean }) => {
  const [isHovered, setIsHovered] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Anything shorter is simply shown, so the button never opens up nothing
  const isLong =
    !!event.description &&
    (event.description.length > 140 || event.description.split("\n").length > 3);

  // -------- Tag + Image Logic (case-insensitive) --------
  const lowerSummary = event.summary.toLowerCase();

  let tag = "MISC";
  let imageSrc = "/open_sourcery.png";

  // Main events
  if (lowerSummary.includes("hack session")) {
    tag = "HACK SESSION";
    imageSrc = "/open_sourcery_mono.png";
  } else if (
    lowerSummary.includes("gbm") ||
    lowerSummary.includes("general body meeting")
  ) {
    tag = "GBM";
  } else if (lowerSummary.includes("workshop")) {
    tag = "WORKSHOP";
  }

  // Specialized events
  if (lowerSummary.includes("gdsc")) {
    imageSrc = "/event-images/gdsc.png";
  } else if (lowerSummary.includes("infoscifi")) {
    imageSrc = "/event-images/infoscifi.png";
  } else if (lowerSummary.includes("bitcamp")) {
    imageSrc = "/event-images/bitcamp.png";
  } else if (lowerSummary.includes("jeopardy")) {
    imageSrc = "/event-images/jeopardy.png";
  } else if (lowerSummary.includes("openjs")) {
    imageSrc = "/event-images/openjs.png";
  } else if (lowerSummary.includes("first look fair") || lowerSummary.includes("second look fair")) {
    imageSrc = "/event-images/maryland_m.png";
  } else if (lowerSummary.includes("technica")) {
    imageSrc = "/event-images/technica.png";
  } else if (lowerSummary.includes("awc")) {
    imageSrc = "/event-images/awc.png";
  }

  return (
    <motion.div
      className={`surface rounded-3xl overflow-hidden group relative ${
        isOngoing ? 'animate-sparkle' : ''
      }`}
      // The whole description on hover, without having to open it up
      title={event.description}
      whileHover={{ y: -5 }}
      onHoverStart={() => setIsHovered(true)}
      onHoverEnd={() => setIsHovered(false)}
    >
      {/* At least this tall, and taller for an event with more to say */}
      <div className="relative flex h-full min-h-56 overflow-hidden rounded-t-3xl">
          <div className="absolute inset-0 bg-[radial-gradient(120%_100%_at_15%_0%,rgba(160,205,255,0.95),transparent_64%),radial-gradient(90%_80%_at_100%_100%,rgba(198,210,255,0.85),transparent_62%)]">
            <div
              className="absolute inset-0 opacity-[0.5]"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(31,32,51,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(31,32,51,0.05) 1px, transparent 1px)',
                backgroundSize: '28px 28px',
              }}
            />
            <Image
              src={imageSrc}
              alt=""
              aria-hidden
              width={220}
              height={220}
              className={`absolute right-4 top-4 w-24 opacity-[0.7] mix-blend-multiply transition-transform duration-700 ${
                isHovered ? 'scale-105 -rotate-3' : 'scale-100'
              }`}
            />
          </div>
        {/* Overlay */}
        <div className="relative flex w-full items-end bg-gradient-to-b from-transparent via-white/60 to-white/95">
          <div className={`w-full p-5 ${isOngoing ? "pb-14" : ""}`}>
            {/* Tag */}
            <div className="mb-2">
              <span className="font-mono text-[0.625rem] uppercase tracking-[0.18em] bg-gradient-to-b from-white/90 to-pastel-sky text-azure border border-white px-3 py-1 rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
                {tag}
              </span>
            </div>

            {/* Summary */}
            <h3 className="break-words text-black text-xl font-semibold tracking-tight">
              {event.summary}
            </h3>

            {/* Date + Time */}
            <p className="text-graphite-soft text-sm mt-1">
              {formatWhen(event)}
            </p>

            {/* Location */}
            {event.location && (
              <p className="text-graphite-soft text-sm mt-1">
                📍 {event.location}
              </p>
            )}

            {/* Description */}
            {event.description && (
              <p
                className={`text-black text-sm mt-3 whitespace-pre-line break-words ${
                  isLong && !expanded ? 'line-clamp-2' : ''
                }`}
              >
                {event.description}
              </p>
            )}
            {isLong && (
              <button
                type="button"
                onClick={() => setExpanded((current) => !current)}
                aria-expanded={expanded}
                className="mt-1 text-sm font-medium text-azure hover:underline"
              >
                {expanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ONGOING Bar */}
      {isOngoing && (
        <div className="absolute bottom-0 left-0 right-0 bg-sparkle-gold/90 py-2 text-center">
          <span className="text-sm font-bold text-zinc-900 tracking-widest">
            ONGOING
          </span>
        </div>
      )}
    </motion.div>
  );
};

export default function EventsCalendar() {
  const { events, currentEvents, loading, error } = useEvents();

  const calendarLink = "https://calendar.google.com/calendar/r?cid=NWI3YTU4NDA0YzJhZjFkNzkzZGJlNjE1ZGI1MThlYzdkZWI5OWFmOTIyYTRlZjUwNmE2NTNhNDdjMzEzNDFkNkBncm91cC5jYWxlbmRhci5nb29nbGUuY29t";

  if (loading) {
    return (
      <div className="flex justify-center py-12 text-gray-500">
        Loading events…
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto flex flex-col">
      <span className="eyebrow mb-4">What&apos;s on</span>
      <h2 className="text-3xl sm:text-4xl font-semibold mb-8 tracking-tight">
        Upcoming Events
      </h2>

      {error ? (
        <p role="alert" className="py-6 text-red-600">
          Failed to load events. Please try again later.
        </p>
      ) : events.length === 0 ? (
        <p className="py-6 text-graphite-mute">
          Nothing scheduled right now. Add our calendar to yours to see what comes up next.
        </p>
      ) : (
        <div className="grid md:grid-cols-2 gap-6">
          {events.map((event) => (
            <EventCard key={event.id} event={event} isOngoing={currentEvents.includes(event)} />
          ))}
        </div>
      )}
      <div className="flex justify-end mt-2">
        <Link
          href={calendarLink}
          aria-label="Add to Calendar"
          className="flex items-center text-azure hover:text-graphite hover:underline transition-colors duration-300 mt-2 cursor-pointer text-sm"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>Add to Calendar</span>
          <GoArrowUpRight size={20} className="ml-3" />
        </Link>
      </div>
    </div>
  );
}
