import { joinProjectPath, splitProjectPath as splitClientPath } from '@openchamber/ui/src/lib/source-control/projectPath.ts';

export { joinProjectPath };
export function splitProjectPath(path: string) {
  const { owner, repo } = splitClientPath(path);
  return { owner, name: repo };
}
export function allowsTopLevelProjects(descriptor?: { repositoryPath?: string } | null) {
  return descriptor?.repositoryPath === 'path';
}
