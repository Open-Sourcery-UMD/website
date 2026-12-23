import { NextRequest, NextResponse } from "next/server";
import { requireRecentSignIn, requireUser } from "@/lib/server/requestAuth";
import { errorResponse, HttpError } from "@/lib/server/httpErrors";
import { deleteAccount } from "@/lib/server/memberActions";
import { changeUnverifiedEmail, saveProfile } from "@/lib/server/account";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));

    switch (body?.action) {
      case "saveProfile": {
        const uid = await requireUser(request);
        return NextResponse.json(await saveProfile(uid, body.profile));
      }

      case "changeEmail": {
        const uid = await requireRecentSignIn(request);
        return NextResponse.json({ email: await changeUnverifiedEmail(uid, body.email) });
      }

      case "delete": {
        const uid = await requireRecentSignIn(request);
        await deleteAccount(uid);
        return NextResponse.json({ success: true });
      }

      default:
        throw new HttpError(400, "Unknown action");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
