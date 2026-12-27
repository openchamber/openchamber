import { parseNodeKey } from '../nodes/paths.js';
import { readCopy } from '../landing/git.js';

export const createProjects = () => {
  const known = new Map<string, Promise<string>>();
  const settled = new Map<string, string>();
  const read = (directory: string) => {
    const found = known.get(directory);
    if (found) return found;
    const reading = (parseNodeKey(directory) ? Promise.resolve(null) : readCopy(directory)).catch(() => null)
      .then((copy) => copy?.project ?? directory)
      .then((project) => {
        settled.set(directory, project);
        return project;
      });
    known.set(directory, reading);
    return reading;
  };
  return { read, now: (directory: string) => settled.get(directory) ?? null };
};
export type Projects = ReturnType<typeof createProjects>;
