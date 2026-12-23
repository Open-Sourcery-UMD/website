import { authorizedFetch, postAuthorized } from './apiClient';
// Type-only: response shapes are declared once, beside the server code that
// builds them, and nothing from that module reaches the browser bundle
import type {
  ActivityItem,
  ProjectOverview,
  RepositoryMembership,
} from './githubApi';

export type { ActivityItem, ProjectOverview, RepositoryMembership };

/** Null if GitHub couldn't be asked */
export async function getGitHubUser(username: string): Promise<boolean | null> {
  try {
    const response = await fetch(
      `/api/github?action=validateUser&username=${encodeURIComponent(username)}`
    );
    if (!response.ok) return null;
    const data = await response.json();
    return data.exists;
  } catch (error) {
    console.error(`Error checking GitHub user ${username}:`, error);
    return null;
  }
}

export const GITHUB_NOT_FOUND = 'GitHub user not found. Please check your username.';

export async function inviteUserToOrganization(): Promise<void> {
  await postAuthorized("/api/github", { action: "inviteOrg" });
}

export async function getOrganizationRepositories(): Promise<string[]> {
  try {
    const response = await fetch("/api/github?action=orgRepos");
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error("Error fetching organization repositories:", error);
    return [];
  }
}

interface RepositoryMembershipMap {
  membership: Record<string, RepositoryMembership>;
  /** Repositories whose membership couldn't be determined */
  failed: string[];
}

export async function getRepositoryMembershipMap(
  repos: string[],
  options: { fresh?: boolean } = {}
): Promise<RepositoryMembershipMap> {
  const uniqueRepos = Array.from(new Set(repos.filter(Boolean)));
  if (uniqueRepos.length === 0) return { membership: {}, failed: [] };

  try {
    const params = new URLSearchParams({
      action: "repoMembership",
      repos: uniqueRepos.join(","),
    });
    if (options.fresh) params.set("fresh", "1");

    // Signed in, `fresh` is honored; anonymously the server ignores it
    const response = await authorizedFetch(`/api/github?${params}`);
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    return await response.json();
  } catch (error) {
    console.error("Error fetching repository membership:", error);
    // Nothing could be verified - report every repository as unknown rather
    // than empty, so callers never mistake an outage for "not a member"
    return { membership: {}, failed: uniqueRepos };
  }
}

const EMPTY_OVERVIEW: ProjectOverview = {
  repository: null,
  commits: [],
  pullRequests: [],
  issues: [],
  openCounts: null,
};

export async function getProjectOverview(
  repo: string
): Promise<ProjectOverview> {
  try {
    const params = new URLSearchParams({ action: "projectOverview", repo });
    const response = await fetch(`/api/github?${params}`);
    if (!response.ok) return EMPTY_OVERVIEW;
    return await response.json();
  } catch (error) {
    console.error(`Error fetching project overview for ${repo}:`, error);
    return EMPTY_OVERVIEW;
  }
}
