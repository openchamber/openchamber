import { watch, type FSWatcher } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { briefDirection } from './brief-document.js';

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{4,128}$/;
const missingFileSchema = z.object({ code: z.literal('ENOENT') });

export const createLeadBriefStore = ({ dataDir }: { dataDir: string }) => {
  const directory = path.resolve(dataDir, 'leads');
  const fileOf = (sessionId: string, suffix: string) => {
    if (!SESSION_ID_PATTERN.test(sessionId)) throw new Error(`Not a session id: ${sessionId}`);
    return path.join(directory, `${sessionId}${suffix}`);
  };
  const pathOf = (id: string) => fileOf(id, '.md');
  const teamPathOf = (id: string) => fileOf(id, '.team.md');
  const readFile = async (file: string) => {
    try {
      if (!(await fs.lstat(file)).isFile()) throw new Error('Expected a regular Markdown file');
      return await fs.readFile(file, 'utf8');
    } catch (error) {
      if (missingFileSchema.safeParse(error).success) return null;
      throw error;
    }
  };
  const readTeamRules = (id: string) => readFile(teamPathOf(id));
  const readRaw = (id: string) => readFile(pathOf(id));
  const read = async (id: string) => {
    const file = await readRaw(id);
    return file === null ? null : briefDirection(file);
  };
  const remove = async (id: string) => {
    if (!SESSION_ID_PATTERN.test(id)) return;
    await Promise.all([pathOf(id), teamPathOf(id), fileOf(id, '.entry.md')].map(file => fs.rm(file, { force: true })));
  };

  const observe = (changed: (id: string, team: boolean) => Promise<void>) => {
    let watcher: FSWatcher | undefined;
    let stopped = false;
    const pending = new Map<string, ReturnType<typeof setTimeout>>();
    const start = async () => {
      if (stopped || watcher) return;
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      if (stopped || watcher) return;
      watcher = watch(directory, { persistent: false }, (_, name) => {
        if (!name) return;
        const team = name.endsWith('.team.md');
        if (!name.endsWith('.md')) return;
        const id = name.slice(0, team ? -'.team.md'.length : -'.md'.length);
        if (!SESSION_ID_PATTERN.test(id)) return;
        clearTimeout(pending.get(name));
        pending.set(name, setTimeout(() => {
          pending.delete(name);
          void changed(id, team).catch(error => console.warn('[session-lead] File refresh failed:', error.message));
        }, 40));
      });
      watcher.on('error', error => {
        watcher?.close();
        watcher = undefined;
        console.warn('[session-lead] File watch failed:', error.message);
      });
    };
    const stop = () => {
      stopped = true;
      watcher?.close();
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
    return { start, stop };
  };
  return { pathOf, teamPathOf, readTeamRules, readRaw, read, remove, observe };
};

export type LeadBriefStore = ReturnType<typeof createLeadBriefStore>;
