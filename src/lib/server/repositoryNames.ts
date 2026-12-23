/** Imports are relative because tsx runs this too */
import { adminDb } from './firebaseAdmin';
import { resolveRepositoryNames } from '../githubApi';

/** Returns old name -> new name. Proposals are skipped: their repository doesn't exist yet. */
export async function followRepositoryRenames(
  options: { dryRun?: boolean } = {}
): Promise<Map<string, string>> {
  const snapshot = await adminDb().collection('projects').get();
  const projects = snapshot.docs
    .map((doc) => ({
      ref: doc.ref,
      ...(doc.data() as { repositoryName?: string; status?: string }),
    }))
    .filter((project) => project.repositoryName && project.status !== 'PROPOSED');

  const current = await resolveRepositoryNames(projects.map((project) => project.repositoryName!));

  const renamed = new Map<string, string>();
  for (const { ref, repositoryName } of projects) {
    const name = current.get(repositoryName!);
    // Only a different spelling isn't a rename: names are compared without case
    if (!name || name.toLowerCase() === repositoryName!.toLowerCase()) continue;

    renamed.set(repositoryName!, name);
    if (!options.dryRun) await ref.update({ repositoryName: name });
  }
  return renamed;
}

const CHECK_INTERVAL_MS = 5 * 60_000;
let lastChecked = 0;

export async function followRepositoryRenamesIfDue(): Promise<void> {
  if (Date.now() - lastChecked < CHECK_INTERVAL_MS) return;
  lastChecked = Date.now();

  try {
    await followRepositoryRenames();
  } catch (error) {
    console.error("Couldn't check for renamed repositories:", error);
  }
}
