import { db } from "./lib/firebase-admin";
import { sendEmail } from "../src/lib/emailService";
import { launchProjectOnDiscord } from "../src/lib/server/discordSync";
import { notifyBoardOfProposal } from "../src/lib/server/proposalEmail";
import { followRepositoryRenames } from "../src/lib/server/repositoryNames";
import {
  getOrganizationRepositories,
  getOrganizationRepositoryDescriptions,
  getRepositoryMembership,
} from "../src/lib/githubApi";

const GITHUB_ORG = process.env.NEXT_PUBLIC_GITHUB_ORG || "Open-Sourcery-UMD";

async function notifyArchivedProjects(): Promise<number> {
  const archivedSnapshot = await db
    .collection("projects")
    .where("status", "==", "ARCHIVED")
    .get();

  const pendingProjects = archivedSnapshot.docs.filter(
    (projectDoc) => !projectDoc.data().archiveNotificationSent
  );
  if (pendingProjects.length === 0) return 0;

  // Developers on a project are whoever has access to its repository, matched
  // back to accounts by GitHub username (stored as typed, so compare lowercased)
  const usersSnapshot = await db.collection("users").get();

  let notified = 0;

  for (const projectDoc of pendingProjects) {
    const project = projectDoc.data();

    let members;
    try {
      members = await getRepositoryMembership(GITHUB_ORG, project.repositoryName);
    } catch (error) {
      // Leave it unflagged so the next run tries this team again
      console.error(
        `Couldn't read members of archived project "${project.projectName}"; will retry next run`,
        error
      );
      continue;
    }

    const memberLogins = new Set(
      [...members.collaborators, ...members.pendingInvitees].map((login) =>
        login.toLowerCase()
      )
    );

    const memberDocs = usersSnapshot.docs.filter((userDoc) =>
      memberLogins.has((userDoc.data().gitHubUsername || "").trim().toLowerCase())
    );

    let failed = 0;
    let sent = 0;
    for (const memberDoc of memberDocs) {
      const memberData = memberDoc.data();
      if (!memberData.email) continue;

      console.log(
        `Project "${project.projectName}" was archived. Emailing ${memberData.email}`
      );
      try {
        await sendEmail(
          [memberData.email],
          `Project "${project.projectName}" Has Been Archived`,
          `Hi ${memberData.firstName},\n\n` +
            `The project "${project.projectName}" has been archived and is no longer ` +
            `an active Open Sourcery project. Thank you for the work you put into it!\n\n` +
            `You're welcome to leave the project from your settings page and join a new ` +
            `team whenever you're ready; head to Our Projects on the website to see ` +
            `which teams are looking for developers.\n\n` +
            `- Open Sourcery`
        );
        sent++;
      } catch (error) {
        console.error(`Couldn't email ${memberDoc.id} about "${project.projectName}":`, error);
        failed++;
      }
    }
    notified += sent;

    // Nothing got through, so the email service is probably down: try the
    // team again next run. If only some failed, don't email the rest twice.
    if (failed > 0 && sent === 0) continue;

    await db.collection("projects").doc(projectDoc.id).update({
      archiveNotificationSent: true,
    });
  }

  return notified;
}

async function notifyBoardOfMissedProposals(): Promise<number> {
  const proposals = await db.collection("projects").where("status", "==", "PROPOSED").get();
  // Proposals from before this was tracked have no flag, and were sent then
  const missed = proposals.docs.filter((doc) => doc.data().boardNotified === false);

  let notified = 0;
  for (const proposal of missed) {
    try {
      await notifyBoardOfProposal(proposal.id);
      notified++;
    } catch (error) {
      console.error(`Couldn't email the board about "${proposal.data().projectName}":`, error);
    }
  }
  return notified;
}

/** The lead's email is separate, so a failed send doesn't hold the project up */
async function activateProposedProjects(): Promise<number> {
  const [proposedSnapshot, orgRepos] = await Promise.all([
    db.collection("projects").where("status", "==", "PROPOSED").get(),
    getOrganizationRepositories(GITHUB_ORG),
  ]);

  if (proposedSnapshot.empty) {
    console.log("No PROPOSED projects found.");
    return 0;
  }

  // Names are compared without case, since the board may not have typed the
  // repository's exactly as it was proposed
  const reposByName = new Map(orgRepos.map((name) => [name.toLowerCase(), name]));

  let updated = 0;

  for (const projectDoc of proposedSnapshot.docs) {
    const project = projectDoc.data();

    // Check if repo now exists in the org
    const repoName = reposByName.get(String(project.repositoryName || "").toLowerCase());
    if (!repoName) continue;

    console.log(`Project "${project.projectName}" now has a repo; activating it.`);
    await projectDoc.ref.update({
      status: "IN_PROGRESS",
      repositoryName: repoName,
      activationEmailPending: true,
    });

    // Best-effort: the daily Discord sync creates a missing channel
    try {
      await launchProjectOnDiscord(projectDoc.id);
    } catch (error) {
      console.error(`Couldn't announce "${project.projectName}" on Discord:`, error);
    }

    updated++;
  }

  return updated;
}

async function emailActivatedLeads(): Promise<number> {
  const pending = await db.collection("projects").where("activationEmailPending", "==", true).get();

  let emailed = 0;
  for (const projectDoc of pending.docs) {
    const project = projectDoc.data();

    try {
      const lead = (await db.collection("users").doc(project.pointOfContact).get()).data();
      if (lead?.email) {
        await sendEmail(
          [lead.email],
          `Your Project "${project.projectName}" is Now Active!`,
          `Hi ${lead.firstName},\n\n` +
            `Great news! Your proposed project "${project.projectName}" now has a GitHub repository ` +
            `in the ${GITHUB_ORG} organization.\n\n` +
            `Your project status has been updated to IN_PROGRESS. ` +
            `You can find your repository at: https://github.com/${GITHUB_ORG}/${project.repositoryName}\n\n` +
            `Happy coding!\n- Open Sourcery`
        );
        emailed++;
      } else {
        console.warn(`No email address for the lead of ${project.projectName}`);
      }
      await projectDoc.ref.update({ activationEmailPending: false });
    } catch (error) {
      console.error(`Couldn't email the lead of "${project.projectName}"; will retry next run`, error);
    }
  }
  return emailed;
}

/** Kept apart from the proposal's description, which shows if the repository's is cleared */
async function syncRepositoryDescriptions(): Promise<number> {
  const [projects, descriptions] = await Promise.all([
    db.collection("projects").get(),
    getOrganizationRepositoryDescriptions(GITHUB_ORG),
  ]);

  const changed = projects.docs.flatMap((projectDoc) => {
    const project = projectDoc.data();
    const repoName = (project.repositoryName || "").trim();
    if (!repoName) return [];

    // Absent from the map means the repository says nothing about itself
    const fromGitHub = descriptions.get(repoName.toLowerCase()) ?? null;
    if ((project.repositoryDescription ?? null) === fromGitHub) return [];

    return [{ ref: projectDoc.ref, repositoryDescription: fromGitHub }];
  });

  // One write apiece, together, rather than a round trip per project in turn
  await Promise.all(
    changed.map(({ ref, repositoryDescription }) => ref.update({ repositoryDescription }))
  );

  return changed.length;
}

/** Catches collaborators changed directly on GitHub */
async function refreshTeamSizes(): Promise<number> {
  const projects = await db.collection("projects").get();

  const updates = await Promise.all(
    projects.docs.map(async (projectDoc) => {
      const project = projectDoc.data();
      const repoName = (project.repositoryName || "").trim();
      if (!repoName || project.status === "ARCHIVED") return null;

      let size: number;
      try {
        const members = await getRepositoryMembership(GITHUB_ORG, repoName, { fresh: true });
        size = members.collaborators.length + members.pendingInvitees.length;
      } catch {
        // A proposal has no repository yet, so there's nothing to count
        return null;
      }

      if (size === Number(project.currentTeamSize)) return null;
      console.log(
        `${repoName}: team size ${project.currentTeamSize ?? "unset"} -> ${size}`
      );
      return { ref: projectDoc.ref, size };
    })
  );

  const changed = updates.filter((update) => update !== null);
  await Promise.all(changed.map(({ ref, size }) => ref.update({ currentTeamSize: size })));

  return changed.length;
}

/** Runs one job, so that its failing doesn't stop the others */
async function attempt(label: string, job: () => Promise<number>): Promise<number> {
  try {
    return await job();
  } catch (error) {
    console.error(`${label} failed:`, error);
    // Still reported as a failed run once everything else has had its turn
    process.exitCode = 1;
    return 0;
  }
}

async function main() {
  // First, because everything after it looks projects up by repository name
  const renamed = await attempt("Following renames", async () => {
    const names = await followRepositoryRenames();
    for (const [from, to] of names) console.log(`Repository renamed: ${from} -> ${to}`);
    return names.size;
  });

  // The jobs touch different fields, so they run side by side
  const [archiveNotifications, proposals, updated, described, resized] = await Promise.all([
    attempt("Archive notifications", notifyArchivedProjects),
    attempt("Proposal notifications", notifyBoardOfMissedProposals),
    attempt("Activating proposals", activateProposedProjects),
    attempt("Syncing descriptions", syncRepositoryDescriptions),
    attempt("Refreshing team sizes", refreshTeamSizes),
  ]);
  const emailed = await attempt("Activation emails", emailActivatedLeads);

  console.log(`${renamed} renamed repository name(s) updated.`);
  console.log(`${archiveNotifications} developer(s) notified about archived projects.`);
  console.log(`${proposals} proposal(s) the board hadn't been emailed about.`);
  console.log(`${described} project description(s) updated from GitHub.`);
  console.log(`${resized} project team size(s) corrected.`);
  console.log(
    `Project status update script complete. ${updated} project(s) updated to IN_PROGRESS, ` +
      `${emailed} lead(s) emailed.`
  );
}

main().catch((err) => {
  console.error("Script failed:", err);
  process.exit(1);
});
