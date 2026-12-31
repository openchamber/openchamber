import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { binding } from '../../native.js';
import { createReleaseLock } from './release-lock.js';
import type * as API from '../../../contracts/lib/self-update/retained-release.js';
export type { RetainedRelease } from '../../../contracts/lib/self-update/retained-release.js';

type Scripts = { retain: string; restore: string; discardPrevious: string };
const treeOf = binding<(file: string, manager: string, separator: string) => string>('selfUpdate.tree');
const plan = binding<(tree: string, previous: string, discarded: string, partial: string, next: string) => Scripts>('selfUpdate.scripts');
const stashing = binding<(tree: string, previous: string, next: string) => string>('selfUpdate.stash');
const installing = binding<(retain: string, command: string, restore: string, stash: string) => string>('selfUpdate.installScript');

export const releaseTree: typeof API.releaseTree = (packagePath, packageManager) => treeOf(packagePath, packageManager, path.sep);

type Manifest = { version?: string; optionalDependencies?: Record<string, string> };

function readManifest(folder: string): Manifest | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

function hasPlatformComponent(web: string) {
  const component = `@openchamber/web-${process.platform}-${process.arch}`;
  const version = readManifest(web)?.optionalDependencies?.[component];
  return !version || [path.join(web, 'node_modules'), path.resolve(web, '../..')]
    .some(modules => readManifest(path.join(modules, component))?.version === version);
}

const run = (script: string) => spawnSync('/bin/sh', ['-c', script], { stdio: ['ignore', 'ignore', 'inherit'] }).status === 0;

export const openRetainedRelease: typeof API.openRetainedRelease = (packagePath, packageManager) => {
  const tree = releaseTree(packagePath, packageManager);
  const sibling = (name: string) => path.join(path.dirname(tree), `.${path.basename(tree)}.openchamber-${name}`);
  const previous = sibling('previous');
  const next = (version: string) => sibling(`next-${version}`);
  const scripts = plan(tree, previous, sibling('discarded-'), sibling('discarded-partial'), sibling('next-'));
  const stash = (version: string) => stashing(tree, previous, next(version));
  const discard = (folder: string) => {
    if (fs.existsSync(folder)) fs.renameSync(folder, sibling(`discarded-${randomUUID()}`));
  };

  return {
    lock: createReleaseLock(sibling('lock')),
    discardStalePrevious: () => discard(previous),
    installScript: (version, command) => installing(scripts.retain, command, scripts.restore, stash(version)),
    discardPreviousScript: scripts.discardPrevious,
    retain: () => run(scripts.retain),
    restore: () => run(scripts.restore),
    stash: version => run(stash(version)),
    discardPrevious: () => run(scripts.discardPrevious),
    recover() {
      if (!fs.existsSync(previous)) return;
      discard(tree);
      fs.renameSync(previous, tree);
    },
    isReady(version) {
      try {
        const readyAt = fs.statSync(next(version)).mtimeMs;
        const entries = [tree, ...fs.readdirSync(tree).map(name => path.join(tree, name))];
        return entries.every(entry => fs.lstatSync(entry).mtimeMs <= readyAt)
          && hasPlatformComponent(path.join(next(version), path.relative(tree, packagePath)));
      } catch {
        return false;
      }
    },
    activate(version) {
      fs.renameSync(tree, previous);
      try {
        fs.renameSync(next(version), tree);
      } catch (error) {
        fs.renameSync(previous, tree);
        throw error;
      }
    },
    deactivate(version) {
      if (!fs.existsSync(previous)) return;
      fs.renameSync(tree, next(version));
      fs.renameSync(previous, tree);
      const now = new Date();
      fs.utimesSync(next(version), now, now);
    },
  };
};
