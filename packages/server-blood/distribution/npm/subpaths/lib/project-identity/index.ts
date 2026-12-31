import { execFile } from 'node:child_process';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { whileReachable } from '../directory-reachability/while-reachable.js';
import { runGitCommand } from '../git/service.js';
import { projectConfigFileStemOf } from '../projects/project-id.js';
import { createGitIdentityProbe } from './git-probe.js';
import { createProjectIdentityRuntime } from './runtime.js';
import type { createNodeProjectIdentityRuntime as Create } from '../../../contracts/lib/project-identity/index.js';

function resolveSshHostName(alias: string) {
  return new Promise<string | null>(resolve => {
    execFile('ssh', ['-G', alias], { timeout: 3000, windowsHide: true }, (error, output) => {
      if (error) return resolve(null);
      const field = output.split(/\r?\n/).find(line => /^hostname /i.test(line));
      resolve(field?.slice(9).trim() || null);
    });
  });
}
async function statGitConfig(file: string) {
  try {
    const { mtimeMs, size } = await whileReachable(path.dirname(file), () => fsPromises.stat(file));
    return { path: file, mtimeMs, size };
  } catch { return null; }
}
export const createNodeProjectIdentityRuntime: typeof Create = ({ registryFilePath, projectsDirPath, adopters }) => {
  const { probe } = createGitIdentityProbe({
    runGit: (cwd, args, options) => runGitCommand(cwd, args, options),
    resolveSshHostName, realpath: directory => fsPromises.realpath(directory), statGitConfig, path,
  });
  return createProjectIdentityRuntime({
    registryFilePath, projectsDirPath, adopters, fsPromises, path, probe, statGitConfig, storageStemOf: projectConfigFileStemOf,
  });
};
