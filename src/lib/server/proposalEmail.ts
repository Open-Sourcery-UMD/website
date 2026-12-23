/** Imports are relative because tsx runs this too */
import { DocumentData } from "firebase-admin/firestore";
import { CLUB_EMAIL, CLUB_TIME_ZONE, formatYearRange } from "../../data";
import { sendEmail } from "../emailService";
import { adminDb } from "./firebaseAdmin";

export async function notifyBoardOfProposal(projectId: string): Promise<void> {
  const ref = adminDb().collection("projects").doc(projectId);
  const project = (await ref.get()).data();
  if (!project) return;

  const profile: DocumentData =
    (await adminDb().collection("users").doc(project.pointOfContact).get()).data() ?? {};
  const submitted = project.createdAt
    .toDate()
    .toLocaleString("en-US", { timeZone: CLUB_TIME_ZONE });

  await sendEmail(
    [`Open Sourcery <${CLUB_EMAIL}>`],
    `[ACTION REQUIRED] A new project proposal has been submitted: ${project.projectName}`,
    `Dear Open Sourcery Team,\n\n` +
      `The following project proposal was submitted via the Open Sourcery Website on ${submitted} ` +
      `by ${profile.firstName} ${profile.lastName} (${profile.email}):\n\n` +
      `Project Name: ${project.projectName}\n` +
      `Description: ${project.description}\n` +
      `Year Range: ${formatYearRange(project.yearRange[0], project.yearRange[1])}\n` +
      `Technologies Used: ${project.technologiesUsed.join(", ")}\n` +
      `Technologies Required: ${project.technologiesRequired.join(", ") || "None"}\n` +
      `Topics: ${project.topics.join(", ")}\n` +
      `Max. Team Size: ${project.maxTeamSize}\n\n` +
      `If this project seems reasonable, please complete the following steps:\n` +
      `  1. Create a GitHub repository under the UMD Open Sourcery GitHub organization with the ` +
      `provided project name, description, and topics, and the Apache-2.0 license. Make sure to do ` +
      `this from the ${CLUB_EMAIL} GitHub account.\n` +
      `  2. Grant @${profile.gitHubUsername} admin access to their new repository.\n` +
      `  3. Email ${profile.email} to schedule an onboarding meeting.\n\n` +
      `Happy hacking!`
  );

  await ref.update({ boardNotified: true });
}
