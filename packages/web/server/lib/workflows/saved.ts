import crypto from 'node:crypto';
import type fs from 'node:fs/promises';
import type pathModule from 'node:path';

import { OpenChamberControlError } from '../openchamber-control/error.js';
import { hasErrorCode } from './contracts.js';
import { parseWorkflowScript } from './script.js';
import type { WorkflowScript } from './script.js';

const SAVED_DIRECTORY = ['.openchamber', 'workflows'];
const SAVED_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

type SavedWorkflowFile = { name: string; script: string } & ({ parsed: WorkflowScript } | { error: string });

export const savedFingerprint = (script: string) => crypto.createHash('sha256').update(script).digest('hex');

export const createSavedWorkflows = ({ fsPromises, path }: {
  fsPromises: Pick<typeof fs, 'readFile' | 'readdir'>;
  path: Pick<typeof pathModule, 'join'>;
}) => {
  const folderOf = (directory: string) => path.join(directory, ...SAVED_DIRECTORY);
  const pathOf = (directory: string, name: string) => path.join(folderOf(directory), `${name}.js`);

  const read = async (directory: string, name: string) => {
    if (!SAVED_NAME.test(name)) throw new OpenChamberControlError('name is a saved workflow name such as audit-routes', 400);
    try {
      return await fsPromises.readFile(pathOf(directory, name), 'utf8');
    } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') throw new OpenChamberControlError(`No saved workflow ${name} in ${path.join(...SAVED_DIRECTORY)}`, 404);
      throw error;
    }
  };

  const list = async (directory: string): Promise<SavedWorkflowFile[]> => {
    const folder = folderOf(directory);
    const names = await fsPromises.readdir(folder).catch(() => []);
    const files: SavedWorkflowFile[] = [];
    for (const file of names.filter((name) => name.endsWith('.js')).sort()) {
      const script = await fsPromises.readFile(path.join(folder, file), 'utf8').catch(() => null);
      const name = file.slice(0, -3);
      if (script === null || !SAVED_NAME.test(name)) continue;
      try {
        files.push({ name, script, parsed: parseWorkflowScript(script) });
      } catch (error) {
        files.push({ name, script, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return files;
  };

  return { pathOf, read, list };
};
