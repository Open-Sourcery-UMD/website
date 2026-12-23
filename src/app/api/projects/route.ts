import { errorResponse, HttpError } from '@/lib/server/httpErrors';
import {
  joinProject,
  leaveProject,
  proposeProject,
  requireAvailableProjectName,
  transferProjectLeadership,
  updateProjectDetails,
  withdrawProposal,
} from '@/lib/server/memberActions';
import { requireUser } from '@/lib/server/requestAuth';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    const uid = await requireUser(request);
    const body = await request.json().catch(() => ({}));
    const { action, projectId } = body ?? {};

    switch (action) {
      // Also reports how GitHub and Discord went, so the page can say so
      case 'join':
        return NextResponse.json(await joinProject(uid, projectId));

      case 'leave':
        await leaveProject(uid, projectId, body?.archive === true);
        break;

      case 'propose':
        await proposeProject(uid, body?.proposal);
        break;

      // Lets the form catch a taken name on the page it's typed on
      case 'checkName':
        await requireAvailableProjectName(body?.name);
        break;

      case 'withdrawProposal':
        await withdrawProposal(uid, projectId);
        break;

      case 'transferLeadership':
        await transferProjectLeadership(uid, projectId, body?.newLeadUid);
        break;

      case 'updateDetails':
        await updateProjectDetails(uid, projectId, body?.details);
        break;

      default:
        throw new HttpError(400, 'Unknown action');
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
