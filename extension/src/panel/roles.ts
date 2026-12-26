import type { StoredPost } from '../messages'
import { OTHERS } from './sites'

interface Role {
  name: string
  /** Words that name the role in a job's title. In a post's text a job word must follow them ("AI" and "engineer"). */
  words: string
  /** Words that name the role by themselves, also in a post's text. */
  alone?: string
}

/** In the order their buttons are shown. A job can have more than one role. */
const ROLES: readonly Role[] = [
  {
    name: 'Software Developer',
    words:
      'software(?! (?:test|qa|quality|sales))|full[ -]?stack|front[ -]?end|back[ -]?end|web dev(?:elopment)?|mobile app|app development|android|ios|java(?:script)?|typescript|python|react(?:\\.?js)?|angular|node(?:\\.?js)?|php|golang|flutter|product engineer|engineering manager|head of engineering|technical (?:lead|architect)|(?:founding|distinguished) engineer',
    alone: 'sde|swe|(?<!business )developers?|programmers?',
  },
  {
    name: 'AI/ML',
    words:
      'ai|ml|aiml|artificial intelligence|machine learning|deep learning|nlp|llms?|computer vision|gen(?:erative)?[ -]?ai|data science|reinforcement learning|research engineer|applied scientist',
    alone: 'data scientists?',
  },
  {
    name: 'Data',
    words: 'data analy(?:st|tics|sis)|data engineer(?:ing)?|data (?:platform|infra(?:structure)?)|data warehouse|business intelligence|power ?bi|etl|analytics',
    alone: 'data (?:analyst|engineer|scientist)s?|business analysts?|database administrators?',
  },
  {
    name: 'DevOps & Cloud',
    words: 'cloud|aws|azure|infrastructure|kubernetes|site reliability|platform engineer|systems? admin(?:istrator|istration)?|network(?:ing)? (?:engineer|admin(?:istrator)?)',
    alone: 'devops|sre',
  },
  {
    name: 'Testing',
    words: 'qa|test(?:ing)?|quality (?:assurance|analyst|engineer)',
    alone: 'sdet|testers?|qa engineers?',
  },
  {
    name: 'Cyber Security',
    words: 'cyber ?security|information security|infosec|application security|product security|penetration|soc|security (?:engineer|analyst|architect|manager)',
  },
  {
    name: 'Hardware',
    words: 'embedded|vlsi|fpga|asic|hardware|firmware|electronics|electrical|mechanical|robotics|civil engineer',
  },
  {
    name: 'Design',
    words: 'ui|ux|graphics?|product design|visual design|video edit(?:or|ing)|animat(?:or|ion)|interior design|designers?',
    alone: '(?:(?:ui|ux|graphic|product|visual|web|interior|fashion) )designers?|video editors?',
  },
  {
    name: 'Product & Project',
    words: 'product (?:manager|management|owner)|project manage(?:r|ment)|program(?:me)? manage(?:r|ment)|scrum master',
    alone: '(?:product|project|program) managers?|product owners?|scrum masters?',
  },
  {
    name: 'Marketing',
    words: 'marketing|seo|social media|brand|growth|public relations|content (?:writ(?:er|ing)|creat(?:or|ion)|strateg(?:y|ist))',
    alone: 'copywriters?|content writers?',
  },
  {
    name: 'Sales',
    words: 'sales|business development|bd[er]|sdr|account (?:executive|manage(?:r|ment))|telecall(?:er|ing)|partnerships?',
    alone: 'telecallers?',
  },
  {
    name: 'HR',
    words: 'hr|human resources?|recruit(?:er|ment|ing)|talent (?:acquisition|partner)|people (?:ops|operations|partner)',
  },
  {
    name: 'Finance',
    words: 'financ(?:e|ial)|account(?:ant|ing|s)|audit(?:or|ing)?|tax(?:ation)?|payroll|investment|banking|compliance',
    alone: 'accountants?|auditors?',
  },
  {
    name: 'Customer Support',
    words: 'customer (?:support|service|success|care|experience)|technical support|support (?:engineer|specialist|associate|executive)|help ?desk',
  },
  {
    name: 'Operations',
    words: 'operations|supply chain|logistics|procurement|data entry|office admin(?:istrator)?',
  },
]

const JOB_WORD =
  '(?:engineer|developer|programmer|scientist|researcher|analyst|architect|tester|designer|writer|editor|manager|lead|head|intern|internship|trainee|fresher|specialist|associate|executive|consultant|administrator|accountant|recruiter|role|position)s?'
const TEXT_LIMIT = 4000

const PATTERNS = ROLES.map(({ name, words, alone }) => {
  const either = (parts: (string | undefined)[]) => new RegExp(`(?<![\\w@.])(?:${parts.filter(Boolean).join('|')})(?!\\w)`, 'i')
  return {
    name,
    inTitle: either([words, alone]),
    // At most one other word between them: "AI/ML engineer", "Python backend developer".
    inText: either([`(?:${words})(?:[ /&-]+[\\w+#]+)?[ /&-]+${JOB_WORD}`, alone]),
  }
})

function rolesIn(text: string, where: 'inTitle' | 'inText'): string[] {
  return PATTERNS.filter((pattern) => pattern[where].test(text)).map(({ name }) => name)
}

/** The list is read again at every change while the scan goes on, so each text is looked at once. */
const cache = new Map<string, string[]>()
const MAX_CACHED = 1000

/** The roles a post is about, from its title, or from its text when it has none. "Others" when no role is known. */
export function rolesOf(post: StoredPost): string[] {
  const id = `${post.key}|${post.title ?? ''}|${post.text.length}`
  const cached = cache.get(id)
  if (cached) return cached
  // The title of a company page is "Careers", its jobs are in the text.
  const fromTitle = post.title && post.kind !== 'PAGE'
  const found = fromTitle ? rolesIn(post.title ?? '', 'inTitle') : rolesIn(post.text.slice(0, TEXT_LIMIT), 'inText')
  const roles = found.length > 0 ? found : [OTHERS]
  if (cache.size >= MAX_CACHED) cache.clear()
  cache.set(id, roles)
  return roles
}

export const ROLE_NAMES: readonly string[] = [...ROLES.map(({ name }) => name), OTHERS]
