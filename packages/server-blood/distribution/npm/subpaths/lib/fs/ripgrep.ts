import type * as contract from '../../../contracts/lib/fs/ripgrep.js';

const desktop: NodeJS.Process & { resourcesPath?: string } = process;
const packageName = '@vscode/ripgrep';
export const createRipgrepResolver: typeof contract.createRipgrepResolver = ({
  fs, path, resourcesPath = desktop.resourcesPath, buildSearchPath = () => process.env.PATH || '',
  loadPackagedBinaryPath = async () => (await import(packageName)).rgPath,
}) => {
  const name = process.platform === 'win32' ? 'rg.exe' : 'rg';
  let cached: string | null = null;
  function probe(file: string) {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) cached = file;
    } catch { return false; }
    return !!cached;
  }
  return {
    async resolveRipgrepBinary() {
      if (cached || (resourcesPath && probe(path.join(resourcesPath, 'ripgrep', name)))) return cached;
      const packaged = await Promise.resolve().then(loadPackagedBinaryPath).catch(() => null);
      if (packaged && probe(packaged)) return cached;
      for (const folder of buildSearchPath().split(path.delimiter)) {
        if (folder && probe(path.join(folder, name))) break;
      }
      return cached;
    },
  };
};
