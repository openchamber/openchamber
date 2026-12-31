import { fileURLToPath } from 'node:url';
import type { materializeThemeAuthoringSkill as Materialize } from '../../../contracts/lib/appearance/theme-authoring.js';

export const THEME_AUTHORING_COMMAND = 'new-theme';
const source = fileURLToPath(new URL('./authoring/theme-skill.txt', import.meta.url));
export const materializeThemeAuthoringSkill: typeof Materialize = async ({ fsPromises: fs, path, instanceDir, themesDir }) => {
  const folder = path.join(instanceDir, 'skills', 'openchamber-themes');
  const target = path.join(folder, 'SKILL.md');
  await fs.mkdir(folder, { recursive: true });
  const contents = (await fs.readFile(source, 'utf8')).replaceAll('{{themesDir}}', themesDir);
  if (await fs.readFile(target, 'utf8').catch(() => null) !== contents) await fs.writeFile(target, contents, 'utf8');
  return { description: 'Make an OpenChamber theme', template: `Read ${target} and follow it to make this theme:\n\n$ARGUMENTS` };
};
