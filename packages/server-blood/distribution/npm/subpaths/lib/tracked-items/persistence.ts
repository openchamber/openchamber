import fsPromises from 'node:fs/promises';
import { join } from 'node:path';
import { binding } from '../../native.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { parseTrackedItem } from './items.js';
import type { TrackedItemState } from '../../../contracts/lib/tracked-items/contracts.js';
import type { createTrackedItemsPersistence as Create } from '../../../contracts/lib/tracked-items/persistence.js';

const decode = binding<(text: string, parser: typeof parseTrackedItem) => TrackedItemState[]>('tracked.restore');
export const createTrackedItemsPersistence: typeof Create = ({ dataDir, fs = fsPromises }) => {
  const file = join(dataDir, 'tracked-items.json');
  return {
    async load() {
      let raw;
      try { raw = await fs.readFile(file, 'utf8'); }
      catch (error) {
        if (controlErrorFields(error)?.code === 'ENOENT') return [];
        throw error;
      }
      return decode(raw, parseTrackedItem);
    },
    async save(items) {
      const temp = `${file}.${process.pid}.tmp`;
      await fs.writeFile(temp, JSON.stringify({ version: 1, items }), 'utf8');
      await fs.rename(temp, file);
    },
  };
};
