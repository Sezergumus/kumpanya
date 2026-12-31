// Prints the section of a version from CHANGELOG.md and stops the release when something is missing.
import fs from 'node:fs';

const version = (process.argv[2] ?? '').replace(/^v/, '');
const app = JSON.parse(fs.readFileSync('apps/desktop/package.json', 'utf8'));
if (app.version !== version) {
  console.error(`The tag says ${version}, apps/desktop/package.json says ${app.version}.`);
  process.exit(1);
}
const sections = fs.readFileSync('CHANGELOG.md', 'utf8').split(/^## +/m).slice(1);
const section = sections[0] ?? '';
const [title, ...lines] = section.split(/\r?\n/);
const notes = lines.join('\n').trim();
if (title.trim() !== version || !notes) {
  console.error(`The first section of CHANGELOG.md must be ${version} and must not be empty.`);
  process.exit(1);
}
console.log(notes);
