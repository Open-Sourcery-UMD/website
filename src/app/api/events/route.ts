import { NextRequest, NextResponse } from "next/server";
import { checkInToEvent, getUpcomingEvents } from "@/lib/server/calendar";
import { errorResponse, HttpError } from "@/lib/server/httpErrors";
import { requireUser } from "@/lib/server/requestAuth";

// Reads the clock and the calendar, so it can't be worked out at build time
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getUpcomingEvents());
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const uid = await requireUser(request);
    const body = await request.json().catch(() => ({}));

    if (body?.action !== "checkIn") throw new HttpError(400, "Unknown action");

    return NextResponse.json(await checkInToEvent(uid, body.eventId));
  } catch (error) {
    return errorResponse(error);
  }
}
