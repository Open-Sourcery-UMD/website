/** Server only: uses GITHUB_TOKEN */

import { isGitHubUsername } from "../data";

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const GITHUB_ORG = process.env.NEXT_PUBLIC_GITHUB_ORG || "Open-Sourcery-UMD";
const GITHUB_API = "https://api.github.com";
const PER_PAGE = 100;
const MAX_PAGES = 10;

function authHeaders(): Record<string, string> {
  return {
    Accept: "application/vnd.github.v3+json",
    ...(GITHUB_TOKEN && { Authorization: `token ${GITHUB_TOKEN}` }),
  };
}

/** `stopWhen` ends the walk early */
async function fetchAllPages(
  baseUrl: string,
  stopWhen?: (page: any[]) => boolean
): Promise<any[]> {
  const all: any[] = [];
  const separator = baseUrl.includes("?") ? "&" : "?";

  for (let page = 1; page <= MAX_PAGES; page++) {
    const response = await fetch(
      `${baseUrl}${separator}per_page=${PER_PAGE}&page=${page}`,
      { headers: authHeaders() }
    );

    if (!response.ok) break;

    const items = await response.json();
    if (!Array.isArray(items) || items.length === 0) break;

    all.push(...items);

    if (items.length < PER_PAGE) break;
    if (stopWhen?.(items)) break;
  }

  return all;
}

/** "../../repo" here would aim the token at another endpoint, and escaping keeps dots */
function safeLogin(username: string): string {
  if (!isGitHubUsername(username)) throw new Error("Not a valid GitHub username");
  return username;
}

function isRepositoryName(name: string): boolean {
  return /^[\w.-]+$/.test(name) && name !== "." && name !== "..";
}

/** A repository's API address, refusing names that would lead somewhere else */
function repositoryUrl(owner: string, repo: string): string {
  if (!isRepositoryName(repo)) throw new Error("Not a valid repository name");
  return `${GITHUB_API}/repos/${owner}/${repo}`;
}

export interface GitHubAccount {
  /** As GitHub spells it */
  login: string;
  bio: string;
}

/** Null when there's no such user; throws when GitHub couldn't answer */
export async function getGitHubAccount(username: string): Promise<GitHubAccount | null> {
  if (!isGitHubUsername(username)) return null;

  const response = await fetch(`${GITHUB_API}/users/${username}`, {
    headers: authHeaders(),
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Failed to look up a GitHub user: ${response.status}`);

  const account = await response.json();
  return { login: account.login, bio: account.bio ?? "" };
}

/** A renamed repository's old name counts: GitHub still answers to it */
export async function isRepositoryNameTaken(
  name: string,
  org: string = GITHUB_ORG
): Promise<boolean> {
  const response = await fetch(repositoryUrl(org, name), {
    headers: authHeaders(),
    cache: "no-store",
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Failed to check repository ${name}: ${response.status}`);
  return true;
}

export async function inviteUserToOrganization(
  username: string,
  org: string = GITHUB_ORG
): Promise<void> {
  if (!GITHUB_TOKEN) {
    console.warn("GITHUB_TOKEN not configured, skipping org invite");
    return;
  }

  const response = await fetch(
    `${GITHUB_API}/orgs/${org}/memberships/${safeLogin(username)}`,
    {
      method: "PUT",
      headers: {
        ...authHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ role: "member" }),
    }
  );

  if (response.ok) {
    console.log(`Invited ${username} to ${org}`);
  } else if (response.status === 422) {
    console.log(`${username} already invited or is member of ${org}`);
  } else {
    throw new Error(`Failed to invite user: ${response.statusText}`);
  }
}

export async function getOrganizationRepositories(
  org: string = GITHUB_ORG
): Promise<string[]> {
  return (await fetchOrganizationRepos(org)).map((repo: any) => repo.name);
}

/** Keyed by the name asked about; one that can't be resolved is kept as it was */
export async function resolveRepositoryNames(
  names: string[],
  org: string = GITHUB_ORG
): Promise<Map<string, string>> {
  let listed: string[] = [];
  try {
    listed = await getOrganizationRepositories(org);
  } catch (error) {
    console.error(`Couldn't list ${org}'s repositories to check for renames:`, error);
  }
  const known = new Map(listed.map((name) => [name.toLowerCase(), name]));

  const resolve = async (name: string): Promise<string> => {
    const match = known.get(name.toLowerCase());
    if (match) return match;

    try {
      const response = await fetch(repositoryUrl(org, name), { headers: authHeaders() });
      if (!response.ok) return name;
      const repo: { name: string; owner: { login: string } } = await response.json();
      // One transferred out of the org isn't the club's under its new name
      return repo.owner.login.toLowerCase() === org.toLowerCase() ? repo.name : name;
    } catch (error) {
      console.error(`Couldn't check whether ${org}/${name} was renamed:`, error);
      return name;
    }
  };

  return new Map(
    await Promise.all(
      names.map(async (name): Promise<[string, string]> => [name, await resolve(name)])
    )
  );
}

/** The given repositories under their current names, each listed once */
export async function getCurrentRepositoryNames(
  names: string[],
  org: string = GITHUB_ORG
): Promise<string[]> {
  return Array.from(new Set((await resolveRepositoryNames(names, org)).values()));
}

/** Repositories without a description are left out */
export async function getOrganizationRepositoryDescriptions(
  org: string = GITHUB_ORG
): Promise<Map<string, string>> {
  const descriptions = new Map<string, string>();

  for (const repo of await fetchOrganizationRepos(org)) {
    const description = (repo.description ?? "").trim();
    if (description) descriptions.set(repo.name.toLowerCase(), description);
  }

  return descriptions;
}

/** Every repository in the org, as the API describes them */
async function fetchOrganizationRepos(org: string): Promise<any[]> {
  const allRepos: any[] = [];
  let page = 1;
  const perPage = 100;

  while (true) {
    const response = await fetch(
      `${GITHUB_API}/orgs/${org}/repos?page=${page}&per_page=${perPage}`,
      { headers: authHeaders() }
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch repos: ${response.statusText}`);
    }

    const repos = await response.json();
    if (repos.length === 0) break;

    allRepos.push(...repos);
    if (repos.length < perPage) break;
    page++;
  }

  return allRepos;
}

// Which org repositories are private. The token can read private repos, so
// this is what keeps the site's public API from exposing them.
const VISIBILITY_TTL_MS = 60_000;
const visibilityCache = new Map<
  string,
  { expiresAt: number; value: Promise<Map<string, boolean>> }
>();

async function fetchOrganizationRepositoryVisibility(
  org: string
): Promise<Map<string, boolean>> {
  const visibility = new Map<string, boolean>();

  for (let page = 1; page <= MAX_PAGES; page++) {
    const response = await fetch(
      `${GITHUB_API}/orgs/${org}/repos?type=all&per_page=${PER_PAGE}&page=${page}`,
      { headers: authHeaders() }
    );

    // Fail rather than return a partial list: a missing public repo would
    // wrongly look private (or nonexistent) for the rest of the cache window
    if (!response.ok) {
      throw new Error(`Failed to list repositories for ${org}: ${response.status}`);
    }

    const repos = await response.json();
    for (const repo of repos) {
      visibility.set(String(repo.name).toLowerCase(), Boolean(repo.private));
    }

    if (repos.length < PER_PAGE) break;
  }

  return visibility;
}

export async function getOrganizationRepositoryVisibility(
  org: string = GITHUB_ORG
): Promise<Map<string, boolean>> {
  const key = org.toLowerCase();
  const cached = visibilityCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const value = fetchOrganizationRepositoryVisibility(org);
  visibilityCache.set(key, { expiresAt: Date.now() + VISIBILITY_TTL_MS, value });

  // Never serve a failed lookup to the next caller
  value.catch(() => {
    if (visibilityCache.get(key)?.value === value) visibilityCache.delete(key);
  });

  return value;
}

export async function isPublicOrgRepository(
  repo: string,
  org: string = GITHUB_ORG
): Promise<boolean> {
  const visibility = await getOrganizationRepositoryVisibility(org);
  return visibility.get(repo.toLowerCase()) === false;
}

async function getRepositoryInvitations(owner: string, repo: string): Promise<any[]> {
  const response = await fetch(
    `${GITHUB_API}/repos/${owner}/${repo}/invitations?per_page=${PER_PAGE}`,
    { headers: authHeaders() }
  );

  if (!response.ok) {
    throw new Error(`Failed to fetch invitations for ${owner}/${repo}: ${response.status}`);
  }

  return response.json();
}

/** "added" for org members; others get an invitation */
export async function inviteUserToRepository(
  username: string,
  owner: string,
  repo: string
): Promise<"invited" | "added"> {
  if (!GITHUB_TOKEN) {
    console.warn("GITHUB_TOKEN not configured, skipping repo invite");
    return "invited";
  }

  const response = await fetch(
    `${repositoryUrl(owner, repo)}/collaborators/${safeLogin(username)}`,
    {
      method: "PUT",
      headers: {
        ...authHeaders(),
        "Content-Type": "application/json",
      },
      // Developers get write access; admin is for project leads, granted by
      // the board when the repository is created
      body: JSON.stringify({ permission: "push" }),
    }
  );

  if (!response.ok) {
    throw new Error(`Failed to invite user to repo: ${response.statusText}`);
  }

  invalidateRepositoryMembership(owner, repo);
  console.log(`Gave ${username} write access to ${owner}/${repo}`);
  // 201 carries an invitation; 204 means they already have access
  return response.status === 204 ? "added" : "invited";
}

// The account behind GITHUB_TOKEN is a collaborator on every repo it manages,
// but it isn't a developer on any team, so rosters leave it out
let cachedBotLogin: string | null | undefined;

async function getAuthenticatedUser(): Promise<string | null> {
  if (cachedBotLogin !== undefined) return cachedBotLogin;

  try {
    const response = await fetch(`${GITHUB_API}/user`, {
      headers: authHeaders(),
    });

    cachedBotLogin = response.ok
      ? ((await response.json()).login as string | undefined) ?? null
      : null;
  } catch (error) {
    console.error("Error fetching authenticated GitHub user:", error);
    cachedBotLogin = null;
  }

  return cachedBotLogin;
}

/** Pending invitations count, or someone could join a second project first */
export interface RepositoryMembership {
  /** Direct collaborators, excluding the token's own account */
  collaborators: string[];
  /** Invited but not yet accepted (expired invitations are ignored) */
  pendingInvitees: string[];
}

// Holds in-flight promises, so concurrent lookups share one request
const MEMBERSHIP_TTL_MS = 30_000;
const membershipCache = new Map<
  string,
  { expiresAt: number; value: Promise<RepositoryMembership> }
>();

function membershipKey(owner: string, repo: string): string {
  return `${owner}/${repo}`.toLowerCase();
}

function invalidateRepositoryMembership(owner: string, repo: string) {
  membershipCache.delete(membershipKey(owner, repo));
}

async function fetchRepositoryMembership(
  owner: string,
  repo: string
): Promise<RepositoryMembership> {
  // No repository can have such a name, so nobody is on it
  if (!isRepositoryName(repo)) return { collaborators: [], pendingInvitees: [] };

  const [collaboratorsResponse, invitationsResponse, botLogin] =
    await Promise.all([
      fetch(
        `${GITHUB_API}/repos/${owner}/${repo}/collaborators` +
          `?affiliation=direct&per_page=${PER_PAGE}`,
        { headers: authHeaders() }
      ),
      fetch(
        `${GITHUB_API}/repos/${owner}/${repo}/invitations?per_page=${PER_PAGE}`,
        { headers: authHeaders() }
      ),
      getAuthenticatedUser(),
    ]);

  // A proposed project's repository may not exist yet, so nobody is on it
  if (collaboratorsResponse.status === 404) {
    return { collaborators: [], pendingInvitees: [] };
  }

  // Anything else is a real failure: reporting "no members" here could let
  // someone join a second project, so callers get to decide how to handle it
  if (!collaboratorsResponse.ok) {
    throw new Error(
      `Failed to fetch collaborators for ${owner}/${repo}: ${collaboratorsResponse.status}`
    );
  }
  if (!invitationsResponse.ok && invitationsResponse.status !== 404) {
    throw new Error(
      `Failed to fetch invitations for ${owner}/${repo}: ${invitationsResponse.status}`
    );
  }

  const bot = botLogin?.toLowerCase();

  const collaborators: string[] = (await collaboratorsResponse.json())
    .map((collaborator: any) => collaborator.login as string)
    .filter((login: string) => login && login.toLowerCase() !== bot);

  const invitations = invitationsResponse.ok
    ? await invitationsResponse.json()
    : [];

  const pendingInvitees: string[] = invitations
    .filter((invite: any) => !invite.expired && invite.invitee?.login)
    .map((invite: any) => invite.invitee.login as string);

  return { collaborators, pendingInvitees };
}

/** Pass `fresh` before acting on the answer */
export async function getRepositoryMembership(
  owner: string,
  repo: string,
  options: { fresh?: boolean } = {}
): Promise<RepositoryMembership> {
  const key = membershipKey(owner, repo);
  const cached = membershipCache.get(key);

  if (!options.fresh && cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const value = fetchRepositoryMembership(owner, repo);
  membershipCache.set(key, { expiresAt: Date.now() + MEMBERSHIP_TTL_MS, value });

  // Never serve a failed lookup to the next caller
  value.catch(() => {
    if (membershipCache.get(key)?.value === value) {
      membershipCache.delete(key);
    }
  });

  return value;
}

/** `failed` lists what couldn't be read, so it isn't mistaken for empty */
export async function getRepositoryMembershipMap(
  owner: string,
  repos: string[],
  options: { fresh?: boolean } = {}
): Promise<{
  membership: Record<string, RepositoryMembership>;
  failed: string[];
}> {
  const uniqueRepos = Array.from(new Set(repos.filter(Boolean)));

  const results = await Promise.allSettled(
    uniqueRepos.map((repo) => getRepositoryMembership(owner, repo, options))
  );

  const membership: Record<string, RepositoryMembership> = {};
  const failed: string[] = [];

  results.forEach((result, index) => {
    const repo = uniqueRepos[index];
    if (result.status === "fulfilled") {
      membership[repo] = result.value;
    } else {
      console.error(`Error fetching membership for ${owner}/${repo}:`, result.reason);
      failed.push(repo);
    }
  });

  return { membership, failed };
}

/** Also cancels a pending invitation, which would let them rejoin */
export async function removeUserFromRepository(
  username: string,
  owner: string,
  repo: string
): Promise<void> {
  if (!GITHUB_TOKEN) {
    console.warn("GITHUB_TOKEN not configured, skipping repo access removal");
    return;
  }

  // Independent requests, so revoke access and look up invitations together
  const [response, invitations] = await Promise.all([
    fetch(`${repositoryUrl(owner, repo)}/collaborators/${safeLogin(username)}`, {
      method: "DELETE",
      headers: authHeaders(),
    }),
    getRepositoryInvitations(owner, repo).catch((error) => {
      console.error(`Error listing invitations on ${owner}/${repo}:`, error);
      return [];
    }),
  ]);

  if (!response.ok && response.status !== 404) {
    throw new Error(
      `Failed to remove user from repo: ${response.statusText}`
    );
  }

  // Cancel a pending invitation if one is still outstanding
  try {
    const pending = invitations.find(
      (invite: any) =>
        invite.invitee?.login?.toLowerCase() === username.toLowerCase()
    );

    if (pending) {
      await fetch(
        `${GITHUB_API}/repos/${owner}/${repo}/invitations/${pending.id}`,
        { method: "DELETE", headers: authHeaders() }
      );
    }
  } catch (error) {
    console.error(
      `Error cancelling invitation for ${username} on ${owner}/${repo}:`,
      error
    );
  }

  invalidateRepositoryMembership(owner, repo);
  console.log(`Removed ${username}'s access to ${owner}/${repo}`);
}

export async function getUserRepositoryActivity(
  username: string,
  repo: string,
  since: Date
): Promise<{ issues: number; mergedPRDates: string[] }> {
  try {
    const [owner, repoName] = repo.split("/");
    if (!owner || !repoName) {
      throw new Error("Invalid repo format, expected 'owner/repo'");
    }

    const sinceISO = since.toISOString();
    // GitHub logins are case-insensitive, so compare them lowercased
    const login = username.toLowerCase();

    // `since` filters issues on updated_at, and the pulls endpoint ignores `creator`
    // and `since`, so both are filtered again below.
    const [issues, prs] = await Promise.all([
      fetchAllPages(
        `${GITHUB_API}/repos/${owner}/${repoName}/issues` +
          `?creator=${encodeURIComponent(username)}&state=all&since=${sinceISO}`
      ),
      fetchAllPages(
        `${GITHUB_API}/repos/${owner}/${repoName}/pulls` +
          `?state=closed&sort=updated&direction=desc`,
        // Newest-updated first, and merging always bumps updated_at, so once a
        // page ends before the window nothing after it can have merged inside it
        (page) => new Date(page[page.length - 1].updated_at) < since
      ),
    ]);

    const openedIssuesCount = issues.filter(
      (issue: any) =>
        !issue.pull_request &&
        issue.user?.login?.toLowerCase() === login &&
        new Date(issue.created_at) >= since
    ).length;

    const mergedPRDates = prs
      .filter(
        (pr: any) =>
          pr.merged_at &&
          new Date(pr.merged_at) >= since &&
          pr.user?.login?.toLowerCase() === login
      )
      .map((pr) => pr.merged_at as string);

    return { issues: openedIssuesCount, mergedPRDates };
  } catch (error) {
    console.error(
      `Error fetching activity for ${username} in ${repo}:`,
      error
    );
    return { issues: 0, mergedPRDates: [] };
  }
}

export interface OutsidePR {
  repo: string;
  mergedAt: string;
}

// Searches carried per GraphQL request. Big enough that a whole membership
// fits in a handful of requests, small enough that each finishes promptly.
const GRAPHQL_SEARCH_BATCH = 25;

// GraphQL because REST search's 30 requests a minute dropped most members.
// A login missing from the map couldn't be looked up; it doesn't mean "no PRs".
export async function getMergedPRsInOtherReposBatch(
  requests: { login: string; excludeRepos: string[] }[],
  since: Date
): Promise<Map<string, OutsidePR[]>> {
  const sinceDate = since.toISOString().split("T")[0];
  const results = new Map<string, OutsidePR[]>();

  // One search per login, and none for strings that can't be a username -
  // interpolated into a query they could change its meaning
  const searchable = new Map<string, { login: string; excludeRepos: string[] }>();
  for (const request of requests) {
    const login = request.login.trim();
    const key = login.toLowerCase();
    if (!isGitHubUsername(login)) {
      results.set(key, []);
      continue;
    }
    if (!searchable.has(key)) searchable.set(key, { ...request, login });
  }

  const queue = Array.from(searchable.values());
  const chunks: (typeof queue)[] = [];
  for (let i = 0; i < queue.length; i += GRAPHQL_SEARCH_BATCH) {
    chunks.push(queue.slice(i, i + GRAPHQL_SEARCH_BATCH));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      const fields = chunk
        .map(({ login, excludeRepos }, index) => {
          const qualifiers = [
            `author:${login}`,
            "is:pr",
            "is:merged",
            "is:public",
            `merged:>=${sinceDate}`,
            // Repositories the author owns don't count: merging your own PR
            // into your own repo takes nobody else's review
            `-user:${login}`,
            ...excludeRepos.filter(Boolean).map((repo) => `-repo:${repo}`),
          ];
          return (
            `u${index}: search(query: ${JSON.stringify(qualifiers.join(" "))}, type: ISSUE, first: 100) ` +
            `{ nodes { ... on PullRequest { mergedAt repository { nameWithOwner } } } }`
          );
        })
        .join("\n");

      try {
        const response = await fetch(`${GITHUB_API}/graphql`, {
          method: "POST",
          headers: { ...authHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({ query: `query {\n${fields}\n}` }),
        });

        const body = await response.json();
        if (!response.ok || !body.data) {
          throw new Error(
            `GraphQL search failed: ${response.status} ${JSON.stringify(body.errors ?? body).slice(0, 200)}`
          );
        }

        chunk.forEach(({ login }, index) => {
          const search = body.data[`u${index}`];
          // A failed alias stays out of the map so it reads as unknown
          if (!search) return;

          results.set(
            login.toLowerCase(),
            search.nodes
              .filter((node: any) => node?.mergedAt)
              .map((node: any) => ({
                repo: node.repository?.nameWithOwner || "unknown",
                mergedAt: node.mergedAt,
              }))
          );
        });
      } catch (error) {
        console.error(`Batched PR search failed for ${chunk.length} users:`, error);
      }
    })
  );

  return results;
}

const REVIEW_PAGE_SIZE = 50;
const REVIEW_MAX_PAGES = 10;

/** Counts distinct PRs, not review submissions, and skips reviews of one's own */
export async function getReviewCountsForRepo(
  repo: string,
  since: Date
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const [owner, name] = repo.split("/");
  if (!owner || !name) return counts;

  const query = `
    query($owner: String!, $name: String!, $size: Int!, $cursor: String) {
      repository(owner: $owner, name: $name) {
        pullRequests(first: $size, orderBy: { field: UPDATED_AT, direction: DESC }, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          nodes {
            updatedAt
            author { login }
            reviews(first: 100) { nodes { author { login } submittedAt } }
          }
        }
      }
    }`;

  let cursor: string | null = null;

  for (let page = 0; page < REVIEW_MAX_PAGES; page++) {
    const response = await fetch(`${GITHUB_API}/graphql`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        variables: { owner, name, size: REVIEW_PAGE_SIZE, cursor },
      }),
    });

    // Annotated, or the cursor assigned at the foot of the loop makes the
    // request's own type circular
    const body: any = await response.json();
    const pullRequests: any = body?.data?.repository?.pullRequests;
    if (!response.ok || !pullRequests) {
      // A proposed project has no repository yet, which isn't worth shouting
      // about on every leaderboard build
      const missing = body?.errors?.every((e: any) => e?.type === "NOT_FOUND");
      if (!missing) {
        console.error(
          `Review counts failed for ${repo}: ${response.status} ` +
            JSON.stringify(body?.errors ?? body).slice(0, 200)
        );
      }
      return counts;
    }

    for (const pr of pullRequests.nodes ?? []) {
      // Ordered by updated_at, so this one and everything after it are older
      // than the window
      if (new Date(pr.updatedAt) < since) return counts;

      const author = pr.author?.login?.toLowerCase();
      const reviewers = new Set<string>();

      for (const review of pr.reviews?.nodes ?? []) {
        const reviewer = review?.author?.login?.toLowerCase();
        if (!reviewer || reviewer === author) continue;
        if (!review.submittedAt || new Date(review.submittedAt) < since) continue;
        reviewers.add(reviewer);
      }

      for (const reviewer of reviewers) {
        counts.set(reviewer, (counts.get(reviewer) ?? 0) + 1);
      }
    }

    if (!pullRequests.pageInfo?.hasNextPage) break;
    cursor = (pullRequests.pageInfo.endCursor as string | null) ?? null;
  }

  return counts;
}


export interface RepositorySummary {
  name: string;
  fullName: string;
  url: string;
  description: string | null;
  stars: number;
  forks: number;
  language: string | null;
  pushedAt: string | null;
}

export interface CommitSummary {
  sha: string;
  message: string;
  authorName: string;
  authorLogin: string | null;
  date: string;
  url: string;
}

export interface ActivityItem {
  number: number;
  title: string;
  url: string;
  authorLogin: string;
  state: "open" | "closed";
  merged: boolean;
  createdAt: string;
  closedAt: string | null;
}

export interface ProjectOverview {
  repository: RepositorySummary | null;
  commits: CommitSummary[];
  pullRequests: ActivityItem[];
  issues: ActivityItem[];
  /** Everything open, not just what the lists above reach; null if unknown */
  openCounts: OpenCounts | null;
}

export interface OpenCounts {
  pullRequests: number;
  issues: number;
}

/** The lists only hold recently updated items, so they can't be counted */
async function getOpenCounts(owner: string, repo: string): Promise<OpenCounts | null> {
  try {
    const response = await fetch(`${GITHUB_API}/graphql`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `query($owner: String!, $repo: String!) {
          repository(owner: $owner, name: $repo) {
            pullRequests(states: OPEN) { totalCount }
            issues(states: OPEN) { totalCount }
          }
        }`,
        variables: { owner, repo },
      }),
    });

    const repository = (await response.json())?.data?.repository;
    if (!repository) return null;
    return {
      pullRequests: repository.pullRequests.totalCount,
      issues: repository.issues.totalCount,
    };
  } catch (error) {
    console.error(`Error counting open items in ${owner}/${repo}:`, error);
    return null;
  }
}

async function getRepositorySummary(
  owner: string,
  repo: string
): Promise<RepositorySummary | null> {
  try {
    const response = await fetch(`${GITHUB_API}/repos/${owner}/${repo}`, {
      headers: authHeaders(),
    });

    if (!response.ok) return null;

    const data = await response.json();
    return {
      name: data.name,
      fullName: data.full_name,
      url: data.html_url,
      description: data.description ?? null,
      stars: data.stargazers_count ?? 0,
      forks: data.forks_count ?? 0,
      language: data.language ?? null,
      pushedAt: data.pushed_at ?? null,
    };
  } catch (error) {
    console.error(`Error fetching repository ${owner}/${repo}:`, error);
    return null;
  }
}

async function getRecentCommits(
  owner: string,
  repo: string,
  limit = 5
): Promise<CommitSummary[]> {
  try {
    const response = await fetch(
      `${GITHUB_API}/repos/${owner}/${repo}/commits?per_page=${limit}`,
      { headers: authHeaders() }
    );

    if (!response.ok) return [];

    const commits = await response.json();
    if (!Array.isArray(commits)) return [];

    return commits.map((commit: any) => ({
      sha: commit.sha,
      // Commit messages can carry a body; the summary line is what's shown
      message: (commit.commit?.message || "").split("\n")[0],
      authorName: commit.commit?.author?.name || commit.author?.login || "Unknown",
      authorLogin: commit.author?.login ?? null,
      date: commit.commit?.author?.date || "",
      url: commit.html_url,
    }));
  } catch (error) {
    console.error(`Error fetching commits for ${owner}/${repo}:`, error);
    return [];
  }
}

/** The issues endpoint returns pull requests too */
async function getRecentIssuesAndPullRequests(
  owner: string,
  repo: string,
  limit = 50
): Promise<{ pullRequests: ActivityItem[]; issues: ActivityItem[] }> {
  try {
    const response = await fetch(
      `${GITHUB_API}/repos/${owner}/${repo}/issues` +
        `?state=all&sort=updated&direction=desc&per_page=${limit}`,
      { headers: authHeaders() }
    );

    if (!response.ok) return { pullRequests: [], issues: [] };

    const items = await response.json();
    if (!Array.isArray(items)) return { pullRequests: [], issues: [] };

    const pullRequests: ActivityItem[] = [];
    const issues: ActivityItem[] = [];

    for (const item of items) {
      const entry: ActivityItem = {
        number: item.number,
        title: item.title,
        url: item.html_url,
        authorLogin: item.user?.login || "unknown",
        state: item.state === "closed" ? "closed" : "open",
        merged: Boolean(item.pull_request?.merged_at),
        createdAt: item.created_at,
        closedAt: item.closed_at ?? null,
      };

      if (item.pull_request) {
        pullRequests.push(entry);
      } else {
        issues.push(entry);
      }
    }

    return { pullRequests, issues };
  } catch (error) {
    console.error(`Error fetching issues/PRs for ${owner}/${repo}:`, error);
    return { pullRequests: [], issues: [] };
  }
}

export async function getProjectOverview(
  owner: string,
  repo: string
): Promise<ProjectOverview> {
  const [repository, commits, activity, openCounts] = await Promise.all([
    getRepositorySummary(owner, repo),
    getRecentCommits(owner, repo),
    getRecentIssuesAndPullRequests(owner, repo),
    getOpenCounts(owner, repo),
  ]);

  return {
    repository,
    commits,
    pullRequests: activity.pullRequests,
    issues: activity.issues,
    openCounts,
  };
}
