import { registerHooks } from 'node:module';
import { spawnGit } from '../git-process/index.js';

declare global {
  var openchamberGitSpawn: typeof spawnGit | undefined;
  var openchamberSimpleGitRouted: boolean | undefined;
}

const entry = import.meta.resolve('simple-git');
globalThis.openchamberGitSpawn = spawnGit;
const hooks = process.versions.bun ? undefined : registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === entry && (specifier === 'child_process' || specifier === 'node:child_process')) {
      globalThis.openchamberSimpleGitRouted = true;
      const bridge = `export * from 'node:child_process';
        export const spawn = (...args) => globalThis.openchamberGitSpawn(...args);`;
      return next(`data:text/javascript,${encodeURIComponent(bridge)}`, context);
    }
    return next(specifier, context);
  },
});

async function load() {
  try {
    return await import(entry);
  } finally {
    hooks?.deregister();
  }
}

export const { simpleGit } = await load();
export const simpleGitSpawnsThroughHelper = globalThis.openchamberSimpleGitRouted === true;
if (hooks && !simpleGitSpawnsThroughHelper) {
  console.warn('[git] simple-git was loaded before its git processes could move to the helper; git runs in the server process');
}
