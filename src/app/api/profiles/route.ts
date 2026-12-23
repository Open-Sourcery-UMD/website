import { errorResponse, HttpError } from '@/lib/server/httpErrors';
import { getProjectLeads, getProjectTeam } from '@/lib/server/profiles';
import { requireUser } from '@/lib/server/requestAuth';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    switch (searchParams.get('action')) {
      case 'leads':
        return NextResponse.json(await getProjectLeads());

      case 'team': {
        const uid = await requireUser(request);
        return NextResponse.json(await getProjectTeam(uid, searchParams.get('projectId')));
      }

      default:
        throw new HttpError(400, 'Unknown action');
    }
  } catch (error) {
    return errorResponse(error);
  }
}
