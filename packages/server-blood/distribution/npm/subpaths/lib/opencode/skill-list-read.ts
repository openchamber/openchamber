import { binding } from '../../native.js';
import { pathExists } from './skill-files.js';
import type { ListedSkill } from './skills.js';
import type * as API from '../../../contracts/lib/opencode/skill-list-read.js';

type Snapshot = { skills: ListedSkill[]; modelSkillIds: string[]; answeredAt: number };
type Cache = { known: Map<string, Snapshot>; shared?: ListedSkill[] };
type Answer = Awaited<ReturnType<ReturnType<typeof API.createOpenCodeSkillListReader>>>;
type List = Awaited<ReturnType<ReturnType<typeof API.createSkillListReader>>>;
const remember = binding<(cache: Cache, scope: string, skills: ListedSkill[], disk: Set<string>, now: number) => void>('core.skillsRemember');
const cached = binding<(own: Snapshot | undefined, rows: ListedSkill[], present: boolean[], late: boolean, now: number) => Answer>('core.skillsCached');
const list = binding<(api: Parameters<typeof API.createSkillListReader>[0], disk: ListedSkill[], response: Answer,
  directory: string | null) => List>('core.skillsList');

export const createOpenCodeSkillListReader: typeof API.createOpenCodeSkillListReader = (wait = 1000) => {
  const cache: Cache = { known: new Map() };
  return async (scope, read, disk) => {
    const names = new Set(disk.map(skill => skill.name));
    const request = read().then(rows => {
      if (rows) remember(cache, scope, rows, names, Date.now());
      return rows;
    });
    const own = cache.known.get(scope);
    const fallback = own?.skills ?? cache.shared;
    let timer: NodeJS.Timeout | undefined;
    let skills: ListedSkill[] | null | 'late';
    try {
      skills = fallback ? await Promise.race([request, new Promise<'late'>(resolve => {
        timer = setTimeout(resolve, wait, 'late');
      })]) : await request;
    } finally { clearTimeout(timer); }
    if (skills && skills !== 'late') return { skills, current: true, answered: true };
    const rows = fallback ?? [];
    const present = await Promise.all(rows.map(row => row.path === '<built-in>' || pathExists(row.path)));
    return cached(own, rows, present, skills === 'late', Date.now());
  };
};
export const createSkillListReader: typeof API.createSkillListReader = api => {
  const read = createOpenCodeSkillListReader();
  return async (scope, directory, request) => {
    const disk = await api.discoverSkills(directory);
    return list(api, disk, await read(scope, request, disk), directory);
  };
};
