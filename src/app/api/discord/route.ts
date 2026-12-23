import { DISCORD_INVITE_URL, findMemberByUsername, isDiscordConfigured } from '@/lib/discordApi';
import { inviteToServerIfNeeded } from '@/lib/server/discordSync';
import { errorResponse, HttpError } from '@/lib/server/httpErrors';
import { requireUser } from '@/lib/server/requestAuth';
import { NextRequest, NextResponse } from 'next/server';

/** Public: sign-up checks this before there's an account */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    if (searchParams.get('action') !== 'validateUser') {
      throw new HttpError(400, 'Unknown action');
    }

    const username = (searchParams.get('username') || '').slice(0, 100);
    if (!username.trim()) throw new HttpError(400, 'username is required');

    // Without the bot nothing can be checked; the forms then accept the name
    if (!isDiscordConfigured()) {
      return NextResponse.json({ checked: false, inviteUrl: DISCORD_INVITE_URL });
    }

    const member = await findMemberByUsername(username);
    return NextResponse.json({
      checked: true,
      inServer: Boolean(member),
      username: member?.user.username ?? null,
      inviteUrl: DISCORD_INVITE_URL,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const uid = await requireUser(request);
    const body = await request.json().catch(() => ({}));

    switch (body?.action) {
      // Called at sign-up: invites them to the server if they're not in it
      case 'inviteIfNeeded':
        return NextResponse.json(await inviteToServerIfNeeded(uid));

      default:
        throw new HttpError(400, 'Unknown action');
    }
  } catch (error) {
    return errorResponse(error);
  }
}
