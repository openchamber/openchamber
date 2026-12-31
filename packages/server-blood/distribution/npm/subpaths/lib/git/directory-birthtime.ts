import type { Stats } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { binding } from '../../native.js';
type Probe = typeof import('../../../contracts/lib/git/directory-birthtime.js').birthtimeHoldsStill;
const compare = binding<(before: Stats, after?: Stats) => boolean | null>('git.birthProbe');
export const birthtimeHoldsStill: Probe = async (io, paths, directory, snapshot) => {
  try {
    const before = snapshot ?? await io.stat(directory);
    if (compare(before) === false) return false;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await wait(10);
      const tmp = await io.mkdtemp(paths.join(directory, '.openchamber-birthtime-'));
      try { await io.rmdir(tmp); }
      catch (error) {
        if (tmp) await io.rmdir(tmp).catch(() => {});
        throw error;
      }
      const state = compare(before, await io.stat(directory));
      if (state !== null) return state;
    }
  } catch { return false; }
  return false;
};
