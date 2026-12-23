import type { Metadata } from 'next';
import ProjectProposalPage from './ProjectProposalPage';

export const metadata: Metadata = {
  title: 'Start a Project | Open Sourcery',
};

export default function Page() {
  return <ProjectProposalPage />;
}
