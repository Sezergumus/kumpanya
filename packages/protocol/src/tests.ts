const FIXTURES = /(^|\/)(fixtures|__snapshots__)\//;
const TEST_FILES =
  /(^|\/)(tests?|__tests__|specs?|e2e|cypress)\/|\.(test|spec|cy)\.[a-z]+$|_(test|spec)\.[a-z]+$|(^|\/)(test_[^/]+|tests)\.py$|[a-z0-9](Tests?|Spec)\.(java|kt|cs|swift|scala|php)$/;
const CODE =
  /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|vue|svelte|py|go|rs|java|kt|scala|cs|fs|vb|rb|php|swift|dart|ex|exs|c|cc|cpp|h|hpp|m|lua|sh|ps1)$/i;

const clean = (file: string) => file.replaceAll('\\', '/');

export function isTestFile(file: string): boolean {
  return CODE.test(file) && TEST_FILES.test(clean(file)) && !FIXTURES.test(clean(file));
}

/** Code that tests can say something about, so no tests and no settings of tools. */
export function isTestableFile(file: string): boolean {
  return CODE.test(file) && !isTestFile(file) && !/\.config\.[a-z]+$|\.d\.ts$/i.test(file);
}

/** What a bot is asked to do in a project without tests. The user sees it before it is sent. */
export const FIRST_TESTS_PROMPT = `This project has no tests yet. Set them up with the usual tool for this kind of project and write the first ones.

- Start with the parts where a mistake would hurt most. A few good tests are better than many shallow ones.
- They must run with the standard command of the project, such as the "test" script in package.json, end by themselves and need no network.
- Do not change how the app behaves.
- Run them, then say what is covered and what is not.`;
