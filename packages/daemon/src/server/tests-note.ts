/** Goes in front of the first message of a session, so that the tests grow with the project. */
export function growTestsNote(command?: string): string {
  const run = command ? `run \`${command}\`` : 'run them';
  return `If this project has tests and you add or change behavior, add or update the tests for it in the same style and ${run} before you finish. Text, style and settings need none. If it has no tests, do not set them up unless you are asked to.`;
}
