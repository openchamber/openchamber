import { binding } from '../../native.js';
import type { createHubProjects as create } from '../../../contracts/lib/nodes/hub-projects.js';

type Options<P> = Parameters<typeof create<P>>[0];
const cache = binding<<P>(state: Omit<Options<P>, 'now' | 'readPaths'> & { clock: () => number }) => {
  read(): Promise<P[]>;
  saved(paths: string[]): Promise<void> | undefined;
}>('spaces.hubProjects');

export function createHubProjects<P>({ readPaths, readProjects, onChange, now = Date.now }: Options<P>) {
  const { read, saved } = cache({ readProjects, onChange, clock: now });
  return { read, projectsSaved: async () => { await saved(await readPaths()); } };
}
