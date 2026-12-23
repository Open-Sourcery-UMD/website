'use client';

import { checkProjectName, proposeProject } from '@/lib/projectService';
import FormHeader from '@components/forms/FormHeader';
import FormSection from '@components/forms/FormSection';
import MultipleChoiceQuestion from '@components/forms/MultipleChoiceQuestion';
import SearchSelectQuestion from '@components/forms/SearchSelectQuestion';
import SelectMultipleQuestion from '@components/forms/SelectMultipleQuestion';
import SliderQuestion from '@components/forms/SliderQuestion';
import TextareaQuestion from '@components/forms/TextareaQuestion';
import TextQuestion from '@components/forms/TextQuestion';
import VerificationGate from '@components/VerificationGate';
import {
  MAX_TEAM_SIZE,
  MAX_TOPICS,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_DESCRIPTION_MIN,
  PROJECT_NAME_MAX,
  PROJECT_NAME_PATTERN,
  TECHNOLOGIES,
  TOPICS,
  YEAR_LABELS,
  formatYearRange,
} from '@data';
import { useUserProjects } from '@hooks/useUserProjects';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const PAGE_COUNT = 4;
const ALL_TECHNOLOGIES = TECHNOLOGIES.flatMap((group) => group.technologies);
const ALL_TOPICS = TOPICS.flatMap((group) => group.topics).sort((a, b) => a.localeCompare(b));
const SECTION_LABELS = ['Project Info', 'Team Settings', 'Technologies & Topics', 'Confirmation'];

const ProjectProposalForm = () => {
  const router = useRouter();
  const { projects: myProjects, pendingProposals, loading: loadingProjects } = useUserProjects();

  const [currentPage, setCurrentPage] = useState(1);
  const [errorMessage, setErrorMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const [projectName, setProjectName] = useState('');
  const [description, setDescription] = useState('');
  const [yearMin, setYearMin] = useState(0);
  const [yearMax, setYearMax] = useState(4);
  const [technologiesUsed, setTechnologiesUsed] = useState<string[]>([]);
  const [technologiesRequired, setTechnologiesRequired] = useState<string[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [maxTeamSize, setMaxTeamSize] = useState(6);

  const minYearOptions = YEAR_LABELS;
  const maxYearOptions = YEAR_LABELS.slice(yearMin);

  if (loadingProjects) {
    return <p className="mt-20 mb-40 text-center text-graphite-mute">Loading...</p>;
  }

  // One proposal at a time: a pending one is already a commitment to lead
  if (pendingProposals.length > 0) {
    return (
      <div className="flex flex-col items-center text-center justify-center px-10">
        <h1 className="mt-20 text-2xl">
          Your proposal &apos;{pendingProposals[0].projectName}&apos; is already awaiting review!
        </h1>
        <h2 className="mb-40 text-graphite-soft">
          You can withdraw it from your Settings page if you&apos;d like to propose something else.
        </h2>
      </div>
    );
  }

  if (myProjects.length > 0) {
    const projectNames = myProjects.map((project) => `'${project.projectName}'`);
    const projectList =
      projectNames.length === 1
        ? projectNames[0]
        : `${projectNames.slice(0, -1).join(', ')} and ${projectNames[projectNames.length - 1]}`;

    return (
      <div className="flex flex-col items-center text-center justify-center px-10">
        <h1 className="mt-20 text-2xl">
          You&apos;re already on the {projectList} project{myProjects.length > 1 ? 's' : ''}!
        </h1>
        <h2 className="mb-40 text-gray-500">
          You can only be a Developer on one project at a time.
        </h2>
      </div>
    );
  }

  const validatePage0 = async (): Promise<boolean> => {
    if (!projectName.trim()) {
      setErrorMessage('Project name is required.');
      return false;
    }
    if (!PROJECT_NAME_PATTERN.test(projectName)) {
      setErrorMessage(
        'Must be a valid GitHub repository name (lowercase letters, numbers, and hyphens only).'
      );
      return false;
    }
    if (description.trim().length < PROJECT_DESCRIPTION_MIN) {
      setErrorMessage(`Description must be at least ${PROJECT_DESCRIPTION_MIN} characters.`);
      return false;
    }
    try {
      await checkProjectName(projectName);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Please choose a different name.');
      return false;
    }
    return true;
  };

  const validatePage1 = (): boolean => {
    if (yearMin > yearMax) {
      setErrorMessage('Minimum year cannot be greater than maximum year.');
      return false;
    }
    return true;
  };

  const validatePage2 = (): boolean => {
    if (technologiesUsed.length === 0) {
      setErrorMessage('Select at least one technology used.');
      return false;
    }
    if (topics.length === 0) {
      setErrorMessage('Select at least one topic.');
      return false;
    }
    return true;
  };

  const handleNextPage = async () => {
    setErrorMessage('');
    setBusy(true);
    const isValid = currentPage === 1 ? await validatePage0() : validatePage1();
    setBusy(false);

    if (isValid) {
      setCurrentPage(currentPage + 1);
    }
  };

  const handlePreviousPage = () => {
    setCurrentPage(currentPage - 1);
    setErrorMessage('');
  };

  const handleSubmit = async () => {
    setErrorMessage('');
    if (!validatePage2()) return;

    setBusy(true);

    try {
      // The server checks it all again, stores it and emails the board
      await proposeProject({
        projectName,
        description,
        yearRange: [yearMin, yearMax],
        technologiesUsed,
        // One picked and then dropped from the project isn't required any more
        technologiesRequired: technologiesRequired.filter((tech) =>
          technologiesUsed.includes(tech)
        ),
        topics,
        maxTeamSize,
      });
      setCurrentPage(PAGE_COUNT);
    } catch (err) {
      console.error('Error submitting proposal:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Failed to submit proposal');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full flex justify-center px-4 py-12">
      <div className="y2k-frame mt-8 w-full max-w-2xl flex flex-col">
        <FormHeader
          title="Project Proposal"
          currPage={currentPage}
          pageCount={PAGE_COUNT}
          sectionLabels={SECTION_LABELS}
        />

        {/* Page 1: Project Info */}
        {currentPage === 1 && (
          <FormSection
            onNext={handleNextPage}
            busy={busy}
            submitText="Next"
            errorMessage={errorMessage}
          >
            <TextQuestion
              question="Project (Repository) Name"
              placeholder="my-awesome-project"
              maxLength={PROJECT_NAME_MAX}
              isRequired={true}
              value={projectName}
              onChange={setProjectName}
              validators={[
                (val) =>
                  !PROJECT_NAME_PATTERN.test(val) && val.length > 0
                    ? 'Must be a valid GitHub repository name (lowercase, hyphens only)'
                    : '',
              ]}
            />

            <TextareaQuestion
              question="Description"
              placeholder="Describe your project..."
              maxLength={PROJECT_DESCRIPTION_MAX}
              minLength={PROJECT_DESCRIPTION_MIN}
              rows={4}
              isRequired={true}
              value={description}
              onChange={setDescription}
            />
          </FormSection>
        )}

        {/* Page 2: Team Settings */}
        {currentPage === 2 && (
          <FormSection
            onBack={handlePreviousPage}
            onNext={handleNextPage}
            busy={busy}
            submitText="Next"
            errorMessage={errorMessage}
          >
            <MultipleChoiceQuestion
              question="Minimum Year"
              options={minYearOptions}
              isRequired={true}
              value={YEAR_LABELS[yearMin]}
              onChange={(val) => {
                const newMin = YEAR_LABELS.indexOf(val);
                setYearMin(newMin);

                // Ensure max never drops below new min
                if (yearMax < newMin) {
                  setYearMax(newMin);
                }
              }}
            />

            <MultipleChoiceQuestion
              question="Maximum Year"
              options={maxYearOptions}
              isRequired={true}
              value={YEAR_LABELS[yearMax]}
              onChange={(val) => {
                const newMax = YEAR_LABELS.indexOf(val);
                setYearMax(newMax);
              }}
            />

            <div className="text-center mt-[-2rem] mb-8">
              <p className="text-blue-600 font-semibold text-lg">
                {formatYearRange(yearMin, yearMax)}
              </p>
            </div>

            <SliderQuestion
              question="Maximum Team Size"
              minimum={1}
              maximum={MAX_TEAM_SIZE}
              value={maxTeamSize}
              onChange={setMaxTeamSize}
            />
            <p className="text-gray-500 text-sm -mt-8 mb-4">Including the project lead (you).</p>
          </FormSection>
        )}

        {/* Page 3: Technologies & Topics */}
        {currentPage === 3 && (
          <FormSection
            onBack={handlePreviousPage}
            onNext={handleSubmit}
            busy={busy}
            submitText={busy ? 'Submitting...' : 'Submit Proposal'}
            errorMessage={errorMessage}
          >
            <SelectMultipleQuestion
              question="Technologies Used"
              options={ALL_TECHNOLOGIES}
              maxSelected={ALL_TECHNOLOGIES.length}
              isRequired={true}
              value={technologiesUsed}
              onChange={setTechnologiesUsed}
            />
            <p className="text-gray-500 text-sm -mt-8 mb-8">
              Select all technologies that will be used in this project.
            </p>

            <SelectMultipleQuestion
              question="Technologies Required"
              options={technologiesUsed.length > 0 ? technologiesUsed : ALL_TECHNOLOGIES}
              maxSelected={
                technologiesUsed.length > 0 ? technologiesUsed.length : ALL_TECHNOLOGIES.length
              }
              isRequired={false}
              value={technologiesRequired}
              onChange={setTechnologiesRequired}
            />
            <p className="text-gray-500 text-sm -mt-8 mb-8">
              Technologies contributors are required to already know before joining. (We suggest
              being minimal with this.)
            </p>

            <SearchSelectQuestion
              question="Topics"
              placeholder="Search topics..."
              options={ALL_TOPICS}
              minSelected={1}
              maxSelected={MAX_TOPICS}
              value={topics}
              onChange={setTopics}
            />
            <p className="text-gray-500 text-sm -mt-8 mb-4">
              Topics help others discover your project.
            </p>
          </FormSection>
        )}

        {/* Page 4: Confirmation */}
        {currentPage === PAGE_COUNT && (
          <div className="w-full flex justify-center">
            <div className="w-full max-w-2xl bg-white rounded-br-2xl rounded-bl-2xl shadow-[0_0_10px_0_white] p-10 text-center">
              <h2 className="text-3xl font-semibold text-ycs-blue mb-4">Proposal Submitted!</h2>
              <p className="text-gray-700 mb-6">
                Your project &quot;{projectName}&quot; has been submitted for review. You will
                receive an email when it is approved and a repository is created.
              </p>
              <button
                onClick={() => router.push('/')}
                className="px-6 py-2.5 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 transition-colors duration-200"
              >
                Return Home
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default function ProjectProposalPage() {
  return (
    <VerificationGate>
      <ProjectProposalForm />
    </VerificationGate>
  );
}
