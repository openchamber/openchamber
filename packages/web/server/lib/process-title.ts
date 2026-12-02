import fs from 'node:fs';
import path from 'node:path';

export const PROCESS_TITLES = {
  server: 'OpenChamber Server',
  openCode: 'OpenCode',
  git: 'OpenChamber Git',
  files: 'OpenChamber Files',
  extension: 'OpenChamber Extension',
} as const;

export const titleArg = (title: string) => `--title=${title}`;

export const processTitleArgs = (title: string): string[] => (process.versions.bun ? [] : [titleArg(title)]);

const MAC_APP_EXECUTABLE = /^(.*\.app)\/Contents\/MacOS\/([^/]+)$/;

const macHelperExecutable = (execPath: string): string | null => {
  const match = MAC_APP_EXECUTABLE.exec(execPath);
  if (!match || match[1] === undefined || match[2] === undefined || / Helper(?: \(.+\))?$/.test(match[2])) return null;
  const helper = `${match[2]} Helper`;
  return path.posix.join(match[1], 'Contents', 'Frameworks', `${helper}.app`, 'Contents', 'MacOS', helper);
};

export const titledExecutable = (
  title: string,
  execPath: string = process.execPath,
  platform: NodeJS.Platform = process.platform,
  exists: (file: string) => boolean = fs.existsSync,
): string => {
  if (platform === 'darwin') {
    const helper = macHelperExecutable(execPath);
    return helper && exists(helper) ? helper : execPath;
  }
  if (platform !== 'win32') return execPath;
  const named = path.win32.join(path.win32.dirname(execPath), `${title}.exe`);
  return exists(named) ? named : execPath;
};
