import fs from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { binding } from '../../native.js';
import { hasErrorCode, hasErrorMessage, isJsonContainer, isJsonObject } from './input-guards.js';
import type { JsonObject, JsonValue } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/instructions.js';

const entries = (value: JsonValue | undefined) => Object.fromEntries(Object.entries(value ?? {}));
const update = binding<(store: JsonObject, id: string, key: string | null, text: string, copy: typeof entries) =>
  boolean>('spaces.instructionUpdate');
const lines = binding<(value: JsonObject | JsonValue[], keys: string[]) => string>('spaces.instructionLines');
function applies(root: string, directory: string | null) {
  if (root === '*') return true;
  if (directory === null) return false;
  const suffix = relative(root, directory);
  return !suffix.startsWith('..') && !isAbsolute(suffix);
}
export const createGuestInstructions: typeof API.createGuestInstructions = ({ dataDir, fsPromises = fs }) => {
  const file = join(dataDir, 'guest-instructions.json');
  let pending = Promise.resolve();
  async function read(): Promise<JsonObject> {
    try {
      const value: JsonValue = JSON.parse(await fsPromises.readFile(file, 'utf8'));
      return isJsonObject(value) ? value : {};
    } catch (error) {
      if (!hasErrorCode(error) || error.code !== 'ENOENT') {
        console.warn('[guest-instructions] the file could not be read:', hasErrorMessage(error) ? error.message ?? error : error);
      }
      return {};
    }
  }
  function write(id: string, directory: string | null, text: string) {
    const task = pending.then(async () => {
      const store = await read();
      if (!update(store, id, directory, text, entries)) return;
      const temporary = `${file}.tmp-${process.pid}-${Date.now()}`;
      await fsPromises.mkdir(dataDir, { recursive: true });
      await fsPromises.writeFile(temporary, `${JSON.stringify(store, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await fsPromises.rename(temporary, file);
    });
    pending = task.catch(() => undefined);
    return task;
  }
  return {
    set: (id, directory, text) => write(id, directory === null ? '*' : resolve(directory), text),
    remove: id => write(id, null, ''),
    async forDirectory(directory, guestIds) {
      if (!guestIds.size) return [];
      const store = await read();
      const path = directory ? resolve(directory) : null;
      return [...guestIds].sort().flatMap(guestId => {
        const value = store[guestId];
        if (!isJsonContainer(value)) return [];
        const keys = Object.keys(value).filter(root => applies(root, path))
          .sort((a, b) => a === '*' ? -1 : b === '*' ? 1 : a.length - b.length);
        const text = lines(value, keys);
        return text ? [{ guestId, text }] : [];
      });
    },
  };
};
