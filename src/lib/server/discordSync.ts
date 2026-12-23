// Channel access is only removed when someone leaves, and roles only by the daily
// sync. Imports are relative because tsx runs this too.
import { FieldValue } from 'firebase-admin/firestore';
import {
  addRole,
  channelNameFor,
  createPrivateProjectChannel,
  DISCORD_INVITE_URL,
  DiscordMember,
  DiscordSetup,
  findMemberByUsername,
  getChannel,
  getDiscordSetup,
  grantChannelAccess,
  isDiscordConfigured,
  normalizeDiscordUsername,
  revokeChannelAccess,
  sendMessage,
} from '../discordApi';
import { sendEmail } from '../emailService';
import { adminDb } from './firebaseAdmin';

// Don't email the same person an invite more than once a day
const INVITE_EMAIL_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface ChannelProject {
  id: string;
  projectName: string;
  repositoryName: string;
  discordChannelId?: string;
  discordMemberIds?: string[];
}

export async function ensureProjectChannel(
  project: ChannelProject,
  setup: DiscordSetup,
  leadDiscordId: string | null
): Promise<{ channelId: string; memberIdsWithAccess: Set<string>; created: boolean }> {
  const memberOverwrites = (overwrites: { id: string; type: number }[] = []) =>
    new Set(
      overwrites.filter((overwrite) => overwrite.type === 1).map((overwrite) => overwrite.id)
    );

  if (project.discordChannelId) {
    const channel = await getChannel(project.discordChannelId);
    if (channel) {
      return {
        channelId: channel.id,
        memberIdsWithAccess: memberOverwrites(channel.permission_overwrites),
        created: false,
      };
    }
  }

  // A channel someone already made by hand is adopted as it is
  const name = channelNameFor(project.repositoryName);
  const existing = setup.channels.find(
    (channel) =>
      channel.type === 0 &&
      channel.parent_id === setup.developmentCategoryId &&
      channel.name === name
  );

  const channel = existing ?? (await createPrivateProjectChannel(name, setup));
  if (!existing) setup.channels.push(channel);

  const update: Record<string, unknown> = { discordChannelId: channel.id };
  const memberIdsWithAccess = memberOverwrites(channel.permission_overwrites);

  // A brand-new channel starts with its lead in it
  if (!existing && leadDiscordId) {
    await grantChannelAccess(channel.id, leadDiscordId);
    memberIdsWithAccess.add(leadDiscordId);
    update.discordMemberIds = [leadDiscordId];
  }

  await adminDb().collection('projects').doc(project.id).update(update);
  return { channelId: channel.id, memberIdsWithAccess, created: !existing };
}

/** Only ever adds */
export async function syncProjectChannel(
  project: ChannelProject,
  setup: DiscordSetup,
  teamIds: string[],
  leadDiscordId: string | null
): Promise<{ created: boolean; granted: string[] }> {
  const { channelId, memberIdsWithAccess, created } = await ensureProjectChannel(
    project,
    setup,
    leadDiscordId
  );

  const granted = teamIds.filter((id) => !memberIdsWithAccess.has(id));
  for (const id of granted) await grantChannelAccess(channelId, id);

  if (granted.length > 0) {
    await adminDb()
      .collection('projects')
      .doc(project.id)
      .update({ discordMemberIds: FieldValue.arrayUnion(...granted) });
  }

  return { created, granted };
}

async function readProject(
  projectId: string
): Promise<(ChannelProject & { pointOfContact?: string; description: string }) | null> {
  const snapshot = await adminDb().collection('projects').doc(projectId).get();
  if (!snapshot.exists) return null;
  const data = snapshot.data()!;
  return {
    id: snapshot.id,
    projectName: data.projectName || '',
    repositoryName: data.repositoryName || '',
    // The repository's own description where there is one, as the site shows it
    description: data.repositoryDescription || data.description || '',
    discordChannelId: data.discordChannelId,
    discordMemberIds: data.discordMemberIds,
    pointOfContact: data.pointOfContact,
  };
}

/** Keeps the message under Discord's 2,000-character limit */
const ALERT_DESCRIPTION_LIMIT = 500;

function quotedDescription(description: string): string {
  const text = description.replace(/\s+/g, ' ').trim();
  if (!text) return '';

  const shortened =
    text.length > ALERT_DESCRIPTION_LIMIT
      ? `${text.slice(0, ALERT_DESCRIPTION_LIMIT - 1).trimEnd()}…`
      : text;

  return ` "${shortened}"`;
}

async function discordIdOfUser(uid: string | undefined): Promise<string | null> {
  if (!uid) return null;
  const profile = await adminDb().collection('users').doc(uid).get();
  const member = await findMemberByUsername(profile.data()?.discordUsername);
  return member?.user.id ?? null;
}

/** False if they aren't in the server, null if it couldn't be checked */
export async function addToProjectChannel(
  projectId: string,
  discordUsername: string
): Promise<boolean | null> {
  if (!isDiscordConfigured()) return null;

  const [project, member] = await Promise.all([
    readProject(projectId),
    findMemberByUsername(discordUsername),
  ]);
  if (!project) return null;
  if (!member) return false;

  const setup = await getDiscordSetup();
  const leadDiscordId = project.discordChannelId
    ? null
    : await discordIdOfUser(project.pointOfContact);
  const { channelId } = await ensureProjectChannel(project, setup, leadDiscordId);

  await grantChannelAccess(channelId, member.user.id);
  await adminDb()
    .collection('projects')
    .doc(projectId)
    .update({ discordMemberIds: FieldValue.arrayUnion(member.user.id) });
  return true;
}

/** Someone left a project on the site: take them out of its channel */
export async function removeFromProjectChannel(
  projectId: string,
  discordUsername: string
): Promise<void> {
  if (!isDiscordConfigured()) return;

  const [project, member] = await Promise.all([
    readProject(projectId),
    findMemberByUsername(discordUsername),
  ]);
  if (!project?.discordChannelId || !member) return;

  await revokeChannelAccess(project.discordChannelId, member.user.id);
  await adminDb()
    .collection('projects')
    .doc(projectId)
    .update({ discordMemberIds: FieldValue.arrayRemove(member.user.id) });
}

export async function launchProjectOnDiscord(projectId: string): Promise<void> {
  if (!isDiscordConfigured()) return;

  const project = await readProject(projectId);
  if (!project) return;

  const [setup, leadProfile] = await Promise.all([
    getDiscordSetup(),
    project.pointOfContact
      ? adminDb().collection('users').doc(project.pointOfContact).get()
      : Promise.resolve(null),
  ]);
  const leadUsername: string = leadProfile?.data()?.discordUsername || '';
  const lead = await findMemberByUsername(leadUsername);

  await ensureProjectChannel(project, setup, lead?.user.id ?? null);
  if (lead) await grantRolesTo(lead, true);

  if (!setup.projectUpdatesChannelId) {
    console.warn('No #project-updates channel found; skipping the new project announcement');
    return;
  }

  const who = lead
    ? `<@${lead.user.id}>`
    : leadUsername
      ? `@${normalizeDiscordUsername(leadUsername)}`
      : 'A new Lead Developer';

  await sendMessage(
    setup.projectUpdatesChannelId,
    `🚨 NEW PROJECT ALERT 🚨\n${who} has started the '${project.projectName}' project!` +
      quotedDescription(project.description),
    lead ? [lead.user.id] : []
  );
}

/** Leads get both roles, matching the daily sync */
async function grantRolesTo(member: DiscordMember, isLead: boolean): Promise<void> {
  const setup = await getDiscordSetup();
  const held = new Set(member.roles);

  const wanted = isLead ? [setup.leadRoleId, setup.developerRoleId] : [setup.developerRoleId];

  await Promise.all(
    wanted.filter((roleId) => !held.has(roleId)).map((roleId) => addRole(member.user.id, roleId))
  );
}

export async function grantProjectRoles(
  discordUsername: string | undefined,
  isLead: boolean
): Promise<void> {
  if (!isDiscordConfigured()) return;

  const member = await findMemberByUsername(discordUsername || '');
  if (!member) return;

  await grantRolesTo(member, isLead);
}

export interface DiscordInviteStatus {
  /** null when it couldn't be checked */
  inServer: boolean | null;
  inviteUrl: string;
}

export async function inviteToServerIfNeeded(uid: string): Promise<DiscordInviteStatus> {
  const unknown = { inServer: null, inviteUrl: DISCORD_INVITE_URL };
  if (!isDiscordConfigured()) return unknown;

  const profileRef = adminDb().collection('users').doc(uid);
  const profile = (await profileRef.get()).data();
  if (!profile) return unknown;

  if (await findMemberByUsername(profile.discordUsername)) {
    return { inServer: true, inviteUrl: DISCORD_INVITE_URL };
  }

  const lastSent = profile.discordInviteSentAt?.toMillis?.() ?? 0;
  if (profile.email && Date.now() - lastSent > INVITE_EMAIL_INTERVAL_MS) {
    await sendEmail(
      [profile.email],
      'Join the Open Sourcery Discord',
      `Hi ${profile.firstName || 'there'},\n\n` +
        `Welcome to Open Sourcery! Most of our conversation happens on Discord: project ` +
        `channels, questions, and announcements. Join the server here:\n\n` +
        `${DISCORD_INVITE_URL}\n\n` +
        `Once you're in, you'll be added to your project's channel automatically when you ` +
        `join a project.\n\n- Open Sourcery`
    );
    await profileRef.update({ discordInviteSentAt: FieldValue.serverTimestamp() });
  }

  return { inServer: false, inviteUrl: DISCORD_INVITE_URL };
}
