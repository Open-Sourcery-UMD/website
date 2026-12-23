import { GRADUATE_STUDENT, isGitHubUsername, MAX_TOPICS } from '@/data';
import { getGitHubAccount, getRepositoryMembershipMap, GitHubAccount } from '@/lib/githubApi';
import { createHash } from 'crypto';
import { DocumentData } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from './firebaseAdmin';
import { HttpError } from './httpErrors';

const GITHUB_ORG = process.env.NEXT_PUBLIC_GITHUB_ORG || 'Open-Sourcery-UMD';

const NAME_MAX = 50;
const DISCORD_USERNAME_MAX = 100;
// Far more than the forms offer; only here so a profile can't be made huge
const LIST_MAX = 100;

export interface ProfileFields {
  firstName: string;
  lastName: string;
  gitHubUsername: string;
  discordUsername: string;
  graduationYear: string;
  technologiesExperiencedWith: string[];
  preferredTopics: string[];
}

function readText(value: unknown, label: string, max: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new HttpError(400, `${label} is required.`);
  if (text.length > max) throw new HttpError(400, `${label} is too long.`);
  return text;
}

function readChoices(value: unknown, label: string, max: number): string[] {
  const choices = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.length <= 60)
    : [];
  if (choices.length === 0) throw new HttpError(400, `Select at least one ${label}.`);
  if (choices.length > max) throw new HttpError(400, `Select at most ${max} of those.`);
  return choices;
}

function readProfile(input: unknown): ProfileFields {
  const fields = (input ?? {}) as Record<string, unknown>;

  const graduationYear = readText(fields.graduationYear, 'Graduation year', 20);
  if (graduationYear !== GRADUATE_STUDENT && !/^\d{4}$/.test(graduationYear)) {
    throw new HttpError(400, 'Please select a graduation year.');
  }

  return {
    firstName: readText(fields.firstName, 'First name', NAME_MAX),
    lastName: readText(fields.lastName, 'Last name', NAME_MAX),
    gitHubUsername: readText(fields.gitHubUsername, 'GitHub username', NAME_MAX),
    discordUsername: readText(fields.discordUsername, 'Discord username', DISCORD_USERNAME_MAX),
    graduationYear,
    technologiesExperiencedWith: readChoices(
      fields.technologiesExperiencedWith,
      'technology',
      LIST_MAX
    ),
    preferredTopics: readChoices(fields.preferredTopics, 'topic', MAX_TOPICS),
  };
}

function normalizeLogin(login: unknown): string {
  return typeof login === 'string' ? login.trim().toLowerCase() : '';
}

/** The other accounts whose profile carries this GitHub username */
export async function otherAccountsWithLogin(uid: string, login: string): Promise<string[]> {
  // Usernames are stored as typed, so they can't be matched in the query
  const users = await adminDb().collection('users').select('gitHubUsername').get();
  return users.docs
    .filter(
      (doc) => doc.id !== uid && normalizeLogin(doc.data().gitHubUsername) === normalizeLogin(login)
    )
    .map((doc) => doc.id);
}

/** Whether a GitHub account already has access to any project's repository */
async function isOnAProject(login: string): Promise<boolean> {
  const projects = await adminDb().collection('projects').select('repositoryName').get();
  const { membership, failed } = await getRepositoryMembershipMap(
    GITHUB_ORG,
    projects.docs.map((doc) => doc.data().repositoryName).filter(Boolean),
    // Someone who joined a moment ago has a place to lose too
    { fresh: true }
  );

  const target = normalizeLogin(login);
  const found = Object.values(membership).some((members) =>
    [...members.collaborators, ...members.pendingInvitees].some(
      (member) => normalizeLogin(member) === target
    )
  );
  if (!found && failed.length > 0) {
    throw new HttpError(503, "We couldn't check that with GitHub. Please try again in a moment.");
  }
  return found;
}

/** Goes in a public GitHub bio, so it needn't be secret */
function ownershipCode(uid: string, login: string): string {
  const digest = createHash('sha256')
    .update(`${uid}:${normalizeLogin(login)}`)
    .digest('hex');
  return `open-sourcery-${digest.slice(0, 10)}`;
}

/** A username that's on another account or a project needs proof: a code in its GitHub bio */
async function claimGitHubUsername(
  uid: string,
  username: string
): Promise<{ account: GitHubAccount; displaced: string[] }> {
  if (!isGitHubUsername(username)) {
    throw new HttpError(
      400,
      "That isn't a valid GitHub username. Enter just the username, not a link."
    );
  }

  let account: GitHubAccount | null;
  try {
    account = await getGitHubAccount(username);
  } catch (error) {
    console.error('GitHub username lookup failed:', error);
    throw new HttpError(503, "We couldn't check that with GitHub. Please try again in a moment.");
  }
  if (!account) {
    throw new HttpError(400, 'GitHub user not found. Please check your username.');
  }

  const displaced = await otherAccountsWithLogin(uid, account.login);
  const contested = displaced.length > 0 || (await isOnAProject(account.login));
  const code = ownershipCode(uid, account.login);

  if (contested && !account.bio.includes(code)) {
    throw new HttpError(
      409,
      `@${account.login} is already ${displaced.length > 0 ? 'used by another account' : 'on a project'}. ` +
        `If it's yours, add "${code}" to your GitHub bio and try again. You can remove it afterwards.`
    );
  }

  return { account, displaced };
}

/** Creates or updates, so a cut-short sign-up can be retried */
export async function saveProfile(uid: string, input: unknown): Promise<ProfileFields> {
  const fields = readProfile(input);
  const ref = adminDb().collection('users').doc(uid);
  const existing = (await ref.get()).data();

  let displaced: string[] = [];
  if (normalizeLogin(existing?.gitHubUsername) !== normalizeLogin(fields.gitHubUsername)) {
    const claim = await claimGitHubUsername(uid, fields.gitHubUsername);
    fields.gitHubUsername = claim.account.login;
    displaced = claim.displaced;
  }

  const batch = adminDb().batch();
  for (const other of displaced) {
    batch.update(adminDb().collection('users').doc(other), { gitHubUsername: '' });
  }

  const profile: DocumentData = { ...fields };
  if (!existing) {
    profile.email = (await adminAuth().getUser(uid)).email ?? '';
    profile.eventsAttended = [];
  }
  batch.set(ref, profile, { merge: true });
  await batch.commit();

  return fields;
}

export async function changeUnverifiedEmail(uid: string, input: unknown): Promise<string> {
  const email = readText(input, 'Email', 100);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Please enter a valid email address.');
  }

  const auth = adminAuth();
  if ((await auth.getUser(uid)).emailVerified) {
    throw new HttpError(409, 'Your email address is already verified.');
  }

  try {
    await auth.updateUser(uid, { email, emailVerified: false });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'auth/email-already-exists') {
      throw new HttpError(409, 'Email is already in use. Please use a different email.');
    }
    if (code === 'auth/invalid-email') {
      throw new HttpError(400, 'Please enter a valid email address.');
    }
    throw error;
  }

  const ref = adminDb().collection('users').doc(uid);
  if ((await ref.get()).exists) await ref.update({ email });
  return email;
}
