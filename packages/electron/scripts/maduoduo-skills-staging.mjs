import fs from 'node:fs';
import path from 'node:path';

export const SKILL_ENTRY = 'SKILL.md';

export const readBuildProfileId = ({ electronRoot, environment = process.env }) => {
  const profilePath = environment.MADUODUO_BUILD_CONFIG
    ? path.resolve(electronRoot, '..', '..', environment.MADUODUO_BUILD_CONFIG)
    : path.join(electronRoot, 'build-profiles', 'internal.json');
  const profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
  const id = typeof profile?.id === 'string' ? profile.id : '';
  if (!id) throw new Error(`[electron] Invalid Maduoduo build profile: ${profilePath}`);
  return id;
};

export const collectSkills = (root, label) => {
  const stat = fs.statSync(root, { throwIfNoEntry: false });
  if (!stat?.isDirectory()) return [];
  return fs.readdirSync(root).sort().map((name) => {
    const source = path.join(root, name);
    if (!fs.statSync(source).isDirectory() || !fs.existsSync(path.join(source, SKILL_ENTRY))) {
      throw new Error(`Invalid ${label} skill directory: ${name}`);
    }
    return { name, source };
  });
};

export const mergeSkills = (skills, internalSkills) => {
  const existing = new Set(skills.map((skill) => skill.name));
  for (const skill of internalSkills) {
    if (existing.has(skill.name)) {
      throw new Error(`Internal skill "${skill.name}" collides with a Maduoduo 1.0 skill`);
    }
    skills.push(skill);
  }
  return skills;
};

export const resolveV1SkillsRoot = (extractRoot) => {
  const candidates = [
    path.join(extractRoot, 'skills'),
    path.join(extractRoot, 'maduoduo', 'darwin', 'skills'),
  ];
  return candidates.find((candidate) => fs.statSync(candidate, { throwIfNoEntry: false })?.isDirectory()) ?? null;
};

export const stageSkills = (skills, outputRoot) => {
  fs.rmSync(outputRoot, { recursive: true, force: true });
  fs.mkdirSync(outputRoot, { recursive: true });
  for (const skill of skills) {
    fs.cpSync(skill.source, path.join(outputRoot, skill.name), { recursive: true });
  }
  return skills.length;
};
