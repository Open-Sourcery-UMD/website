'use client';

import { logInPath } from '@/lib/authRedirect';
import {
  getFirestoreProjects,
  getProjectLeads,
  getProjectTeamMembers,
  joinProject,
  leaveProject,
  ProjectLead,
  ProjectTeamMember,
} from '@/lib/projectService';
import { PageContainer, SectionContainer } from '@components/Container';
import { CardMembership, ProjectCard } from '@components/ProjectCard';
import JoinedProjectModal from '@components/project/JoinedProjectModal';
import ProjectSettingsModal from '@components/project/ProjectSettingsModal';
import { useAuth } from '@context/AuthContext';
import { leavingProject, Project } from '@data';
import { useUserProjects } from '@hooks/useUserProjects';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

const GITHUB_ORG = process.env.NEXT_PUBLIC_GITHUB_ORG || 'Open-Sourcery-UMD';

function sortForDisplay(projects: Project[]): Project[] {
  return [...projects].sort((projA, projB) => {
    const projASpotsRemaining = projA.maxTeamSize - projA.currentTeamSize;
    const projBSpotsRemaining = projB.maxTeamSize - projB.currentTeamSize;

    return (
      projBSpotsRemaining - projASpotsRemaining ||
      projA.maxTeamSize - projB.maxTeamSize ||
      projA.projectName.localeCompare(projB.projectName)
    );
  });
}

export default function OurProjectsPage({ semester }: { semester: string }) {
  const { firebaseUser, firestoreUser, emailVerified, loading } = useAuth();
  const {
    projects: myProjects,
    pendingProjectIds,
    soloProjectIds,
    pendingProposals,
    loading: loadingMembership,
    incomplete: membershipIncomplete,
    refresh: refreshMembership,
  } = useUserProjects();

  const isSignedIn = Boolean(firebaseUser);

  const [projects, setProjects] = useState<Project[]>([]);
  const [leads, setLeads] = useState<Map<string, ProjectLead>>(new Map());
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [error, setError] = useState('');
  // A refused join or leave, shown on the card it was asked for from: the top
  // of the page is often out of sight by then
  const [cardError, setCardError] = useState<{ projectId: string; message: string } | null>(null);
  const [joiningProjectId, setJoiningProjectId] = useState<string | null>(null);
  const [leavingProjectId, setLeavingProjectId] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<Project | null>(null);
  // The roster of the project this viewer leads, fetched once the list
  // arrives rather than when they click, so the modal opens at once
  const [myTeam, setMyTeam] = useState<ProjectTeamMember[]>([]);

  // Shown after a successful join: what happens next, and where Discord got to
  const [joined, setJoined] = useState<{
    projectName: string;
    repositoryName: string;
    invited: boolean;
    addedToChannel: boolean | null;
    inviteUrl: string;
  } | null>(null);

  const loadProjects = useCallback(async () => {
    try {
      // Both load before rendering so cards don't pop a lead in a moment
      // later, and in parallel since neither needs the other
      const [data, projectLeads] = await Promise.all([getFirestoreProjects(), getProjectLeads()]);

      setProjects(sortForDisplay(data));
      setLeads(projectLeads);
    } catch (err) {
      console.error('Error fetching projects:', err);
      setError('Failed to load projects.');
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  // Nothing here depends on who's signed in, so start right away
  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const myProjectIds = new Set(myProjects.map((project) => project.id));

  // Loaded early so the settings modal opens without a wait
  const ledProjectId = projects.find((project) => project.pointOfContact === firebaseUser?.uid)?.id;
  useEffect(() => {
    const led = projects.find((project) => project.id === ledProjectId);
    if (!led) {
      setMyTeam([]);
      return;
    }

    let current = true;
    getProjectTeamMembers(led).then((team) => {
      if (current) setMyTeam(team);
    });
    return () => {
      current = false;
    };
    // The roster belongs to the project, not to the list it came in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ledProjectId]);

  // Only invited so far, not yet a collaborator anywhere: that invitation has
  // to be answered before they can join a different team
  const pendingInvite =
    myProjects.length > 0 && myProjects.every((project) => pendingProjectIds.has(project.id))
      ? myProjects[0]
      : null;

  const membershipFor = (project: Project): CardMembership => {
    if (!isSignedIn) return 'signed-out';
    if (loadingMembership) return 'checking';
    if (myProjectIds.has(project.id)) return 'this';
    if (pendingInvite) return 'invited';
    if (myProjects.length > 0) return 'other';
    // A proposal awaiting review is a commitment to lead that project
    if (pendingProposals.length > 0) return 'proposal';
    // The server refuses unverified joins, so say so up front
    if (!emailVerified) return 'unverified';
    // Couldn't rule out that they're already committed - don't allow a join
    if (membershipIncomplete) return 'unavailable';
    return 'none';
  };

  const handleJoin = async (project: Project) => {
    if (!firebaseUser?.uid) return;

    // Joining is a commitment: it's one project at a time, and it gives them
    // access on GitHub right away
    const confirmed = window.confirm(
      `Join "${project.projectName}" as a Developer? You'll get access to its ` +
        `GitHub repository, and you can only be on one project at a time.`
    );
    if (!confirmed) return;

    setJoiningProjectId(project.id);
    setCardError(null);
    setJoined(null);

    try {
      // The server re-checks every rule before giving them access
      const { invited, discord } = await joinProject(project.id);
      setJoined({
        projectName: project.projectName,
        repositoryName: project.repositoryName,
        invited,
        ...discord,
      });
      // Joining changes both membership and team sizes
      await Promise.all([refreshMembership({ fresh: true }), loadProjects()]);
    } catch (err) {
      console.error('Error joining project:', err);
      setCardError({
        projectId: project.id,
        message: err instanceof Error ? err.message : 'Failed to join project.',
      });
      // A refused join can mean this page's view of membership was stale
      refreshMembership({ fresh: true });
    } finally {
      setJoiningProjectId(null);
    }
  };

  const handleLeave = async (project: Project) => {
    if (!firebaseUser?.uid) return;

    // Caught here too so a lead isn't asked to confirm something that can't happen
    const leaving = leavingProject(project, {
      isLead: project.pointOfContact === firebaseUser.uid,
      isAlone: soloProjectIds.has(project.id),
    });
    if (!leaving.allowed) {
      window.alert(leaving.message);
      return;
    }
    if (!window.confirm(leaving.message)) return;

    setLeavingProjectId(project.id);
    setCardError(null);

    try {
      await leaveProject(project.id, leaving.archives);
      // Leaving frees a spot and lifts the one-project block elsewhere
      await Promise.all([refreshMembership({ fresh: true }), loadProjects()]);
    } catch (err) {
      console.error('Error leaving project:', err);
      setCardError({
        projectId: project.id,
        message: err instanceof Error ? err.message : 'Failed to leave project.',
      });
    } finally {
      setLeavingProjectId(null);
    }
  };

  const busy = joiningProjectId !== null || leavingProjectId !== null;

  return (
    <PageContainer>
      <SectionContainer>
        <h1 className="text-4xl md:text-6xl font-semibold mb-4 text-blue-600">Our Projects</h1>
        <p className="mb-6 text-black">
          Every active Open Sourcery project for {semester}, launched and led by our members. Find
          one matching your skills and interests, and join a team as a Developer to start
          contributing today.
        </p>

        {!loading && !isSignedIn && (
          <div className="mb-6 p-4 bg-white/70 border border-black/5 rounded-2xl text-graphite-soft">
            <Link href={logInPath('/our-projects')} className="font-medium text-azure underline">
              Sign in
            </Link>{' '}
            or{' '}
            <Link href="/sign-up" className="font-medium text-azure underline">
              create an account
            </Link>{' '}
            to join a project.
          </div>
        )}

        {settingsFor && firebaseUser && (
          <ProjectSettingsModal
            project={settingsFor}
            members={myTeam}
            currentUid={firebaseUser.uid}
            onClose={() => setSettingsFor(null)}
            onSaved={() => {
              setSettingsFor(null);
              loadProjects();
            }}
          />
        )}

        {joined && (
          <JoinedProjectModal
            {...joined}
            discordUsername={firestoreUser?.discordUsername}
            onClose={() => setJoined(null)}
          />
        )}

        {error && (
          <div className="mb-6 p-4 bg-red-100 border border-red-400 text-red-700 rounded">
            {error}
          </div>
        )}

        {isSignedIn && !loadingMembership && pendingInvite && (
          <div className="mb-6 p-4 bg-yellow-100 border border-yellow-400 text-yellow-800 rounded">
            Your invitation to &apos;{pendingInvite.projectName}&apos; is waiting on GitHub.{' '}
            <a
              href={`https://github.com/${GITHUB_ORG}/${pendingInvite.repositoryName}/invitations`}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-medium"
            >
              Accept it
            </a>{' '}
            to start contributing, or decline it if you&apos;d rather join a different project. You
            can&apos;t join another project until you respond.
          </div>
        )}

        {isSignedIn &&
          !loadingMembership &&
          myProjects.length === 0 &&
          pendingProposals.length > 0 && (
            <div className="mb-6 p-4 bg-yellow-100 border border-yellow-400 text-yellow-800 rounded">
              Your proposal &apos;{pendingProposals[0].projectName}&apos; is awaiting review, so you
              can&apos;t join another project while it&apos;s pending. If you&apos;d rather join an
              existing team, you can withdraw it in{' '}
              <Link href="/settings" className="underline font-medium">
                Settings
              </Link>
              .
            </div>
          )}

        {isSignedIn &&
          !loadingMembership &&
          membershipIncomplete &&
          myProjects.length === 0 &&
          pendingProposals.length === 0 && (
            <div className="mb-6 p-4 bg-yellow-100 border border-yellow-400 text-yellow-800 rounded">
              We couldn&apos;t verify your current project membership with GitHub, so joining is
              temporarily unavailable. Please refresh the page in a moment.
            </div>
          )}

        {loadingProjects ? (
          <p className="text-graphite-soft">Loading projects...</p>
        ) : projects.length === 0 ? (
          <p className="text-graphite-soft">No projects available yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                lead={leads.get(project.id)}
                onJoin={handleJoin}
                onLeave={handleLeave}
                membership={membershipFor(project)}
                joinLocked={busy}
                joining={joiningProjectId === project.id}
                leaving={leavingProjectId === project.id}
                error={cardError?.projectId === project.id ? cardError.message : undefined}
                onOpenSettings={
                  project.pointOfContact === firebaseUser?.uid
                    ? () => setSettingsFor(project)
                    : undefined
                }
              />
            ))}
          </div>
        )}
      </SectionContainer>
    </PageContainer>
  );
}
