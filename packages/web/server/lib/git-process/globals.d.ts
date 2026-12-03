import type { GitProcess, GitSpawnOptions } from './index.js';

declare global {
  var openchamberGitSpawn: ((file: string, args: readonly string[], options?: GitSpawnOptions) => GitProcess) | undefined;
  var openchamberSimpleGitRouted: boolean | undefined;
}
