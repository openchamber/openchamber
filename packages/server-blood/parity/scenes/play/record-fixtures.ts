import { spawn } from 'bun';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Server } from '../../stand.ts';
import { textOrNothing } from './attempt.ts';
import type { Sandbox } from './sandbox.ts';
import { hostSceneRoot, pSceneRoot } from './sandbox.ts';
import { scanGitConfigs, type FixtureInfo } from './fixtures.ts';

export type FixtureCache = Map<string, FixtureInfo>;

export const infoForFixture = async (sandbox: Sandbox, server: Server, name: string, cache: FixtureCache): Promise<FixtureInfo> => {
  const cached = cache.get(name);
  if (cached) return cached;
  const cacheRoot = `/p/s/.fixtures/${name}`;
  const cacheHost = path.join(server.dir, 's', '.fixtures', name);
  if (!existsSync(cacheHost)) {
    mkdirSync(path.join(server.dir, 's', '.fixtures'), { recursive: true });
    const built = await sandbox.runBwrap(server, { cwd: '/p', args: [sandbox.paths.fixturesScript, name, cacheRoot], timeoutMs: 120_000 });
    if (built.code !== 0) throw new Error(`fixture ${name} failed (${built.code}): ${built.stderr || built.stdout}`);
  }
  const scan = scanGitConfigs(cacheHost, cacheRoot, name);
  const info: FixtureInfo = { rebuild: scan.rebuild, patchFiles: scan.patchFiles, cacheRoot };
  cache.set(name, info);
  return info;
};

export const prepareFixture = async (sandbox: Sandbox, server: Server, name: string, sceneId: string, cache: FixtureCache): Promise<FixtureInfo> => {
  const info = await infoForFixture(sandbox, server, name, cache);
  const sceneHost = hostSceneRoot(server, sceneId);
  mkdirSync(path.dirname(sceneHost), { recursive: true });
  if (existsSync(sceneHost)) rmSync(sceneHost, { recursive: true, force: true });
  if (info.rebuild) {
    const built = await sandbox.runBwrap(server, { cwd: '/p', args: [sandbox.paths.fixturesScript, name, pSceneRoot(sceneId)], timeoutMs: 120_000 });
    if (built.code !== 0) throw new Error(`fixture ${name} failed (${built.code}): ${built.stderr || built.stdout}`);
    return info;
  }
  const cacheHost = path.join(server.dir, 's', '.fixtures', name);
  const proc = spawn(['/bin/cp', '-a', cacheHost, sceneHost], { stdout: 'pipe', stderr: 'pipe' });
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`copy fixture ${name}: ${stderr}`);
  for (const rel of info.patchFiles) {
    const file = path.join(sceneHost, rel);
    const text = textOrNothing(file);
    if (text.includes(info.cacheRoot)) writeFileSync(file, text.split(info.cacheRoot).join(pSceneRoot(sceneId)));
  }
  return info;
};
