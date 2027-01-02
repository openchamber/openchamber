import { spawn } from 'bun';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Server } from '../../stand.ts';
import { orElse, textOrNothing } from './attempt.ts';
import type { Sandbox } from './sandbox.ts';
import { hostSceneRoot, pSceneRoot } from './sandbox.ts';
import type { Stand } from './scene.ts';

export type FixtureInfo = { rebuild: boolean; patchFiles: string[]; cacheRoot: string };

export const scanGitConfigs = (rootHost: string, cacheRoot: string, name: string) => {
  let rebuild = false;
  const patchFiles: string[] = [];
  const netPattern = new RegExp(`/s/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`);
  const look = (config: string, name: string) => {
    const text = textOrNothing(config);
    if (netPattern.test(text)) rebuild = true;
    if (text.includes(cacheRoot)) patchFiles.push(name);
  };
  const visitDir = (dirHost: string, rel: string) => {
    const entries = orElse(() => readdirSync(dirHost, { withFileTypes: true }), []);
    const names = new Set(entries.map((entry) => entry.name));
    if (names.has('HEAD') && names.has('objects') && names.has('config')) {
      look(path.join(dirHost, 'config'), `${rel}/config`);
      return;
    }
    for (const entry of entries) {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      const hostPath = path.join(dirHost, entry.name);
      if (entry.name === '.git') {
        if (!entry.isDirectory()) { rebuild = true; continue; }
        if (existsSync(path.join(hostPath, 'worktrees'))) rebuild = true;
        look(path.join(hostPath, 'config'), `${relPath}/config`);
        const modules = path.join(hostPath, 'modules');
        for (const module of orElse(() => readdirSync(modules, { withFileTypes: true }), [])) {
          if (module.isDirectory()) look(path.join(modules, module.name, 'config'), `${relPath}/modules/${module.name}/config`);
        }
        continue;
      }
      if (entry.isDirectory()) { visitDir(hostPath, relPath); continue; }
      if (!entry.isFile()) continue;
      const text = orElse(() => statSync(hostPath).size < 200_000, false) ? textOrNothing(hostPath) : '';
      if (text.includes(cacheRoot) || netPattern.test(text)) rebuild = true;
    }
  };
  visitDir(rootHost, '');
  return { rebuild, patchFiles: [...new Set(patchFiles)] };
};

export const infoForFixture = async (stand: Stand, server: Server, name: string, sandbox: Sandbox): Promise<FixtureInfo> => {
  stand.fixtureInfo ??= new Map();
  const key = `${server.dir}\0${name}`;
  const cached = stand.fixtureInfo.get(key);
  if (cached) return cached;
  const cacheRoot = `/p/s/.fixtures/${name}`;
  const cacheHost = path.join(server.dir, 's', '.fixtures', name);
  if (!existsSync(cacheHost)) {
    mkdirSync(path.join(server.dir, 's', '.fixtures'), { recursive: true });
    const built = await sandbox.runBwrap(server, { cwd: '/p', args: [sandbox.paths.fixturesScript, name, cacheRoot], timeoutMs: 120_000 });
    if (built.code !== 0) throw new Error(`fixture ${name} on ${server.name} failed (${built.code}): ${built.stderr || built.stdout}`);
  }
  const scan = scanGitConfigs(cacheHost, cacheRoot, name);
  const info: FixtureInfo = { rebuild: scan.rebuild, patchFiles: scan.patchFiles, cacheRoot };
  stand.fixtureInfo.set(key, info);
  return info;
};

export const prepareFixture = async (stand: Stand, server: Server, name: string, sceneId: string, sandbox: Sandbox): Promise<void> => {
  const info = await infoForFixture(stand, server, name, sandbox);
  const sceneHost = hostSceneRoot(server, sceneId);
  mkdirSync(path.dirname(sceneHost), { recursive: true });
  if (existsSync(sceneHost)) rmSync(sceneHost, { recursive: true, force: true });
  if (info.rebuild) {
    const built = await sandbox.runBwrap(server, { cwd: '/p', args: [sandbox.paths.fixturesScript, name, pSceneRoot(sceneId)], timeoutMs: 120_000 });
    if (built.code !== 0) throw new Error(`fixture ${name} on ${server.name} failed (${built.code}): ${built.stderr || built.stdout}`);
    return;
  }
  const cacheHost = path.join(server.dir, 's', '.fixtures', name);
  const proc = spawn(['/bin/cp', '-a', cacheHost, sceneHost], { stdout: 'pipe', stderr: 'pipe' });
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`copy fixture ${name} on ${server.name} failed: ${stderr}`);
  const oldRoot = info.cacheRoot;
  const newRoot = pSceneRoot(sceneId);
  for (const rel of info.patchFiles) {
    const file = path.join(sceneHost, rel);
    const text = textOrNothing(file);
    if (text.includes(oldRoot)) writeFileSync(file, text.split(oldRoot).join(newRoot));
  }
};
