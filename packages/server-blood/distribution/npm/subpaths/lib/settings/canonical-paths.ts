import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { binding } from '../../native.js';
import { directoryReachability } from '../directory-reachability/index.js';
import type { CanonicalPathsDependencies } from '../../../contracts/lib/settings/canonical-paths.js';

type Listings = Map<string, Promise<string[] | null>>;
const findEntry = binding<(names: string[] | null, part: string) => string | null>('preferences.caseEntry');

export function createCanonicalPaths({
  path: paths, realpath, readdir, checkDirectory, platform, refreshWaitMs = 500,
}: CanonicalPathsDependencies) {
  const resolved = new Map<string, string>();
  const jobs = new Map<string, Promise<void>>();
  const latest = new Map<string, symbol>();
  let queue = Promise.resolve();
  let stalled = false;

  async function recover(file: string, listings: Listings) {
    if (platform !== 'darwin' && platform !== 'win32') return file;
    const root = /^(?:[a-z]:[\\/]|\/)/i.exec(file)?.[0];
    if (!root) return file;
    let dir = root;
    for (const part of file.slice(root.length).split(platform === 'win32' ? /[\\/]/ : '/')) {
      if (!part) continue;
      const read = listings.get(dir) ?? readdir(dir).catch(() => null);
      listings.set(dir, read);
      const name = findEntry(await read, part);
      if (!name) return file;
      dir = paths.join(dir, name);
    }
    return dir;
  }

  async function lookup(file: string, listings: Listings) {
    const token = Symbol();
    latest.set(file, token);
    const target = await realpath(file).catch(() => null);
    const value = target === null ? null : await recover(target, listings);
    if (latest.get(file) !== token) return;
    if (value === null) resolved.delete(file);
    else resolved.set(file, value);
  }

  function schedule(file: string, listings: Listings) {
    const pending = jobs.get(file);
    if (pending) return pending;
    const work = checkDirectory(file).then(state => {
      if (state === 'unreachable') {
        latest.delete(file);
        return;
      }
      queue = queue.then(async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([lookup(file, listings), new Promise<void>(done => {
            timer = setTimeout(done, 3000);
            timer.unref?.();
          })]);
        } finally {
          clearTimeout(timer);
        }
      });
      return queue;
    }).finally(() => { jobs.delete(file); });
    jobs.set(file, work);
    return work;
  }

  async function refresh(values: Iterable<string>) {
    const listings: Listings = new Map();
    const batch = [...new Set(values)].filter(file => typeof file === 'string' && file);
    const finished = Promise.all(batch.map(file => schedule(file, listings)));
    if (stalled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([finished, new Promise<void>(done => {
        timer = setTimeout(() => {
          stalled = true;
          void finished.then(() => { stalled = false; });
          done();
        }, refreshWaitMs);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }
  return { of: (file: string) => resolved.get(file) ?? file, refresh };
}

export const createServerCanonicalPaths = () => createCanonicalPaths({
  path, platform: process.platform, realpath: promisify(fs.realpath),
  readdir: dir => fs.promises.readdir(dir), checkDirectory: directoryReachability.check,
});
