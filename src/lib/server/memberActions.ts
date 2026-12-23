/** The browser's checks are only for show: enforce every rule here */
import {
  CLUB_EMAIL,
  formatYearRange,
  getClassStanding,
  isGitHubUsername,
  leadCannotDeleteMessage,
  leadCannotLeaveMessage,
  MAX_TEAM_SIZE,
  MAX_TOPICS,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_DESCRIPTION_MIN,
  PROJECT_NAME_MAX,
  PROJECT_NAME_PATTERN,
  SITE_URL,
  TECHNOLOGIES,
  TOPICS,
  YEAR_LABELS,
} from '@/data';
import { DISCORD_INVITE_URL } from '@/lib/discordApi';
import { sendEmail } from '@/lib/emailService';
import {
  getRepositoryMembership,
  inviteUserToOrganization,
  inviteUserToRepository,
  isRepositoryNameTaken,
  removeUserFromRepository,
  RepositoryMembership,
} from '@/lib/githubApi';
import { DocumentData, Timestamp } from 'firebase-admin/firestore';
import { otherAccountsWithLogin } from './account';
import { addToProjectChannel, grantProjectRoles, removeFromProjectChannel } from './discordSync';
import { adminAuth, adminDb } from './firebaseAdmin';
import { HttpError } from './httpErrors';
import { notifyBoardOfProposal } from './proposalEmail';

const GITHUB_ORG = process.env.NEXT_PUBLIC_GITHUB_ORG || 'Open-Sourcery-UMD';
const ADMIN_EMAIL = `Open Sourcery <${CLUB_EMAIL}>`;

// Long enough to cover a join end to end; short enough that a lock left by a
// crashed request only blocks that user briefly
const JOIN_LOCK_TTL_MS = 60_000;

interface ProjectRecord {
  id: string;
  projectName: string;
  repositoryName: string;
  status?: string;
  pointOfContact?: string;
  maxTeamSize: number;
  currentTeamSize: number;
  yearRange?: [number, number];
}

function toProjectRecord(id: string, data: DocumentData): ProjectRecord {
  return {
    id,
    projectName: data.projectName || '',
    repositoryName: data.repositoryName || '',
    status: data.status,
    pointOfContact: data.pointOfContact,
    maxTeamSize: Number(data.maxTeamSize) || 0,
    currentTeamSize: Number(data.currentTeamSize) || 0,
    yearRange: data.yearRange,
  };
}

function normalizeLogin(login: string): string {
  return login.trim().toLowerCase();
}

function hasMember(members: RepositoryMembership, login: string): boolean {
  const target = normalizeLogin(login);
  return [...members.collaborators, ...members.pendingInvitees].some(
    (member) => normalizeLogin(member) === target
  );
}

async function getProject(projectId: unknown): Promise<ProjectRecord> {
  if (typeof projectId !== 'string' || !projectId) {
    throw new HttpError(400, 'projectId is required');
  }

  const snapshot = await adminDb().collection('projects').doc(projectId).get();
  if (!snapshot.exists) {
    throw new HttpError(404, 'Project not found');
  }

  return toProjectRecord(snapshot.id, snapshot.data()!);
}

async function getProfile(uid: string): Promise<DocumentData> {
  const snapshot = await adminDb().collection('users').doc(uid).get();
  if (!snapshot.exists) {
    throw new HttpError(404, 'Your profile could not be found');
  }
  return snapshot.data()!;
}

function requireGitHubUsername(profile: DocumentData): string {
  const login = (profile.gitHubUsername || '').trim();
  if (!login) {
    throw new HttpError(400, 'Add your GitHub username in Settings first');
  }
  if (!isGitHubUsername(login)) {
    throw new HttpError(400, "Your GitHub username isn't valid. Correct it in Settings first.");
  }
  return login;
}

/** Read from the account: the token's email_verified claim can lag behind */
async function requireVerifiedEmail(uid: string, toDo: string): Promise<void> {
  const { emailVerified } = await adminAuth().getUser(uid);
  if (!emailVerified) throw new HttpError(403, `Verify your email address before ${toDo}.`);
}

async function findPendingProposal(
  uid: string,
  exceptProjectId?: string
): Promise<ProjectRecord | null> {
  const snapshot = await adminDb().collection('projects').where('pointOfContact', '==', uid).get();

  const pending = snapshot.docs
    .map((doc) => toProjectRecord(doc.id, doc.data()))
    .find((project) => project.status === 'PROPOSED' && project.id !== exceptProjectId);

  return pending ?? null;
}

/** Throws if any repository can't be checked: "unknown" isn't "not a member" */
async function getMembershipSnapshot(): Promise<{
  projects: ProjectRecord[];
  membershipOf: (project: ProjectRecord) => RepositoryMembership;
}> {
  const snapshot = await adminDb().collection('projects').get();
  const projects = snapshot.docs
    .map((doc) => toProjectRecord(doc.id, doc.data()))
    .filter((project) => project.repositoryName);

  const results = await Promise.allSettled(
    projects.map((project) =>
      getRepositoryMembership(GITHUB_ORG, project.repositoryName, { fresh: true })
    )
  );

  const membership = new Map<string, RepositoryMembership>();
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(
        `Couldn't read membership of ${projects[index].repositoryName}:`,
        result.reason
      );
      throw new HttpError(
        503,
        "We couldn't verify your current project membership with GitHub. Please try again in a moment."
      );
    }
    membership.set(projects[index].id, result.value);
  });

  return {
    projects,
    membershipOf: (project) =>
      membership.get(project.id) ?? { collaborators: [], pendingInvitees: [] },
  };
}

/** Stops two tabs both passing the "not on a project" check */
async function withJoinLock<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  const lockRef = adminDb().collection('joinLocks').doc(uid);

  await adminDb().runTransaction(async (transaction) => {
    const lock = await transaction.get(lockRef);
    const acquiredAt: number | undefined = lock.data()?.acquiredAt?.toMillis?.();

    if (acquiredAt && Date.now() - acquiredAt < JOIN_LOCK_TTL_MS) {
      throw new HttpError(
        409,
        'You already have a request in progress. Please try again in a moment.'
      );
    }

    transaction.set(lockRef, { acquiredAt: Timestamp.now() });
  });

  try {
    return await fn();
  } finally {
    await lockRef
      .delete()
      .catch((error) => console.error(`Failed to release join lock for ${uid}:`, error));
  }
}

/** Best-effort: a stale count isn't worth failing the request */
async function storeTeamSize(project: ProjectRecord, size: number): Promise<void> {
  try {
    await adminDb().collection('projects').doc(project.id).update({ currentTeamSize: size });
  } catch (error) {
    console.error(`Error storing team size for ${project.projectName}:`, error);
  }
}

/** Re-reads the member count from GitHub and stores it */
async function refreshTeamSize(project: ProjectRecord): Promise<void> {
  try {
    const { collaborators, pendingInvitees } = await getRepositoryMembership(
      GITHUB_ORG,
      project.repositoryName,
      { fresh: true }
    );
    await storeTeamSize(project, collaborators.length + pendingInvitees.length);
  } catch (error) {
    console.error(`Error refreshing team size for ${project.projectName}:`, error);
  }
}

async function notifyLeadOfJoin(
  project: ProjectRecord,
  profile: DocumentData,
  login: string,
  invited: boolean
): Promise<void> {
  try {
    if (!project.pointOfContact) return;

    const lead = await adminDb().collection('users').doc(project.pointOfContact).get();
    const leadEmail = lead.data()?.email;
    if (!leadEmail) {
      console.warn(`No lead email for project ${project.projectName}; skipping join notification`);
      return;
    }

    const developerName = [profile.firstName, profile.lastName].filter(Boolean).join(' ') || login;
    const greeting = lead.data()?.firstName ? `Hey ${lead.data()!.firstName},` : 'Hey,';

    await sendEmail(
      [leadEmail],
      `[${project.projectName}] New Developer Joined: ${developerName}`,
      `${greeting}\n\n` +
        `${developerName} has joined '${project.projectName}' as a Developer!\n\n` +
        `  Discord: ${profile.discordUsername || 'not set yet'}\n` +
        `  GitHub:  ${login}\n\n` +
        (invited
          ? `They've been sent an invitation to the ${project.repositoryName} repository, `
          : `They have access to the ${project.repositoryName} repository, `) +
        `and they'll get their Developer role and channel access automatically.\n\n` +
        `Tips for what to do next:\n\n` +
        `1. Give them a "good first issue" soon - something small and real, ` +
        `so they can land a pull request early.\n` +
        `2. Say hello in your project's Discord channel, and tell them directly ` +
        `about any task you assign.\n` +
        `3. Pair them with someone on the team, and let them know when your next ` +
        `meeting or Hack Session meet-up is.\n\n` +
        `More on onboarding: ${SITE_URL}/guides/lead-developer\n\n` +
        `Best regards,\nOpen Sourcery`
    );
  } catch (error) {
    // A failed notification shouldn't undo or fail the join
    console.error('Error sending lead developer notification email:', error);
  }
}

async function bestEffortDiscord(label: string, update: () => Promise<void>): Promise<void> {
  try {
    await update();
  } catch (error) {
    console.error(`Discord ${label} failed:`, error);
  }
}

/** How the Discord side of a join went, for the page to act on */
export interface JoinDiscordStatus {
  /** In the project channel; false if not found in the server; null if unknown */
  addedToChannel: boolean | null;
  inviteUrl: string;
}

export interface JoinResult {
  /** False when GitHub gave them access outright, as it does for org members */
  invited: boolean;
  discord: JoinDiscordStatus;
}

/** Refuses someone whose class standing is outside the project's year range */
function requireYearMatch(project: ProjectRecord, profile: DocumentData): void {
  if (!project.yearRange) return;

  const standing = getClassStanding(profile.graduationYear || null);
  if (standing === null) {
    throw new HttpError(400, 'Set your graduation year in Settings first.');
  }

  const [min, max] = project.yearRange;
  if (standing < min || standing > max) {
    throw new HttpError(
      409,
      `This project's year range is "${formatYearRange(min, max)}", which doesn't include yours.`
    );
  }
}

export async function joinProject(uid: string, projectId: unknown): Promise<JoinResult> {
  const [profile, project] = await Promise.all([
    getProfile(uid),
    getProject(projectId),
    requireVerifiedEmail(uid, 'joining a project'),
  ]);

  const login = requireGitHubUsername(profile);

  if (project.status === 'ARCHIVED') {
    throw new HttpError(409, 'This project is no longer accepting new members.');
  }
  requireYearMatch(project, profile);

  const { teamSize, invited } = await withJoinLock(uid, async () => {
    // Independent reads, so they run together. Joining your own proposed
    // project (once its repo exists) is fine.
    const [pendingProposal, { projects, membershipOf }] = await Promise.all([
      findPendingProposal(uid, project.id),
      getMembershipSnapshot(),
    ]);
    if (pendingProposal) {
      throw new HttpError(
        409,
        `Your proposal "${pendingProposal.projectName}" is awaiting review. ` +
          `Withdraw it in Settings if you'd rather join an existing project.`
      );
    }

    const currentProjects = projects.filter((candidate) =>
      hasMember(membershipOf(candidate), login)
    );

    if (currentProjects.some((current) => current.id === project.id)) {
      throw new HttpError(409, "You're already on this project.");
    }
    if (currentProjects.length > 0) {
      // An unanswered invitation holds them to that project until they
      // respond - otherwise they could collect invitations to several teams
      const target = normalizeLogin(login);
      const invitedOnly = currentProjects.every(
        (current) =>
          !membershipOf(current).collaborators.some((member) => normalizeLogin(member) === target)
      );
      if (invitedOnly) {
        throw new HttpError(
          409,
          `You have a pending invitation to "${currentProjects[0].projectName}". Accept or ` +
            `decline it on GitHub before joining another project.`
        );
      }
      throw new HttpError(
        409,
        "You're already on a project. Leave it from Settings before joining another."
      );
    }

    // Pending invitations hold a spot just like accepted ones
    const members = membershipOf(project);
    const currentSize = members.collaborators.length + members.pendingInvitees.length;
    if (currentSize >= project.maxTeamSize) {
      throw new HttpError(409, 'This project is at its maximum team size.');
    }

    const outcome = await inviteUserToRepository(login, GITHUB_ORG, project.repositoryName);
    // The membership was read fresh just above and they weren't on it, so
    // this adds exactly one - no need to ask GitHub again
    return { teamSize: currentSize + 1, invited: outcome === 'invited' };
  });

  let addedToChannel: boolean | null = null;
  await Promise.all([
    storeTeamSize(project, teamSize),
    notifyLeadOfJoin(project, profile, login, invited),
    bestEffortDiscord('channel add', async () => {
      addedToChannel = await addToProjectChannel(project.id, profile.discordUsername);
    }),
    bestEffortDiscord('role grant', () => grantProjectRoles(profile.discordUsername, false)),
  ]);

  return { invited, discord: { addedToChannel, inviteUrl: DISCORD_INVITE_URL } };
}

/** `archive` confirms a lone lead agreed to the project being archived */
export async function leaveProject(
  uid: string,
  projectId: unknown,
  archive: boolean
): Promise<void> {
  const [profile, project] = await Promise.all([
    getProfile(uid),
    getProject(projectId),
    requireVerifiedEmail(uid, 'leaving a project'),
  ]);

  const login = requireGitHubUsername(profile);

  if (project.pointOfContact === uid && project.status !== 'ARCHIVED') {
    if (!(await isAloneOnProject(project, login))) {
      throw new HttpError(409, leadCannotLeaveMessage(project.projectName));
    }
    if (!archive) {
      throw new HttpError(
        409,
        "You're the only one left on this project, so leaving will archive it. Refresh the page and try again."
      );
    }
    await archiveProject(project, profile);
  }

  await removeUserFromRepository(login, GITHUB_ORG, project.repositoryName);
  await Promise.all([
    refreshTeamSize(project),
    bestEffortDiscord('channel removal', () =>
      removeFromProjectChannel(project.id, profile.discordUsername)
    ),
  ]);
}

/** Whether nobody but this person has access to, or an invitation to, a project */
async function isAloneOnProject(project: ProjectRecord, login: string): Promise<boolean> {
  const members = await getRepositoryMembership(GITHUB_ORG, project.repositoryName, {
    fresh: true,
  });
  return [...members.collaborators, ...members.pendingInvitees].every(
    (member) => normalizeLogin(member) === normalizeLogin(login)
  );
}

/** Winds up a project whose lead is leaving with nobody to take over */
async function archiveProject(project: ProjectRecord, lead: DocumentData): Promise<void> {
  await adminDb().collection('projects').doc(project.id).update({
    status: 'ARCHIVED',
    // The daily job emails the team of an archived project; there isn't one
    archiveNotificationSent: true,
  });

  try {
    await sendEmail(
      [ADMIN_EMAIL],
      `[ARCHIVED] Project archived: ${project.projectName}`,
      `Dear Open Sourcery Team,\n\n` +
        `${lead.firstName} ${lead.lastName} (${lead.email}) was the only person on ` +
        `'${project.projectName}' and has left it, so it has been archived. If someone else ` +
        `should take it over, its repository (${project.repositoryName}) is still there.\n\n` +
        `- Open Sourcery Website`
    );
  } catch (error) {
    console.error('Error notifying the board of an archived project:', error);
  }
}

/** The lead-editable fields, as they arrive from the browser */
interface ProjectDetails {
  technologiesRequired: string[];
  technologiesUsed: string[];
  yearRange: [number, number];
  maxTeamSize: number;
}

const ALL_TECHNOLOGIES = TECHNOLOGIES.flatMap((group) => group.technologies);
const ALL_TOPICS = TOPICS.flatMap((group) => group.topics);

/** The entries of a list that are among the choices the forms offer */
function chosen(value: unknown, choices: string[]): string[] {
  const picked = Array.isArray(value) ? value : [];
  return choices.filter((choice) => picked.includes(choice));
}

function readDetails(input: unknown): ProjectDetails {
  const details = (input ?? {}) as Record<string, unknown>;

  const technologiesUsed = chosen(details.technologiesUsed, ALL_TECHNOLOGIES);
  if (technologiesUsed.length === 0) {
    throw new HttpError(400, 'Select at least one technology.');
  }

  const range = Array.isArray(details.yearRange) ? details.yearRange : [];
  const [yearMin, yearMax] = [Number(range[0]), Number(range[1])];
  const inRange = (year: number) =>
    Number.isInteger(year) && year >= 0 && year < YEAR_LABELS.length;
  if (!inRange(yearMin) || !inRange(yearMax) || yearMin > yearMax) {
    throw new HttpError(400, "That year range isn't valid.");
  }

  const maxTeamSize = Number(details.maxTeamSize);
  if (!Number.isInteger(maxTeamSize) || maxTeamSize < 1) {
    throw new HttpError(400, 'Team size must be a whole number.');
  }

  return {
    // Something the project doesn't use can't be a requirement
    technologiesRequired: chosen(details.technologiesRequired, technologiesUsed),
    technologiesUsed,
    yearRange: [yearMin, yearMax],
    maxTeamSize,
  };
}

export async function updateProjectDetails(
  uid: string,
  projectId: unknown,
  input: unknown
): Promise<void> {
  const project = await getProject(projectId);
  if (project.pointOfContact !== uid) {
    throw new HttpError(403, 'Only the lead of this project can change its settings.');
  }

  const details = readDetails(input);

  // The live roster, since the page's copy may be minutes old. A GitHub
  // failure falls back to the stored count rather than blocking the edit.
  let floor = project.currentTeamSize;
  try {
    const members = await getRepositoryMembership(GITHUB_ORG, project.repositoryName, {
      fresh: true,
    });
    floor = members.collaborators.length + members.pendingInvitees.length;
  } catch (error) {
    console.error(`Couldn't read the roster of ${project.repositoryName}:`, error);
  }

  if (details.maxTeamSize > MAX_TEAM_SIZE) {
    throw new HttpError(409, `A project can have at most ${MAX_TEAM_SIZE} spots.`);
  }
  if (details.maxTeamSize < floor) {
    throw new HttpError(
      409,
      `${floor} ${floor === 1 ? 'person is' : 'people are'} already on the team, so you can't ` +
        `go below that.`
    );
  }

  await adminDb()
    .collection('projects')
    .doc(project.id)
    .update({ ...details });
}

/** The outgoing lead's role is left to the daily sync, which knows if they lead another */
export async function transferProjectLeadership(
  uid: string,
  projectId: unknown,
  newLeadUid: unknown
): Promise<void> {
  if (typeof newLeadUid !== 'string' || !newLeadUid) {
    throw new HttpError(400, 'newLeadUid is required');
  }

  const project = await getProject(projectId);
  if (project.pointOfContact !== uid) {
    throw new HttpError(403, 'Only the current lead can hand over a project.');
  }
  if (newLeadUid === uid) {
    throw new HttpError(409, 'You already lead this project.');
  }

  const newLead = await getProfile(newLeadUid);
  const login = (newLead.gitHubUsername || '').trim();
  if (!login) {
    throw new HttpError(409, 'The new lead needs a GitHub username on their profile first.');
  }

  // Read fresh: someone may have left since the page was opened
  const members = await getRepositoryMembership(GITHUB_ORG, project.repositoryName, {
    fresh: true,
  });
  const target = normalizeLogin(login);

  if (members.collaborators.some((member) => normalizeLogin(member) === target)) {
    await adminDb().collection('projects').doc(project.id).update({
      pointOfContact: newLeadUid,
    });
    await bestEffortDiscord('role grant', () => grantProjectRoles(newLead.discordUsername, true));
    return;
  }

  // An invitation not yet accepted isn't access: they couldn't merge anything
  if (members.pendingInvitees.some((member) => normalizeLogin(member) === target)) {
    throw new HttpError(409, 'The new lead has to accept their repository invitation first.');
  }

  throw new HttpError(409, 'The new lead has to be a member of the project.');
}

/** Must be unused: the daily job reads an existing repository as approval */
export async function requireAvailableProjectName(name: unknown): Promise<string> {
  if (
    typeof name !== 'string' ||
    name.length > PROJECT_NAME_MAX ||
    !PROJECT_NAME_PATTERN.test(name)
  ) {
    throw new HttpError(
      400,
      'Must be a valid GitHub repository name (lowercase letters, numbers, and hyphens only).'
    );
  }

  let taken: boolean;
  try {
    const [onGitHub, projects] = await Promise.all([
      isRepositoryNameTaken(name, GITHUB_ORG),
      adminDb().collection('projects').select('repositoryName').get(),
    ]);
    taken =
      onGitHub ||
      projects.docs.some((doc) => normalizeLogin(doc.data().repositoryName || '') === name);
  } catch (error) {
    console.error(`Couldn't check whether "${name}" is taken:`, error);
    throw new HttpError(
      503,
      "We couldn't check that name with GitHub. Please try again in a moment."
    );
  }

  if (taken) {
    throw new HttpError(409, `"${name}" is already taken. Please choose a different name.`);
  }
  return name;
}

/** Stores only the fields read here: scheduled jobs act on the others */
export async function proposeProject(uid: string, input: unknown): Promise<void> {
  const proposal = (input ?? {}) as Record<string, unknown>;

  const details = readDetails(proposal);
  if (details.maxTeamSize > MAX_TEAM_SIZE) {
    throw new HttpError(400, `A project can have at most ${MAX_TEAM_SIZE} spots.`);
  }

  const description = typeof proposal.description === 'string' ? proposal.description.trim() : '';
  if (description.length < PROJECT_DESCRIPTION_MIN) {
    throw new HttpError(400, `Description must be at least ${PROJECT_DESCRIPTION_MIN} characters.`);
  }
  if (description.length > PROJECT_DESCRIPTION_MAX) {
    throw new HttpError(400, `Description can be at most ${PROJECT_DESCRIPTION_MAX} characters.`);
  }

  const topics = chosen(proposal.topics, ALL_TOPICS);
  if (topics.length === 0 || topics.length > MAX_TOPICS) {
    throw new HttpError(400, `Select between 1 and ${MAX_TOPICS} topics.`);
  }

  const [profile] = await Promise.all([
    getProfile(uid),
    requireVerifiedEmail(uid, 'proposing a project'),
  ]);
  const login = requireGitHubUsername(profile);

  // The same lock as joining: each is a commitment to the one project someone
  // can be on, so the two mustn't slip past each other's checks
  const id = await withJoinLock(uid, async () => {
    const [name, pending, { projects, membershipOf }] = await Promise.all([
      requireAvailableProjectName(proposal.projectName),
      findPendingProposal(uid),
      getMembershipSnapshot(),
    ]);
    if (pending) {
      throw new HttpError(
        409,
        `Your proposal "${pending.projectName}" is already awaiting review.`
      );
    }
    if (projects.some((project) => hasMember(membershipOf(project), login))) {
      throw new HttpError(
        409,
        "You're already on a project. Leave it from Settings before proposing another."
      );
    }

    const ref = await adminDb()
      .collection('projects')
      .add({
        ...details,
        projectName: name,
        repositoryName: name,
        description,
        topics,
        pointOfContact: uid,
        createdAt: Timestamp.now(),
        currentTeamSize: 1, // The proposer
        status: 'PROPOSED',
        boardNotified: false,
      });
    return ref.id;
  });

  try {
    await notifyBoardOfProposal(id);
  } catch (error) {
    // The proposal is safely stored, and the daily job emails the board about
    // any they haven't been told of
    console.error('Error emailing the board about a proposal:', error);
  }
}

export async function withdrawProposal(uid: string, projectId: unknown): Promise<void> {
  const project = await getProject(projectId);

  if (project.pointOfContact !== uid) {
    throw new HttpError(403, 'Only the person who proposed this project can withdraw it.');
  }
  if (project.status !== 'PROPOSED') {
    throw new HttpError(409, "Only a proposal that's still awaiting review can be withdrawn.");
  }

  await adminDb().collection('projects').doc(project.id).delete();

  // The board was emailed when it was proposed - tell them to stop setting it up
  try {
    const profile = await getProfile(uid);
    const proposer =
      [profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'The proposer';

    await sendEmail(
      [ADMIN_EMAIL],
      `[WITHDRAWN] Project proposal withdrawn: ${project.projectName}`,
      `Dear Open Sourcery Team,\n\n` +
        `${proposer} (${profile.email || 'no email'}) has withdrawn their proposal for ` +
        `'${project.projectName}'. No further action is needed; if you had started ` +
        `setting it up (e.g. creating the ${project.repositoryName} repository), you can stop.\n\n` +
        `- Open Sourcery Website`
    );
  } catch (error) {
    console.error('Error notifying the board of a withdrawn proposal:', error);
  }
}

export async function inviteSelfToOrganization(uid: string): Promise<void> {
  const profile = await getProfile(uid);
  await inviteUserToOrganization(requireGitHubUsername(profile), GITHUB_ORG);
}

/** Safe to retry if a step fails partway */
export async function deleteAccount(uid: string): Promise<void> {
  const db = adminDb();
  const [profileSnapshot, ledSnapshot] = await Promise.all([
    db.collection('users').doc(uid).get(),
    db.collection('projects').where('pointOfContact', '==', uid).get(),
  ]);
  const profile = profileSnapshot.data() ?? {};
  const led = ledSnapshot.docs.map((doc) => toProjectRecord(doc.id, doc.data()));

  const login = (profile.gitHubUsername || '').trim();

  // A team can't be left without its lead, but a project with nobody else on
  // it can end with them. All of them are checked before any is archived.
  const leading = led.filter(
    (project) => project.status !== 'PROPOSED' && project.status !== 'ARCHIVED'
  );
  for (const project of leading) {
    if (!(await isAloneOnProject(project, login))) {
      throw new HttpError(409, leadCannotDeleteMessage(project.projectName));
    }
  }
  await Promise.all(leading.map((project) => archiveProject(project, profile)));

  // Someone with a second account under the same GitHub username keeps their
  // place through that one; deleting this one mustn't cost them it
  if (login && (await otherAccountsWithLogin(uid, login)).length === 0) {
    // Fresh from GitHub, and throws if any repository can't be checked, so
    // an account is never deleted while it might still hold access somewhere
    const { projects, membershipOf } = await getMembershipSnapshot();
    const current = projects.filter((project) => hasMember(membershipOf(project), login));

    await Promise.all(
      current.map((project) => removeUserFromRepository(login, GITHUB_ORG, project.repositoryName))
    );
    await Promise.all([
      ...current.map(refreshTeamSize),
      ...current.map((project) =>
        bestEffortDiscord('channel removal', () =>
          removeFromProjectChannel(project.id, profile.discordUsername)
        )
      ),
    ]);
  }

  // Needs the profile for the board's email, so it runs before the delete
  await Promise.all(
    led
      .filter((project) => project.status === 'PROPOSED')
      .map((project) => withdrawProposal(uid, project.id))
  );

  await Promise.all([
    db.collection('users').doc(uid).delete(),
    db.collection('joinLocks').doc(uid).delete(),
  ]);
  await adminAuth().deleteUser(uid);
}
