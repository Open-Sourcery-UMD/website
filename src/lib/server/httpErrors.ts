import { NextResponse } from "next/server";

/** The message is shown to the user */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Only HttpError messages reach the client */
export function errorResponse(error: unknown): NextResponse {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  console.error("Unexpected API error:", error);
  return NextResponse.json(
    { error: "Something went wrong. Please try again." },
    { status: 500 }
  );
}
