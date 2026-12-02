export const PROCESS_TITLES = {
  server: 'OpenChamber Server',
  openCode: 'OpenCode',
  git: 'OpenChamber Git',
  files: 'OpenChamber Files',
  extension: 'OpenChamber Extension',
} as const;

export const titleArg = (title: string) => `--title=${title}`;

export const processTitleArgs = (title: string): string[] => (process.versions.bun ? [] : [titleArg(title)]);
