import fs from 'node:fs';
import path from 'node:path';

const denyAccess = (): never => {
  const error: NodeJS.ErrnoException = new Error('Access to file denied');
  error.code = 'EACCES';
  throw error;
};

const isInside = (root: string, target: string): boolean => {
  const relative = path.relative(root, target);
  return relative === ''
    || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

const pathExists = (target: string): boolean => fs.lstatSync(target, { throwIfNoEntry: false }) !== undefined;

const resolveRealPath = (target: string): string => {
  const missing: string[] = [];
  let existing = target;
  while (!pathExists(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    missing.unshift(path.basename(existing));
    existing = parent;
  }
  let real: string;
  try {
    real = fs.realpathSync(existing);
  } catch {
    return denyAccess();
  }
  return missing.length > 0 ? path.join(real, ...missing) : real;
};

type ResolvedSkillFile = { root: string; fullPath: string };

const resolveSkillSupportingFilePath = (skillDir: string, relativePath: string): ResolvedSkillFile => {
  const root = fs.realpathSync(skillDir);
  const fullPath = path.resolve(root, relativePath);
  if (fullPath === root || !isInside(root, fullPath) || !isInside(root, resolveRealPath(fullPath))) {
    denyAccess();
  }
  return { root, fullPath };
};

export const assertSkillSupportingFilePath = (skillDir: string, relativePath: string): void => {
  resolveSkillSupportingFilePath(skillDir, relativePath);
};

export const readSkillSupportingFile = (skillDir: string, relativePath: string): string | null => {
  const { fullPath } = resolveSkillSupportingFilePath(skillDir, relativePath);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath, 'utf8');
};

export const writeSkillSupportingFile = (skillDir: string, relativePath: string, content: string): void => {
  const { fullPath } = resolveSkillSupportingFilePath(skillDir, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf8');
};

export const deleteSkillSupportingFile = (skillDir: string, relativePath: string): void => {
  const { root, fullPath } = resolveSkillSupportingFilePath(skillDir, relativePath);
  if (!pathExists(fullPath)) return;
  fs.unlinkSync(fullPath);
  let parentDir = path.dirname(fullPath);
  while (parentDir !== root && isInside(root, parentDir) && isInside(root, resolveRealPath(parentDir))) {
    try {
      if (fs.readdirSync(parentDir).length > 0) break;
      fs.rmdirSync(parentDir);
      parentDir = path.dirname(parentDir);
    } catch {
      break;
    }
  }
};
