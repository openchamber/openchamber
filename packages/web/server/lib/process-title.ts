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

export const titledExecutable = (
  title: string,
  execPath: string = process.execPath,
  platform: NodeJS.Platform = process.platform,
  exists: (file: string) => boolean = fs.existsSync,
): string => {
  if (platform !== 'win32') return execPath;
  const named = path.win32.join(path.win32.dirname(execPath), `${title}.exe`);
  return exists(named) ? named : execPath;
};
