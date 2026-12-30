import type { Orchestration } from './domain.js';

/** Areas where a mistake costs more than the time to do it again. */
export const RISK_AREAS = [
  'database',
  'access',
  'payments',
  'secrets',
  'release',
  'deletion',
  'dependencies',
] as const;
export type RiskArea = (typeof RISK_AREAS)[number];

export const RISK_LABELS: Record<RiskArea, string> = {
  database: 'the database structure',
  access: 'sign-in and permissions',
  payments: 'payments',
  secrets: 'keys and secrets',
  release: 'release and deployment settings',
  deletion: 'deleting data',
  dependencies: 'new packages',
};

/** A plan with more jobs than this is big, also without any risk. */
export const MAX_SMALL_PLAN_JOBS = 3;

const DOCS = /\.(md|mdx|txt|png|jpe?g|gif|svg|webp|ico)$/;
const TESTS = /(^|\/)(tests?|__tests__|e2e|fixtures)\/|\.(test|spec)\.[a-z]+$|_test\.[a-z]+$/;

const PATHS: [area: RiskArea, pattern: RegExp][] = [
  ['database', /(^|\/)(migrations?|prisma|drizzle|alembic)\/|\.(sql|prisma)$|(^|\/)schema\.rb$/],
  [
    'access',
    /(^|[/._-])(auth|oauth2?|authentication|authorization|login|logout|sign-?in|sign-?up|passwords?|permissions?|rbac|jwt)([/._-]|$)/,
  ],
  ['payments', /(^|[/._-])(payments?|billing|checkout|stripe|paypal|iyzico|invoices?)([/._-]|$)/],
  ['secrets', /(^|\/)\.env(\.(?!example|sample|template)[^/]*)?$|(^|[/._-])(secrets?|credentials?)([/._-]|$)|\.(pem|key|p12|pfx)$/],
  [
    'release',
    /(^|\/)\.github\/workflows\/|(^|\/)(\.gitlab-ci\.yml|dockerfile[^/]*|docker-compose[^/]*|vercel\.json|netlify\.toml|fly\.toml|wrangler\.(toml|jsonc?)|procfile)$|\.tf$|(^|\/)(k8s|helm|terraform|deploy)\//,
  ],
];

/**
 * The areas that files belong to, judged by their names alone. New packages need a look into the
 * file, and commands that act outside the folder leave no trace here.
 */
export function findRisks(files: readonly string[]): RiskArea[] {
  const found = new Set<RiskArea>();
  for (const file of files) {
    // "userLogin.ts" and "user-login.ts" mean the same.
    const name = file
      .replaceAll('\\', '/')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .toLowerCase();
    if (DOCS.test(name) || TESTS.test(name)) continue;
    for (const [area, pattern] of PATHS) if (pattern.test(name)) found.add(area);
  }
  return RISK_AREAS.filter((area) => found.has(area));
}

export interface ApprovalReasons {
  risks: RiskArea[];
  tooManyJobs: boolean;
  /** What the planner had to guess. */
  assumptions: string[];
  /** One of these is enough to ask the user first. */
  isBig: boolean;
}

export function getApprovalReasons(
  plan: Pick<Orchestration, 'subtasks' | 'assumptions'>,
): ApprovalReasons {
  const risks = RISK_AREAS.filter((area) => plan.subtasks.some((s) => s.risks?.includes(area)));
  const tooManyJobs = plan.subtasks.length > MAX_SMALL_PLAN_JOBS;
  const { assumptions } = plan;
  return {
    risks,
    tooManyJobs,
    assumptions,
    isBig: risks.length > 0 || tooManyJobs || assumptions.length > 0,
  };
}
