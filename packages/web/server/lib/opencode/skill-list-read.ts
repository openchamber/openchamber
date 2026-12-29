import { pathExists } from './skill-files.js';
import type { ListedSkill, discoverSkills, isManagedSkillPath, mergeDiscoveredSkills } from './skills.js';

const OPENCODE_WAIT_MS = 1_000;
const KNOWN_SCOPES_LIMIT = 256;
const KNOWN_CURRENT_MS = 60_000;

type Directory = string | null;
type ReadOpenCodeSkills = () => Promise<ListedSkill[] | null>;
interface SkillListDependencies {
  discoverSkills: typeof discoverSkills;
  mergeDiscoveredSkills: typeof mergeDiscoveredSkills;
  isManagedSkillPath: typeof isManagedSkillPath;
}

const listRow = (skill: ListedSkill, renamable: boolean) => {
  const row = {
    name: skill.name,
    path: skill.path,
    scope: skill.scope,
    source: skill.source,
    description: skill.description,
    sources: { md: { description: skill.description } },
    renamable,
  };
  return skill.id ? { id: skill.id, ...row } : row;
};

export const createOpenCodeSkillListReader = (waitMs = OPENCODE_WAIT_MS) => {
  const knownBeyondDisk = new Map<string, { skills: ListedSkill[]; modelSkillIds: string[]; answeredAt: number }>();
  let sharedBeyondDisk: ListedSkill[] | undefined;

  const remember = (scope: string, skills: ListedSkill[], modelSkillIds: string[]) => {
    sharedBeyondDisk = skills.filter((skill) => skill.scope === 'user' && !(skill.path === '<built-in>' && skill.name.includes(':')));
    knownBeyondDisk.delete(scope);
    knownBeyondDisk.set(scope, { skills, modelSkillIds, answeredAt: Date.now() });
    if (knownBeyondDisk.size <= KNOWN_SCOPES_LIMIT) return;
    const oldest = knownBeyondDisk.keys().next();
    if (!oldest.done) knownBeyondDisk.delete(oldest.value);
  };

  return async (scope: string, read: ReadOpenCodeSkills, onDisk: readonly ListedSkill[]) => {
    const diskNames = new Set(onDisk.map((skill) => skill.name));
    const request = read().then((skills) => {
      if (skills) {
        remember(scope, skills.flatMap((skill) => (diskNames.has(skill.name) ? [] : [{ ...skill, content: '' }])),
          skills.flatMap((skill) => skill.modelSkillId ? [skill.modelSkillId] : []));
      }
      return skills;
    });

    const ownKnown = knownBeyondDisk.get(scope);
    const known = ownKnown?.skills ?? sharedBeyondDisk;
    let skills: ListedSkill[] | null | 'late';
    if (known) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<'late'>((resolve) => { timer = setTimeout(resolve, waitMs, 'late'); });
      skills = await Promise.race([request, late]);
      clearTimeout(timer);
    } else {
      skills = await request;
    }
    if (skills && skills !== 'late') return { skills, current: true, answered: true };

    const remembered = known ?? [];
    const present = await Promise.all(remembered.map((skill) => skill.path === '<built-in>' || pathExists(skill.path)));
    return {
      skills: remembered.filter((_skill, index) => present[index]),
      modelSkillIds: ownKnown?.modelSkillIds,
      current: skills === 'late' && ownKnown !== undefined && Date.now() - ownKnown.answeredAt < KNOWN_CURRENT_MS,
      answered: false,
    };
  };
};

export const createSkillListReader = ({ discoverSkills, mergeDiscoveredSkills, isManagedSkillPath }: SkillListDependencies) => {
  const readOpenCodeSkillList = createOpenCodeSkillListReader();

  return async (scope: string, directory: Directory, readOpenCodeSkills: ReadOpenCodeSkills) => {
    const onDisk = await discoverSkills(directory);
    const openCode = await readOpenCodeSkillList(scope, readOpenCodeSkills, onDisk);
    const listed = openCode.answered
      ? mergeDiscoveredSkills(openCode.skills, onDisk)
      : mergeDiscoveredSkills(onDisk, openCode.skills);
    return {
      skills: listed.map((skill) => listRow(skill, isManagedSkillPath(skill.path, directory))),
      // Settings also includes disk-only entries. Only a full runtime answer can describe model guidance.
      modelSkillIds: openCode.answered
        ? openCode.skills.flatMap((skill) => skill.modelSkillId ? [skill.modelSkillId] : [])
        : openCode.modelSkillIds,
      complete: openCode.current,
    };
  };
};
