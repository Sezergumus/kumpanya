import {
  findRisks,
  RISK_AREAS,
  RISK_LABELS,
  type OrchestrationSubtask,
  type RiskArea,
} from '@kumpanya/protocol';
import { listChangedFiles, readFileAt } from '../git/plan-merge.js';

const MAX_LISTED_FILES = 6;
/** Changes to these are nearly always about packages. */
const PACKAGE_LISTS = /(^|\/)(requirements[^/]*\.txt|go\.mod|cargo\.toml|pyproject\.toml|gemfile|composer\.json)$/i;

function packagesIn(manifest: string): string[] {
  try {
    const parsed = JSON.parse(manifest) as Record<string, object | undefined>;
    return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap(
      (kind) => Object.keys(parsed[kind] ?? {}),
    );
  } catch {
    return [];
  }
}

export interface UnplannedRisk {
  areas: RiskArea[];
  /** For the user, and later for the bot. */
  question: string;
}

/** Looks at what a job really changed, because its plan was only a promise. */
export async function findUnplannedRisk(
  folder: string,
  job: OrchestrationSubtask,
  base: string,
  work: string,
): Promise<UnplannedRisk | null> {
  const files = await listChangedFiles(folder, base, work);
  const riskOf = new Map<string, RiskArea[]>();
  for (const file of files) {
    const areas = findRisks([file]);
    if (/(^|\/)package\.json$/.test(file)) {
      const before = new Set(packagesIn(await readFileAt(folder, base, file)));
      const now = packagesIn(await readFileAt(folder, work, file));
      if (now.some((name) => !before.has(name))) areas.push('dependencies');
    } else if (PACKAGE_LISTS.test(file)) areas.push('dependencies');
    if (areas.length > 0) riskOf.set(file, areas);
  }
  const known = new Set([...(job.risks ?? []), ...(job.allowedRisks ?? [])]);
  const isNew = (area: RiskArea) => !known.has(area);
  const areas = RISK_AREAS.filter(
    (area) => isNew(area) && [...riskOf.values()].some((list) => list.includes(area)),
  );
  if (areas.length === 0) return null;

  const touched = [...riskOf].filter(([, list]) => list.some(isNew)).map(([file]) => file);
  const listed = touched.slice(0, MAX_LISTED_FILES).map((file) => `- \`${file}\``);
  if (touched.length > listed.length) listed.push(`- and ${touched.length - listed.length} more`);
  const names = new Intl.ListFormat('en').format(areas.map((area) => RISK_LABELS[area]));
  return {
    areas,
    question: `This job changed files for ${names}, which the plan did not mention:\n\n${listed.join('\n')}\n\nShould these changes stay?`,
  };
}
