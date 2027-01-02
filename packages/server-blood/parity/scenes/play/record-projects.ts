import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Server } from '../../stand.ts';
import type { Scene } from '../types.ts';
import { orElse } from './attempt.ts';
import { isObject, parseJson, type JsonObject } from './json.ts';
import { projectIdFor, projectPath, projectsOf } from './projects.ts';

export async function registerProjects(server: Server, scenes: Scene[]): Promise<string> {
  const paths = scenes.filter((scene) => scene.open !== false).map((scene) => `/p/s/${scene.id}/repo`);
  const unique = [...new Set(paths)];
  const settingsPath = path.join(server.dir, 'data', 'settings.json');
  const saved = orElse(() => parseJson(readFileSync(settingsPath, 'utf8')), null);
  const settings: JsonObject = isObject(saved) ? saved : { projects: [] };
  const existing = (Array.isArray(settings.projects) ? settings.projects : []).filter((project) => !projectPath(project).startsWith('/p/s/'));
  const have = new Set(existing.map((project) => projectPath(project)));
  const additions = unique.filter((dir) => !have.has(dir)).map((dir) => ({ id: projectIdFor(dir), path: dir, label: path.basename(path.dirname(dir)), addedAt: 1700000000000 }));
  settings.projects = [...existing, ...additions];
  const text = `${JSON.stringify(settings)}\n`;
  const tmp = `${settingsPath}.parity.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  await Bun.spawn(['/bin/mv', tmp, settingsPath]).exited;
  const wanted = new Set(unique);
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const projects = await projectsOf(server);
    const found = new Set(projects?.map((project) => projectPath(project)));
    if (projects !== undefined && [...wanted].every((dir) => found.has(dir))) return text;
    await Bun.sleep(50);
  }
  throw new Error('server a did not see registered projects');
}
