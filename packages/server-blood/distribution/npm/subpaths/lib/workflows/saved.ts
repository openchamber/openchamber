import { createHash } from 'node:crypto';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { hasErrorCode } from '../guests/input-guards.js';
import { parseWorkflowScript } from './script.js';
import type { createSavedWorkflows as Create } from '../../../contracts/lib/workflows/saved.js';

const valid = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const savedFingerprint = (script: string) => createHash('sha256').update(script).digest('hex');
export const createSavedWorkflows: typeof Create = ({ fsPromises: fs, path }) => {
  const folder = path.join('.openchamber', 'workflows');
  const pathOf = (directory: string, name: string) => path.join(directory, folder, `${name}.js`);
  async function read(directory: string, name: string) {
    if (!valid.test(name)) throw new OpenChamberControlError('name is a saved workflow name such as audit-routes', 400);
    try { return await fs.readFile(pathOf(directory, name), 'utf8'); } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') {
        throw new OpenChamberControlError(`No saved workflow ${name} in ${folder}`, 404);
      }
      throw error;
    }
  }
  async function list(directory: string) {
    const root = path.join(directory, folder);
    const names = await fs.readdir(root).catch(() => []);
    const files: Awaited<ReturnType<ReturnType<typeof Create>['list']>> = [];
    for (const file of names.filter(entry => entry.endsWith('.js')).sort()) {
      const script = await fs.readFile(path.join(root, file), 'utf8').catch(() => null);
      const name = file.slice(0, -3);
      if (script === null || !valid.test(name)) continue;
      try { files.push({ name, script, parsed: parseWorkflowScript(script) }); } catch (error) {
        files.push({ name, script, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return files;
  }
  return { pathOf, read, list };
};
