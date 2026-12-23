'use client';

import { db } from '@/firebaseConfig';
import {
  collection,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { Project } from '@/data';
import {
  getOrganizationRepositories,
  getRepositoryMembershipMap,
  RepositoryMembership,
} from './githubService';
import { authorizedFetch, postAuthorized } from './apiClient';
// Type-only, so none of the server code reaches the browser bundle
import type { LeadProfile, TeamMember } from './server/profiles';
import type { JoinResult } from './server/memberActions';

export type ProjectLead = LeadProfile;
export type ProjectTeamMember = TeamMember;

const PROJECTS_COLLECTION = 'projects';

function toProject(id: string, data: DocumentData): Project {
  return {
    ...data,
    id,
    // What the repository says about itself, kept current by the daily sync,
    // falling back to what the proposal said
    description: data.repositoryDescription || data.description,
    createdAt: data.createdAt?.toDate?.() || new Date(),
  } as Project;
}

/** What the proposal form asks for */
export type ProjectProposal = Pick<
  Project,
  | 'projectName'
  | 'description'
  | 'yearRange'
  | 'technologiesUsed'
  | 'technologiesRequired'
  | 'topics'
  | 'maxTeamSize'
>;

export async function proposeProject(proposal: ProjectProposal): Promise<void> {
  await postAuthorized('/api/projects', { action: 'propose', proposal });
}

/** Throws, with what's wrong, unless the name is free for a new project */
export async function checkProjectName(name: string): Promise<void> {
  await postAuthorized('/api/projects', { action: 'checkName', name });
}

export async function getFirestoreProjects(): Promise<Project[]> {
  const [snapshot, orgRepos] = await Promise.all([
    getDocs(collection(db, PROJECTS_COLLECTION)),
    // Already returns [] on failure, and then every project is shown
    getOrganizationRepositories(),
  ]);

  // The org list is lowercased; repository names are case-insensitive
  const validRepos = new Set(orgRepos);

  const projects = snapshot.docs
    .map((docSnap) => toProject(docSnap.id, docSnap.data()))
    .filter((project) => {
      if (project.status === 'ARCHIVED') return false;
      if (validRepos.size === 0 || validRepos.has((project.repositoryName || '').toLowerCase())) {
        return true;
      }
      console.warn(`Project ${project.projectName} has no matching GitHub repo: ${project.repositoryName}`);
      return false;
    });

  // Every team size in one request, rather than one round trip per project
  const { membership } = await getRepositoryMembershipMap(
    projects.map((project) => project.repositoryName)
  );

  for (const project of projects) {
    const members = membership[project.repositoryName];
    if (members) {
      project.currentTeamSize = members.collaborators.length + members.pendingInvitees.length;
    }
  }

  return projects.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export async function getProjectById(projectId: string): Promise<Project | null> {
  try {
    const projectsRef = collection(db, PROJECTS_COLLECTION);
    const docRef = doc(projectsRef, projectId);
    const docSnap = await getDoc(docRef);

    if (!docSnap.exists()) {
      return null;
    }

    return toProject(docSnap.id, docSnap.data());
  } catch (error) {
    console.error('Error fetching project:', error);
    throw error;
  }
}

async function getAllProjects(): Promise<Project[]> {
  const snapshot = await getDocs(collection(db, PROJECTS_COLLECTION));
  return snapshot.docs.map((docSnap) => toProject(docSnap.id, docSnap.data()));
}

interface ProjectMembership {
  projects: Project[];
  membership: Record<string, RepositoryMembership>;
  /** Repositories whose membership couldn't be read from GitHub */
  failedRepos: string[];
}

const NO_MEMBERS: RepositoryMembership = { collaborators: [], pendingInvitees: [] };

function normalizeLogin(login: string): string {
  return login.trim().toLowerCase();
}

/** Pass `fresh` before acting on the answer */
export async function loadProjectMembership(
  options: { fresh?: boolean } = {}
): Promise<ProjectMembership> {
  const projects = await getAllProjects();

  const { membership, failed } = await getRepositoryMembershipMap(
    projects.map((project) => project.repositoryName).filter(Boolean),
    options
  );

  return { projects, membership, failedRepos: failed };
}

export function getRepositoryMembers(
  snapshot: ProjectMembership,
  project: Project
): RepositoryMembership {
  return snapshot.membership[project.repositoryName] ?? NO_MEMBERS;
}

/** Usually one, but access granted on GitHub can put someone on several */
export function getProjectsForUser(
  snapshot: ProjectMembership,
  gitHubUsername: string
): Project[] {
  const login = normalizeLogin(gitHubUsername || '');
  if (!login) return [];

  return snapshot.projects.filter((project) => {
    const { collaborators, pendingInvitees } = getRepositoryMembers(snapshot, project);
    return [...collaborators, ...pendingInvitees].some(
      (member) => normalizeLogin(member) === login
    );
  });
}

export async function getProjectLeads(): Promise<Map<string, ProjectLead>> {
  try {
    const response = await fetch('/api/profiles?action=leads');
    if (!response.ok) return new Map();

    const leads: Record<string, ProjectLead> = await response.json();
    return new Map(Object.entries(leads));
  } catch (error) {
    console.error('Error fetching project leads:', error);
    return new Map();
  }
}

export async function getPendingProposals(uid: string): Promise<Project[]> {
  if (!uid) return [];

  // Filtering status here avoids needing a composite index
  const snapshot = await getDocs(
    query(collection(db, PROJECTS_COLLECTION), where('pointOfContact', '==', uid))
  );

  return snapshot.docs
    .map((docSnap) => toProject(docSnap.id, docSnap.data()))
    .filter((project) => project.status === 'PROPOSED');
}

export async function joinProject(projectId: string): Promise<JoinResult> {
  return postAuthorized<JoinResult>('/api/projects', { action: 'join', projectId });
}

/** `archive` confirms a lone lead agreed to the project being archived */
export async function leaveProject(projectId: string, archive: boolean): Promise<void> {
  await postAuthorized('/api/projects', { action: 'leave', projectId, archive });
}

export async function withdrawProposal(projectId: string): Promise<void> {
  await postAuthorized('/api/projects', { action: 'withdrawProposal', projectId });
}

export async function getProjectTeamMembers(
  project: Project
): Promise<ProjectTeamMember[]> {
  try {
    const params = new URLSearchParams({ action: 'team', projectId: project.id });
    const response = await authorizedFetch(`/api/profiles?${params}`);
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error(`Error fetching team members for ${project.projectName}:`, error);
    return [];
  }
}

export async function updateProjectDetails(
  projectId: string,
  details: {
    technologiesRequired: string[];
    technologiesUsed: string[];
    yearRange: [number, number];
    maxTeamSize: number;
  }
): Promise<void> {
  await postAuthorized('/api/projects', { action: 'updateDetails', projectId, details });
}

export async function transferProjectLeadership(
  project: Project,
  newLeadUid: string
): Promise<void> {
  await postAuthorized('/api/projects', {
    action: 'transferLeadership',
    projectId: project.id,
    newLeadUid,
  });
}
