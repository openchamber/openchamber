import { execFile } from 'node:child_process';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { whileReachable } from '../directory-reachability/while-reachable.js';
import { runGitCommand } from '../git/service.js';
import { projectConfigFileStemOf } from '../projects/project-id.js';
import { createGitIdentityProbe, type GitConfigStamp } from './git-probe.js';
import { createProjectIdentityRuntime, type StorageAdopter } from './runtime.js';

const SSH_TIMEOUT_MS = 3_000;

const resolveSshHostName = (alias: string) => new Promise<string | null>((resolve) => {
  execFile('ssh', ['-G', alias], { timeout: SSH_TIMEOUT_MS, windowsHide: true }, (error, stdout) => {
    if (error) return resolve(null);
    const line = String(stdout).split(/\r?\n/).find((entry) => entry.toLowerCase().startsWith('hostname '));
    resolve(line?.slice('hostname '.length).trim() || null);
  });
});

const statGitConfig = async (configPath: string): Promise<GitConfigStamp | null> => {
  try {
    const stat = await whileReachable(path.dirname(configPath), () => fsPromises.stat(configPath));
    return { path: configPath, mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return null;
  }
};

export const createNodeProjectIdentityRuntime = ({ registryFilePath, projectsDirPath, adopters }: {
  registryFilePath: string;
  projectsDirPath: string;
  adopters: StorageAdopter[];
}) => {
  const { probe } = createGitIdentityProbe({
    runGit: (cwd, args, { timeoutMs }) => runGitCommand(cwd, args, { timeoutMs }),
    resolveSshHostName,
    realpath: (value) => fsPromises.realpath(value),
    statGitConfig,
    path,
  });
  return createProjectIdentityRuntime({
    registryFilePath,
    projectsDirPath,
    fsPromises,
    path,
    probe,
    statGitConfig,
    storageStemOf: projectConfigFileStemOf,
    adopters,
  });
};

