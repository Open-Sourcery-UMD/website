'use client';

import { useState } from 'react';
import { FaChevronDown, FaChevronUp } from 'react-icons/fa';
import { useBodyScrollLock } from '@hooks/useBodyScrollLock';
import { useEscapeKey } from '@hooks/useEscapeKey';
import { MAX_TEAM_SIZE, Project, TECHNOLOGIES, YEAR_LABELS } from '@data';
import {
  ProjectTeamMember,
  transferProjectLeadership,
  updateProjectDetails,
} from '@/lib/projectService';

const ALL_TECHNOLOGIES = TECHNOLOGIES.flatMap((group) => group.technologies);

interface ProjectSettingsModalProps {
  project: Project;
  members: ProjectTeamMember[];
  currentUid: string;
  onClose: () => void;
  onSaved: () => void;
}

const Pill = ({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-3 py-1 rounded-full text-sm transition ${
      active
        ? 'y2k-button text-white font-medium'
        : 'bg-graphite/[0.06] text-graphite-soft hover:bg-graphite/10'
    }`}
  >
    {label}
  </button>
);

// Outside the component so it runs when the error appears, not on every render
function showError(element: HTMLDivElement | null) {
  element?.scrollIntoView({ block: 'center' });
}

const ProjectSettingsModal = ({
  project,
  members,
  currentUid,
  onClose,
  onSaved,
}: ProjectSettingsModalProps) => {
  const [technologiesUsed, setTechnologiesUsed] = useState<string[]>(
    project.technologiesUsed ?? []
  );
  const [technologiesRequired, setTechnologiesRequired] = useState<string[]>(
    project.technologiesRequired ?? []
  );
  const [yearMin, setYearMin] = useState(project.yearRange?.[0] ?? 0);
  const [yearMax, setYearMax] = useState(
    project.yearRange?.[1] ?? YEAR_LABELS.length - 1
  );

  // currentTeamSize can be stale, so it's only the fallback
  const teamFloor = Math.max(members.length || project.currentTeamSize, 1);
  const teamCeiling = Math.max(MAX_TEAM_SIZE, teamFloor);
  // Stepped rather than typed, so it can never be read mid-edit or land
  // outside the bounds. The server checks them again anyway.
  const [maxTeamSize, setMaxTeamSize] = useState(
    Math.min(Math.max(project.maxTeamSize, teamFloor), teamCeiling)
  );
  const step = (by: number) =>
    setMaxTeamSize((current) =>
      Math.min(Math.max(current + by, teamFloor), teamCeiling)
    );
  const [newLeadUid, setNewLeadUid] = useState('');

  // The page behind stays put while this is open
  useBodyScrollLock(true);

  const [saving, setSaving] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [error, setError] = useState('');
  useEscapeKey(!saving && !transferring, onClose);

  // Leadership can only go to an active member with an Open Sourcery account
  const otherMembers = members.filter(
    (member) =>
      member.uid !== currentUid && !member.pending && !member.gitHubOnly
  );

  const toggleUsed = (tech: string) => {
    setTechnologiesUsed((prev) =>
      prev.includes(tech) ? prev.filter((t) => t !== tech) : [...prev, tech]
    );
    // A technology that is no longer used can't stay a requirement
    setTechnologiesRequired((prev) => prev.filter((t) => t !== tech));
  };

  const toggleRequired = (tech: string) => {
    setTechnologiesRequired((prev) =>
      prev.includes(tech) ? prev.filter((t) => t !== tech) : [...prev, tech]
    );
  };

  const handleMinYearChange = (value: number) => {
    setYearMin(value);
    if (value > yearMax) setYearMax(value);
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');

    try {
      await updateProjectDetails(project.id, {
        technologiesRequired,
        technologiesUsed,
        yearRange: [yearMin, yearMax],
        maxTeamSize,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleTransfer = async () => {
    const newLead = otherMembers.find((member) => member.uid === newLeadUid);
    if (!newLead) return;

    const confirmed = window.confirm(
      `Make ${newLead.firstName} ${newLead.lastName} the Lead Developer of ` +
        `"${project.projectName}"? You will become a regular Developer and ` +
        `lose access to these settings.`
    );
    if (!confirmed) return;

    setTransferring(true);
    setError('');

    try {
      await transferProjectLeadership(project, newLeadUid);
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to transfer leadership.'
      );
    } finally {
      setTransferring(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-project-title"
        // dvh, so the browser's own bars don't push the dialog off screen;
        // overscroll-contain keeps a flick at either end from reaching the page
        className="w-full max-w-2xl max-h-[85dvh] overflow-y-auto overscroll-contain surface border rounded-xl p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-6">
          <div>
            <h3 id="edit-project-title" className="text-xl font-semibold text-graphite">Edit Project</h3>
            <p className="text-sm text-graphite-soft">{project.projectName}</p>
          </div>
          <button
            onClick={onClose}
            className="text-graphite-soft hover:text-graphite text-2xl leading-none"
            aria-label="Close"
          >
            &times;
          </button>
        </div>

        {/* Technologies used */}
        <div className="mb-6">
          <h4 className="text-graphite font-medium mb-1">Technologies</h4>
          <p className="text-xs text-graphite-mute mb-3">
            Everything the project uses. Mark the must-haves as required below.
          </p>
          <div className="flex flex-wrap gap-2">
            {ALL_TECHNOLOGIES.map((tech) => (
              <Pill
                key={tech}
                label={tech}
                active={technologiesUsed.includes(tech)}
                onClick={() => toggleUsed(tech)}
              />
            ))}
          </div>
        </div>

        {/* Required technologies */}
        <div className="mb-6">
          <h4 className="text-graphite font-medium mb-1">Required Technologies</h4>
          <p className="text-xs text-graphite-mute mb-3">
            Skills a developer needs before joining.
          </p>
          {technologiesUsed.length === 0 ? (
            <p className="text-sm text-graphite-mute">
              Select the technologies this project uses first.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {technologiesUsed.map((tech) => (
                <Pill
                  key={tech}
                  label={tech}
                  active={technologiesRequired.includes(tech)}
                  onClick={() => toggleRequired(tech)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Year range */}
        <div className="mb-6">
          <h4 className="text-graphite font-medium mb-3">Year Range</h4>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={yearMin}
              onChange={(event) => handleMinYearChange(Number(event.target.value))}
              className="select-field bg-graphite/[0.06] border border-black/10 text-graphite rounded-lg pl-3 pr-9 py-2 text-sm"
            >
              {YEAR_LABELS.map((label, index) => (
                <option key={label} value={index}>
                  {label}
                </option>
              ))}
            </select>
            <span className="text-graphite-mute">to</span>
            <select
              value={yearMax}
              onChange={(event) => setYearMax(Number(event.target.value))}
              className="select-field bg-graphite/[0.06] border border-black/10 text-graphite rounded-lg pl-3 pr-9 py-2 text-sm"
            >
              {YEAR_LABELS.slice(yearMin).map((label, index) => (
                <option key={label} value={index + yearMin}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Team size */}
        <div className="mb-6">
          <h4 className="text-graphite font-medium mb-1">Team Size</h4>
          <p className="text-xs text-graphite-mute mb-3">
            {teamFloor === teamCeiling
              ? `${teamFloor} on the team now, which is the most a project can have.`
              : `${teamFloor} on the team now; up to ${teamCeiling} allowed.`}
          </p>
          <div
            className={`inline-flex items-center gap-2 rounded-lg border border-black/10 bg-graphite/[0.06] py-1.5 pl-3 pr-1.5 ${
              teamFloor === teamCeiling ? 'opacity-50' : ''
            }`}
          >
            <span
              className="min-w-[1.25rem] text-center text-sm font-semibold text-graphite"
              aria-live="polite"
            >
              {maxTeamSize}
            </span>
            <span className="text-sm text-graphite-soft">
              {maxTeamSize === 1 ? 'Developer' : 'Developers'}
            </span>
            {/* Up and down rather than a text field: there's nothing to type
                that stepping can't reach, and no way to leave it invalid */}
            <span className="ml-1 flex flex-col">
              <button
                type="button"
                aria-label="One more spot"
                onClick={() => step(1)}
                disabled={maxTeamSize >= teamCeiling}
                className="rounded px-1 text-graphite-soft transition hover:text-graphite disabled:opacity-30"
              >
                <FaChevronUp size={9} />
              </button>
              <button
                type="button"
                aria-label="One fewer spot"
                onClick={() => step(-1)}
                disabled={maxTeamSize <= teamFloor}
                className="rounded px-1 text-graphite-soft transition hover:text-graphite disabled:opacity-30"
              >
                <FaChevronDown size={9} />
              </button>
            </span>
          </div>
        </div>

        {/* Transfer leadership */}
        <div className="mb-6 pt-6 border-t border-black/5">
          <h4 className="text-graphite font-medium mb-1">Transfer Leadership</h4>
          <p className="text-xs text-graphite-mute mb-3">
            Hand the Lead Developer role to another member of the team.
          </p>
          {otherMembers.length === 0 ? (
            <p className="text-sm text-graphite-mute">
              No other active developers with an Open Sourcery account are on
              this project yet.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={newLeadUid}
                onChange={(event) => setNewLeadUid(event.target.value)}
                className="select-field bg-graphite/[0.06] border border-black/10 text-graphite rounded-lg pl-3 pr-9 py-2 text-sm"
              >
                <option value="">Select a developer...</option>
                {otherMembers.map((member) => (
                  <option key={member.uid} value={member.uid}>
                    {member.firstName} {member.lastName}
                  </option>
                ))}
              </select>
              <button
                onClick={handleTransfer}
                disabled={!newLeadUid || transferring}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-red-500/90 text-graphite hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                {transferring ? 'Transferring...' : 'Transfer'}
              </button>
            </div>
          )}
        </div>

        {/* Beside the buttons that cause it: the top of the dialog is usually
            scrolled away by the time either is pressed */}
        {error && (
          <div
            ref={showError}
            role="alert"
            className="mb-4 p-3 rounded-lg bg-red-50 border border-red-300 text-red-700 text-sm"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3">
          <button
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-graphite/[0.06] text-graphite-soft hover:bg-graphite/10 disabled:opacity-50 transition"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || technologiesUsed.length === 0}
            className="px-4 py-2 rounded-lg text-sm font-semibold y2k-button text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ProjectSettingsModal;
