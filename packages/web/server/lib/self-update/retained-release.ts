import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createReleaseLock } from './release-lock.js';
import { quotePosixShellArg as quote } from '../npm-install-prefix.js';

export function releaseTree(packagePath: string, packageManager: string) {
  if (packageManager === 'npm') return packagePath;
  const parts = packagePath.split(path.sep);
  const modules = parts.findIndex(part => part === 'node_modules' || part === '.pnpm');
  if (modules < 1) return packagePath;
  if (packageManager === 'pnpm') {
    const global = parts.lastIndexOf('global', modules);
    if (global > 0 && modules - global <= 3 && /^v?\d+$/.test(parts[global + 1] ?? '')) {
      return parts.slice(0, global + 1).join(path.sep);
    }
  }
  return parts.slice(0, parts[modules] === '.pnpm' ? modules : modules + 1).join(path.sep);
}

export function openRetainedRelease(packagePath: string, packageManager: string) {
  const tree = releaseTree(packagePath, packageManager);
  const sibling = (name: string) => path.join(path.dirname(tree), `.${path.basename(tree)}.openchamber-${name}`);
  const previous = sibling('previous');
  const next = (version: string) => sibling(`next-${version}`);

  const discarded = `${quote(sibling('discarded-'))}*`;
  const discardPrevious = `rm -rf ${quote(previous)} ${discarded}`;
  const discard = (folder: string) => {
    if (fs.existsSync(folder)) fs.renameSync(folder, sibling(`discarded-${randomUUID()}`));
  };

  const partial = quote(sibling('discarded-partial'));
  const retain = `rm -rf ${discarded} ${quote(sibling('next-'))}* && cp -a ${quote(tree)} ${partial} && mv ${partial} ${quote(previous)}`;
  const restore = `rm -rf ${quote(tree)} && mv ${quote(previous)} ${quote(tree)}`;
  const stash = (version: string) => {
    const [live, kept, ready] = [quote(tree), quote(previous), quote(next(version))];
    return `mv ${live} ${ready} && { mv ${kept} ${live} || { mv ${ready} ${live}; false; }; } && touch ${ready}`;
  };
  const run = (script: string) => spawnSync('/bin/sh', ['-c', script], { stdio: ['ignore', 'ignore', 'inherit'] }).status === 0;

  return {
    lock: createReleaseLock(sibling('lock')),
    discardStalePrevious: () => discard(previous),
    installScript: (version: string, command: string) => [
      `${retain} || exit 1`,
      `if ! { ${command}; }; then ${restore}; exit 1; fi`,
      stash(version),
    ].join('\n'),
    discardPreviousScript: discardPrevious,
    retain: () => run(retain),
    restore: () => run(restore),
    stash: (version: string) => run(stash(version)),
    discardPrevious: () => run(discardPrevious),

    recover() {
      if (!fs.existsSync(previous)) return;
      discard(tree);
      fs.renameSync(previous, tree);
    },

    isReady(version: string) {
      try {
        const readyAt = fs.statSync(next(version)).mtimeMs;
        return [tree, ...fs.readdirSync(tree).map(name => path.join(tree, name))]
          .every(entry => fs.lstatSync(entry).mtimeMs <= readyAt);
      } catch {
        return false;
      }
    },

    activate(version: string) {
      fs.renameSync(tree, previous);
      try {
        fs.renameSync(next(version), tree);
      } catch (error) {
        fs.renameSync(previous, tree);
        throw error;
      }
    },

    deactivate(version: string) {
      if (!fs.existsSync(previous)) return;
      fs.renameSync(tree, next(version));
      fs.renameSync(previous, tree);
      const now = new Date();
      fs.utimesSync(next(version), now, now);
    },
  };
}

export type RetainedRelease = ReturnType<typeof openRetainedRelease>;
