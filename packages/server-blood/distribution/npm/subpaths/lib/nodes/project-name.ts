import { binding } from '../../native.js';
import { atSamePathInRepository } from '../../node-session-keys.js';
import { parseNodeKey } from './paths.js';
import type * as API from '../../../contracts/lib/nodes/project-name.js';

export const HUB_PROJECTS_WAIT_MS = 1000;
type Projects = Parameters<typeof API.machineProjectName>[0];
const lookup = binding<(projects: Projects, directory: string) =>
  Pick<Projects[number], 'name' | 'identity' | 'prefix'>>('spaces.machineLookup');
export const machineProjectName: typeof API.machineProjectName = async (projects, read, directory) => {
  const { identity, prefix, name } = lookup(projects, parseNodeKey(directory)?.path ?? directory);
  if (!identity) return name;
  let timer: NodeJS.Timeout | undefined;
  const remote = await Promise.race([read(), new Promise<never[]>(done => {
    timer = setTimeout(() => done([]), HUB_PROJECTS_WAIT_MS);
  })]).catch(() => []).finally(() => clearTimeout(timer));
  const matching = remote.filter(item => item.identity === identity);
  return (matching.find(item => atSamePathInRepository(item.prefix, prefix)) ?? matching[0])?.name || name;
};
