import path from 'node:path';

type PluginFilesFs = Pick<typeof import('node:fs/promises'), 'mkdir' | 'readFile' | 'writeFile'>;

export const writeChangedPluginFiles = async (fsPromises: PluginFilesFs, directory: string, files: Readonly<Record<string, string>>): Promise<string> => {
  await fsPromises.mkdir(directory, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(directory, name);
    const current = await fsPromises.readFile(target, 'utf8').catch(() => null);
    if (current !== content) await fsPromises.writeFile(target, content, { mode: 0o600 });
  }
  return directory;
};
