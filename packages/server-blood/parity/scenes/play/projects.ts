import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Server } from '../../stand.ts';
import type { Json, Scene } from '../types.ts';
import { orElse } from './attempt.ts';
import { isObject, parseJson, type JsonObject } from './json.ts';
import type { Stand } from './scene.ts';

const sleep = (ms: number) => Bun.sleep(ms);

export const projectIdFor = (dir: string) => `path_${Buffer.from(dir).toString('base64url')}`;

export const projectPath = (project: Json): string => isObject(project) ? String(project.path ?? '') : '';

export const projectsOf = async (server: Server): Promise<Json[] | undefined> => {
  try {
    const response = await fetch(`${server.url}/api/config/settings`, {
      headers: { cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin', 'accept-encoding': 'identity' },
    });
    if (!response.ok) return undefined;
    const body: Json = await response.json();
    return isObject(body) && Array.isArray(body.projects) ? body.projects : [];
  } catch { return undefined; }
};

export async function registerProjects(stand: Stand, selectedScenes: Scene[]): Promise<void> {
  const paths = selectedScenes.filter((scene) => scene.open !== false).map((scene) => `/p/s/${scene.id}/repo`);
  const unique = [...new Set(paths)];
  for (const server of [stand.old, stand.target]) {
    const file = path.join(server.dir, 'data', 'settings.json');
    const saved = orElse(() => parseJson(readFileSync(file, 'utf8')), null);
    const settings: JsonObject = isObject(saved) ? saved : {};
    const projects = Array.isArray(settings.projects) ? settings.projects : [];
    const existing = projects.filter((project) => !projectPath(project).startsWith('/p/s/'));
    const have = new Set(existing.map((project) => projectPath(project)));
    const additions = unique.filter((dir) => !have.has(dir)).map((dir) => ({ id: projectIdFor(dir), path: dir, label: path.basename(path.dirname(dir)), addedAt: 1700000000000 }));
    const hadStale = Array.isArray(settings.projects) && projects.some((project) => projectPath(project).startsWith('/p/s/'));
    if (additions.length > 0 || hadStale) {
      settings.projects = [...existing, ...additions];
      const text = `${JSON.stringify(settings)}\n`;
      const tmp = `${file}.parity.tmp`;
      writeFileSync(tmp, text, { mode: 0o600 });
      await Bun.spawn(['/bin/mv', tmp, file]).exited;
    }
  }
  const wanted = new Set(unique);
  for (const server of [stand.old, stand.target]) {
    let seen = false;
    for (let attempt = 0; attempt < 200 && !seen; attempt += 1) {
      const projects = await projectsOf(server);
      const found = new Set(projects?.map((project) => projectPath(project)));
      seen = projects !== undefined && [...wanted].every((dir) => found.has(dir));
      if (!seen) await sleep(50);
    }
    if (!seen) throw new Error(`${server.name} did not see ${unique.length} registered projects`);
  }
}
