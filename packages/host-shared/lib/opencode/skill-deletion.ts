import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { InstalledSourceEntry } from '../skills-catalog/installed-sources.js';

type Location = {
  scope: 'user' | 'project';
  source: 'opencode' | 'claude' | 'agents';
  installationId?: string | undefined;
};

export function selectedSkillDirectory(location: Location, name: string, project: string | null | undefined, config: string) {
  const id = location.installationId;
  if (!id?.startsWith('root:')) return null;
  const bases = location.scope === 'user'
    ? [{ base: config, prefix: '' }, { base: os.homedir(), prefix: '.opencode' }]
    : project ? [{ base: project, prefix: '.opencode' }] : [];
  if (location.source === 'opencode') {
    for (const { base, prefix } of bases) {
      for (const folder of ['skills', 'skill']) {
        const root = path.resolve(base, prefix, folder);
        if (`root:${root.split(path.sep).join('/')}` !== id) continue;
        const directory = path.join(root, name);
        if (path.dirname(directory) !== root || fs.realpathSync(directory) !== path.join(fs.realpathSync(base), prefix, folder, name)
          || !fs.existsSync(path.join(directory, 'SKILL.md'))) throw new Error('Invalid skill directory');
        return directory;
      }
    }
  }
  throw new Error('Invalid skill root');
}

export function defaultSkillDeletionDirectory(name: string, project: string | undefined, location: Location, config: string) {
  const { scope, source } = location;
  const base = scope === 'project' ? project : source === 'opencode' ? config : os.homedir();
  if (!base) throw new Error('Project directory is required');
  const anchor = fs.realpathSync(base);
  const parent = scope === 'user' && source === 'opencode' ? anchor : path.join(anchor, `.${source}`);
  const roots = [path.join(parent, 'skills')];
  if (source === 'opencode') roots.push(path.join(parent, 'skill'));
  const root = roots.find(candidate => fs.existsSync(path.join(candidate, name, 'SKILL.md')));
  if (!root) throw new Error(`Skill "${name}" not found`);
  const directory = path.resolve(root, name);
  if (path.dirname(directory) !== root || fs.realpathSync(root) !== root || fs.realpathSync(directory) !== directory) {
    throw new Error('Invalid skill directory');
  }
  return directory;
}

export function retainedSkillSources(location: Location | undefined, id: string | null, project?: string | null) {
  if (!location) return undefined;
  return (entry: InstalledSourceEntry) => id ? entry.installationId !== id
    : location.installationId?.startsWith('root:') || entry.scope !== location.scope || entry.source !== location.source
      || (location.scope === 'project' && entry.directory !== project);
}
