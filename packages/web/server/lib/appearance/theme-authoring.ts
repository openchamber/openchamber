import { fileURLToPath } from 'node:url';
import type fs from 'node:fs/promises';
import type nodePath from 'node:path';

export const THEME_AUTHORING_COMMAND = 'new-theme';

const SKILL_NAME = 'openchamber-themes';
const SKILL_SOURCE = fileURLToPath(new URL('./authoring/theme-skill.txt', import.meta.url));

export const materializeThemeAuthoringSkill = async ({ fsPromises, path, instanceDir, themesDir }: {
  fsPromises: Pick<typeof fs, 'mkdir' | 'readFile' | 'writeFile'>;
  path: Pick<typeof nodePath, 'join'>;
  instanceDir: string;
  themesDir: string;
}) => {
  const directory = path.join(instanceDir, 'skills', SKILL_NAME);
  const target = path.join(directory, 'SKILL.md');
  await fsPromises.mkdir(directory, { recursive: true });
  const skill = (await fsPromises.readFile(SKILL_SOURCE, 'utf8')).replaceAll('{{themesDir}}', themesDir);
  const current = await fsPromises.readFile(target, 'utf8').catch(() => null);
  if (current !== skill) await fsPromises.writeFile(target, skill, 'utf8');
  return {
    description: 'Make an OpenChamber theme',
    template: `Read ${target} and follow it to make this theme:\n\n$ARGUMENTS`,
  };
};
