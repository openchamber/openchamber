import { watch, type FSWatcher } from 'node:fs';
import { lstat, mkdir, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { binding } from '../../native.js';
import { briefDirection } from './brief-document.js';
import type * as API from '../../../contracts/lib/session-lead/brief-store.js';
export type { LeadBriefStore } from '../../../contracts/lib/session-lead/brief-store.js';

const valid = /^[A-Za-z0-9_-]{4,128}$/;
const files = binding<(id: string, rule: RegExp, required: boolean) => string[]>('lead.files');
const event = binding<(name: string, rule: RegExp) => [string, boolean] | null>('lead.fileEvent');
async function read(file: string) {
  try {
    if (!(await lstat(file)).isFile()) throw new Error('Expected a regular Markdown file');
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}
function observe(root: string, changed: Parameters<API.LeadBriefStore['observe']>[0]) {
  const timers = new Map<string, NodeJS.Timeout>();
  let watcher: FSWatcher | undefined;
  let closed = false;
  async function start() {
    if (closed || watcher) return;
    await mkdir(root, { mode: 0o700, recursive: true });
    if (closed || watcher) return;
    watcher = watch(root, { persistent: false }, (_, file) => {
      if (!file) return;
      const args = event(file, valid);
      if (!args) return;
      clearTimeout(timers.get(file));
      timers.set(file, setTimeout(() => {
        timers.delete(file);
        void changed(...args).catch(error => console.warn('[session-lead] File refresh failed:', error.message));
      }, 40));
    });
    watcher.on('error', error => {
      watcher?.close();
      watcher = undefined;
      console.warn('[session-lead] File watch failed:', error.message);
    });
  }
  function stop() {
    closed = true;
    watcher?.close();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  }
  return { start, stop };
}
export const createLeadBriefStore: typeof API.createLeadBriefStore = ({ dataDir }) => {
  const root = resolve(dataDir, 'leads');
  const pathOf = (id: string) => join(root, files(id, valid, true)[0]);
  const teamPathOf = (id: string) => join(root, files(id, valid, true)[1]);
  return {
    pathOf, teamPathOf,
    readTeamRules: id => read(teamPathOf(id)), readRaw: id => read(pathOf(id)),
    async read(id) {
      const body = await read(pathOf(id));
      return body === null ? null : briefDirection(body);
    },
    async remove(id) {
      await Promise.all(files(id, valid, false).map(name => rm(join(root, name), { force: true })));
    },
    observe: changed => observe(root, changed),
  };
};
