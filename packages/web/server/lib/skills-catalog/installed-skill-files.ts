import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SKILL_INSTALLATION_MARKER = '.openchamber-installed';
const STAGED_DELETE = /^\.skill-deleted-[a-f0-9-]{36}-(.+)$/;

export const readSkillInstallationId = (directory: string) => {
  const file = path.join(directory, SKILL_INSTALLATION_MARKER);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.size > 64) throw new Error('Invalid installed skill marker');
  return fs.readFileSync(file, 'utf8');
};

export const installedSkillDigest = (directory: string) => {
  const hash = createHash('sha256');
  const walk = (root: string, prefix: string) => {
    for (const name of fs.readdirSync(root).sort()) {
      const file = path.join(root, name);
      const relative = `${prefix}${name}`;
      const stat = fs.lstatSync(file);
      if (stat.isDirectory()) walk(file, `${relative}/`);
      else if (stat.isFile()) hash.update(JSON.stringify([relative, stat.mode & 0o111, createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
      else throw new Error('Installed skill contains a non-file entry');
    }
  };
  walk(directory, '');
  return hash.digest('hex');
};

export const markSkillInstallation = (directory: string) => {
  const installationId = randomUUID();
  fs.writeFileSync(path.join(directory, SKILL_INSTALLATION_MARKER), installationId, { flag: 'wx', mode: 0o600 });
  return { installationId, contentDigest: installedSkillDigest(directory) };
};

export const removeSkillDirectories = (directories: string[], publish: () => void) => {
  const moves = new Map<string, string>();
  try {
    for (const directory of directories) {
      const name = Buffer.from(path.basename(directory)).toString('base64url');
      const hidden = path.join(path.dirname(directory), `.skill-deleted-${randomUUID()}-${name}`);
      fs.renameSync(directory, hidden);
      moves.set(directory, hidden);
    }
    publish();
  } catch (error) {
    for (const [directory, hidden] of moves) fs.renameSync(hidden, directory);
    throw error;
  }
  for (const hidden of moves.values()) fs.rmSync(hidden, { recursive: true, force: true });
};

export const restoreInterruptedSkillDelete = (root: string, entry: string, activeInstallations: Set<string>) => {
  const encoded = STAGED_DELETE.exec(entry)?.[1];
  if (!encoded) return false;
  const staged = path.join(root, entry);
  const installationId = readSkillInstallationId(staged);
  if (!installationId || !activeInstallations.has(installationId)) return false;
  const name = Buffer.from(encoded, 'base64url').toString('utf8');
  if (!name || name.startsWith('.') || /[\\/\0:]/.test(name) || Buffer.from(name).toString('base64url') !== encoded) {
    throw new Error('Invalid staged skill directory name');
  }
  const original = path.join(root, name);
  if (fs.lstatSync(original, { throwIfNoEntry: false })) throw new Error('Could not restore a staged skill because the original folder is occupied');
  fs.renameSync(staged, original);
  return true;
};
