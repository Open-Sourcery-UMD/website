/** Semesters and daily caps turn over at midnight here */
export const CLUB_TIME_ZONE = 'America/New_York';

/** A moment's calendar date in the club's time zone. en-CA formats YYYY-MM-DD. */
function clubDateParts(instant: Date): { year: number; month: number; day: number } {
  const [year, month, day] = new Intl.DateTimeFormat('en-CA', {
    timeZone: CLUB_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(instant)
    .split('-')
    .map(Number);
  return { year, month: month - 1, day };
}

/** How far the club's clock sits from UTC at a given moment, in milliseconds */
function clubOffset(instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CLUB_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(instant));

  const field: Record<string, number> = {};
  for (const part of parts) field[part.type] = Number(part.value);

  const asIfUTC = Date.UTC(
    field.year,
    field.month - 1,
    field.day,
    field.hour % 24, // some platforms write midnight as hour 24
    field.minute,
    field.second
  );
  return asIfUTC - instant;
}

/** The instant midnight arrives in the club's time zone on a given date */
function clubMidnight(year: number, month: number, day: number): Date {
  const utcMidnight = Date.UTC(year, month, day);
  // Shift by the offset, then again by the offset where that lands, in case a
  // daylight saving change falls between the two
  const firstPass = utcMidnight - clubOffset(utcMidnight);
  return new Date(utcMidnight - clubOffset(firstPass));
}

/** `new Date("YYYY-MM-DD")` is midnight UTC, the evening before in Maryland */
export function clubDate(date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return clubMidnight(year, month - 1, day);
}

export function getSemesterStart(now: Date = new Date()): Date {
  const { year } = clubDateParts(now);

  if (now >= fallSemesterStart(year)) return fallSemesterStart(year);
  if (now >= springSemesterStart(year)) return springSemesterStart(year);
  return fallSemesterStart(year - 1);
}

/** Midnight on the day the fall semester starts, in the club's time zone */
function fallSemesterStart(year: number): Date {
  return clubMidnight(year, 7, 15); // August 15
}

/** Midnight on the day the spring semester starts */
function springSemesterStart(year: number): Date {
  return clubMidnight(year, 0, 15); // January 15
}

export function getCurrentSemester(now: Date = new Date()): string {
  const { year, month } = clubDateParts(getSemesterStart(now));
  return `${month === 7 ? 'Fall' : 'Spring'} ${year}`;
}

// Class standing, as used by a project's yearRange
export const YEAR_LABELS = [
  'Freshman',
  'Sophomore',
  'Junior',
  'Senior',
  'Grad Student',
];

const GRAD_STUDENT_STANDING = YEAR_LABELS.length - 1;

export const GRADUATE_STUDENT = 'Graduate Student';

// Graduation years offered: this year through this year + 5
const GRADUATION_YEAR_SPAN = 5;

export function getGraduationYearOptions(now: Date = new Date()): string[] {
  const startYear = now.getFullYear();
  const years: string[] = [];

  for (let year = startYear; year <= startYear + GRADUATION_YEAR_SPAN; year++) {
    years.push(String(year));
  }

  return [...years, GRADUATE_STUDENT];
}

function isGraduateStudent(graduationYear: string | null): boolean {
  return graduationYear === GRADUATE_STUDENT;
}

/** Named for the spring it ends in; rolls over when fall starts */
function getAcademicYear(now: Date = new Date()): number {
  const { year } = clubDateParts(now);
  return now >= fallSemesterStart(year) ? year + 1 : year;
}

/** Index into YEAR_LABELS, or null if the profile doesn't say */
export function getClassStanding(
  graduationYear: string | null,
  now: Date = new Date()
): number | null {
  if (!graduationYear) return null;
  if (isGraduateStudent(graduationYear)) return GRAD_STUDENT_STANDING;

  const year = Number(graduationYear);
  if (!Number.isFinite(year)) return null;

  const standing = getAcademicYear(now) + 3 - year;

  return Math.min(Math.max(standing, 0), GRAD_STUDENT_STANDING);
}

export function formatYearRange(min: number, max: number): string {
  if (min === max) {
    return YEAR_LABELS[min] === 'Freshman'
      ? 'Freshmen Only'
      : `${YEAR_LABELS[min]}s Only`;
  } else if (max === YEAR_LABELS.length - 1) {
    return YEAR_LABELS[min] === 'Freshman'
      ? 'Open to Any'
      : `${YEAR_LABELS[min]}s and Up`;
  }
  return `${YEAR_LABELS[min]} – ${YEAR_LABELS[max]}`;
}

/** Capped per semester so clicking never outweighs project work */
export const SHIELD_GEM_VALUE = 1;
export const SHIELD_GEMS_PER_DAY = 5;
export const SHIELD_GEMS_PER_SEMESTER = 100;

export const GEM_VALUES = {
  /** Hack Sessions and General Body Meetings */
  specialEvent: 50,
  /** Every other event - socials, workshops and so on */
  otherEvent: 30,
  /** Each issue opened in a project you're on */
  issueInOwnProject: 5,
  /** Each PR merged into a project you're on */
  prIntoOwnProject: 40,
  /** Each of a teammate's pull requests you review in your project */
  reviewOnTeammatePR: 15,
  /** Each PR merged into another Open Sourcery project (any org repository) */
  prIntoOtherProject: 60,
} as const;

/** Where the site lives, for links in emails and anywhere off-site */
export const SITE_URL = 'https://opensourcery.umd.edu';

export const DISCORD_INVITE_URL = 'https://discord.com/invite/BWvbpgskZT';

/** The board's inbox, for anything the site can't settle by itself */
export const CLUB_EMAIL = 'umdopensourcery@gmail.com';

/** Usernames go into GitHub API paths, where a slash or dot would change the request */
export function isGitHubUsername(username: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{0,38}$/i.test(username);
}

/** Proposed repository names: lowercase words joined by single hyphens */
export const PROJECT_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PROJECT_NAME_MAX = 100;
export const PROJECT_DESCRIPTION_MIN = 10;
export const PROJECT_DESCRIPTION_MAX = 350;
export const MAX_TOPICS = 20;

/** Events whose name marks them as one of the club's own working meetings */
const SPECIAL_EVENT_NAMES = ['hack session', 'gbm', 'general body meeting'];

/** What attending an event is worth, decided by its name */
export function eventGemValue(summary: string): number {
  const name = summary.toLowerCase();
  return SPECIAL_EVENT_NAMES.some((special) => name.includes(special))
    ? GEM_VALUES.specialEvent
    : GEM_VALUES.otherEvent;
}

/** Tiers apply in the order PRs merged; the last runs to the end of the semester */
export const PUBLIC_REPO_PR_TIERS = [
  { count: 5, gems: 15 },
  { count: 10, gems: 7 },
  { count: Infinity, gems: 3 },
] as const;

export function publicRepoPRValue(precedingCount: number): number {
  let remaining = precedingCount;
  for (const tier of PUBLIC_REPO_PR_TIERS) {
    if (remaining < tier.count) return tier.gems;
    remaining -= tier.count;
  }
  return PUBLIC_REPO_PR_TIERS[PUBLIC_REPO_PR_TIERS.length - 1].gems;
}

export function leadCannotLeaveMessage(projectName: string): string {
  return (
    `You're the Lead Developer of "${projectName}", so you can't leave it yet. ` +
    `Transfer leadership to another member first, or email ${CLUB_EMAIL} if nobody can take over.`
  );
}

/** Why a lead can't delete their account while their project is running */
export function leadCannotDeleteMessage(projectName: string): string {
  return (
    `You're the Lead Developer of "${projectName}", so you can't delete your account yet. ` +
    `Transfer leadership to another member first, or email ${CLUB_EMAIL} if nobody can take over.`
  );
}

/** A lead on their own can leave, which archives the project */
export function leavingProject(
  project: Pick<Project, 'projectName' | 'status'>,
  role: { isLead: boolean; isAlone: boolean }
): { allowed: boolean; archives: boolean; message: string } {
  const { projectName } = project;
  const leadsRunning = role.isLead && project.status !== 'ARCHIVED';

  if (leadsRunning && !role.isAlone) {
    return { allowed: false, archives: false, message: leadCannotLeaveMessage(projectName) };
  }

  return {
    allowed: true,
    archives: leadsRunning,
    message:
      `Are you sure you want to leave "${projectName}"? ` +
      (leadsRunning ? `You're the only one on it, so it will be archived. ` : '') +
      `This removes your access to its GitHub repository.`,
  };
}

interface TechnologyGroup {
  header: string,
  technologies: string[]
}

interface TopicGroup {
  header: string,
  topics: string[]
}

type projectStatus = 'PROPOSED' | 'IN_PROGRESS' | 'ARCHIVED';

export const MAX_TEAM_SIZE = 12;

export interface Project {
  id: string;
  projectName: string;
  /** The repository's own description, or the proposal's if it has none */
  description: string;
  /** The repository's description, refreshed daily. Null when it has none. */
  repositoryDescription?: string | null;
  yearRange: [number, number];
  technologiesUsed: string[];
  technologiesRequired: string[];
  topics: string[];
  maxTeamSize: number;
  currentTeamSize: number;
  repositoryName: string;
  pointOfContact: string;
  createdAt: Date;
  status: projectStatus;
}

export const TECHNOLOGIES: TechnologyGroup[] = [
  {
    header: 'Core Languages & Platforms',
    technologies: [
      'JavaScript',
      'TypeScript',
      'Python',
      'Java',
      'C',
      'C++',
      'Rust',
      'Go',
    ],
  },

  {
    header: 'Frontend & Mobile',
    technologies: [
      'React',
      'React Native',
      'Next.js',
      'HTML',
      'CSS',
    ],
  },

  {
    header: 'Backend & APIs',
    technologies: [
      'Node.js',
      'Express.js',
      'GraphQL',
    ],
  },

  {
    header: 'AI & Data',
    technologies: [
      'PyTorch',
      'Pandas',
      'Hugging Face'
    ],
  },

  {
    header: 'DevOps & Infra',
    technologies: [
      'Linux',
      'Docker',
      'Kubernetes',
      'Amazon Web Services (AWS)',
      'Google Cloud Platform (GCP)',
      'Microsoft Azure',
      'CI/CD',
      'Git/GitHub',
      'Jenkins'
    ],
  },

  {
    header: 'Databases',
    technologies: [
      'SQL',
      'NoSQL',
      'Firebase',
      'MongoDB',
      'Cassandra',
      'Apache Spark',
      'Redis'
    ],
  },
]

export const TOPICS: TopicGroup[] = [
  {
    header: 'Core Languages & Platforms',
    topics: [
      'javascript',
      'typescript',
      'python',
      'java',
      'c',
      'cpp',
      'rust',
      'go',
    ],
  },

  {
    header: 'Frontend & Mobile',
    topics: [
      'react',
      'react-native',
      'nextjs',
      'web',
      'website',
      'mobile',
      'accessibility',
      'ui-ux',
    ],
  },

  {
    header: 'Backend & APIs',
    topics: [
      'backend',
      'fullstack',
      'nodejs',
      'express',
      'rest-api',
      'graphql',
      'microservices',
    ],
  },

  {
    header: 'AI & Data',
    topics: [
      'machine-learning',
      'deep-learning',
      'nlp',
      'computer-vision',
      'generative-ai',
      'llms',
      'data-science',
      'data-visualization',
    ],
  },

  {
    header: 'Systems, Low-Level & Performance',
    topics: [
      'systems',
      'low-level',
      'operating-systems',
      'embedded',
      'iot',
      'robotics',
      'networking',
      'performance',
    ],
  },

  {
    header: 'DevOps & Infra',
    topics: [
      'linux',
      'docker',
      'kubernetes',
      'cloud',
      'aws',
      'gcp',
      'azure',
      'devops',
      'ci-cd',
    ],
  },

  {
    header: 'Databases',
    topics: [
      'database',
      'sql',
      'nosql',
    ],
  },

  {
    header: 'Security & Crypto',
    topics: [
      'security',
      'cybersecurity',
      'cryptography',
      'blockchain',
      'crypto',
      'web3',
    ],
  },

  {
    header: 'Real-World Domains',
    topics: [
      'healthcare',
      'food',
      'education',
      'finance',
      'fintech',
      'ecommerce',
      'gaming',
      'music',
      'sports',
      'mental-health',
      'agriculture',
      'sustainability',
      'climate',
      'transportation',
      'smart-cities',
      'social-good',
    ],
  },

  {
    header: 'Community & Learning',
    topics: [
      'open-source',
      'hackathon',
      'research',
      'class-project',
    ],
  },
]
