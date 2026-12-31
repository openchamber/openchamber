import { watch } from 'node:fs';
import { lstat, readFile, readdir, realpath, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const same = (a, b) => path.relative(a, b) === '';
const inside = (root, directory) => {
  const relative = path.relative(root, directory);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const missing = (file) => lstat(file).then(() => false, (error) => error.code === 'ENOENT');

export const leftoverMessage = 'Git removed the worktree but its folder is still in use or contains files.';

export const directoryId = async (directory) => {
  const stat = await lstat(directory, { bigint: true });
  return stat.isDirectory() ? `${stat.dev}:${stat.ino}:${stat.birthtimeNs}` : undefined;
};

const removeDirectory = async (directory, id) => {
  for (const wait of [0, 100, 250, 500]) {
    if (wait) await delay(wait);
    try {
      if (!id || await directoryId(directory) !== id) return false;
      await rmdir(directory);
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return true;
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) return false;
    }
  }
  return false;
};

export const removeEmpty = async (root, id, held) => {
  try {
    if (!id || await directoryId(root) !== id) return false;
    if (!await missing(path.join(root, '.git'))) return false;
    const parents = new Set();
    for (const directory of held) {
      if (!inside(root, directory)) continue;
      for (let current = path.resolve(directory); !same(current, root); current = path.dirname(current)) parents.add(current);
    }
    const canonical = await realpath(root);
    for (const directory of [...parents].sort((a, b) => b.length - a.length)) {
      const resolved = await realpath(directory).catch(() => undefined);
      if (resolved && same(resolved, path.join(canonical, path.relative(root, directory)))) {
        await removeDirectory(directory, await directoryId(directory).catch(() => undefined));
      }
    }
    return removeDirectory(root, id);
  } catch (error) {
    return error.code === 'ENOENT';
  }
};

const moveHandlers = new WeakMap();

export const afterWorktreeMove = (Effect, bus, store, session) => {
  const handler = moveHandlers.get(bus);
  if (!handler || session.location.workspaceID) return Effect.void;
  return handler(store, session).pipe(Effect.catchCause((cause) => Effect.logWarning('Could not release the previous worktree', { cause })));
};

export const windowsWorktrees = ({ Effect, bus, locations, ops, changed, Worktree, processService, ChildProcess }) => Effect.gen(function* () {
  const removing = new Set();
  const watched = new Map();
  const release = Effect.fnUntraced(function* (root, directories) {
    const refs = (yield* locations.keys).filter((ref) => !ref.workspaceID
      && (directories ? directories.has(ref.directory) : same(root, ref.directory)));
    yield* Effect.forEach(refs, (ref) => locations.invalidate(ref), { concurrency: 'unbounded', discard: true });
    return refs.map((ref) => ref.directory);
  });
  const finish = Effect.fnUntraced(function* (projectID, root, id, linked = true, directories) {
    const current = yield* Effect.promise(() => directoryId(root).catch(() => undefined));
    if (current && current !== id) return false;
    const canClean = linked || (yield* Effect.promise(() => readdir(root).then((files) => !files.length, () => undefined)));
    if (canClean === undefined) return false;
    const held = canClean ? yield* release(root, directories) : [];
    const gone = canClean && (yield* Effect.promise(() => removeEmpty(root, id, held)));
    const saved = yield* ops.find(projectID, root);
    if (saved?.strategy === 'git' && (yield* Effect.promise(() => missing(path.join(root, '.git'))))) {
      yield* changed(projectID, yield* ops.remove(projectID, root));
    }
    return gone;
  });

  const observe = async ({ project, vcs, workspaceID, directory }, owner) => {
    if (workspaceID || vcs?.type !== 'git' || same(project.directory, project.canonical)) return;
    const root = project.directory;
    const key = root.toLowerCase();
    const attach = (entry) => {
      entry.owners.set(owner, directory);
      return () => {
        entry.owners.delete(owner);
        if (!entry.owners.size && !entry.moved) entry.stop();
      };
    };
    if (watched.has(key)) return attach(watched.get(key));
    const marker = path.join(root, '.git');
    const registry = path.join(vcs.store, 'worktrees');
    const link = await readFile(marker, 'utf8');
    if (!link.startsWith('gitdir: ')) return;
    const admin = path.resolve(root, link.slice(8).trim());
    if (!same(path.dirname(admin), registry)) return;
    const id = await directoryId(root);
    if (!id) return;
    if (watched.has(key)) return attach(watched.get(key));
    const watcher = watch(registry, { persistent: false });
    let closed = false;
    const stop = () => {
      if (closed) return;
      closed = true;
      watched.delete(key);
      watcher.close();
    };
    const entry = { root, admin, projectID: project.id, owners: new Map(), stop, moved: false };
    watched.set(key, entry);
    const check = async () => {
      if (!await missing(admin) || !await missing(marker) || closed) return;
      if (!await directoryId(vcs.store) || closed || removing.has(key)) return;
      stop();
      await Effect.runPromise(finish(project.id, root, id, true, new Set(entry.owners.values())));
    };
    watcher.on('error', stop);
    watcher.on('change', (_, file) => {
      if (!file || file === path.basename(admin)) void check().catch(stop);
    });
    void check().catch(stop);
    return attach(entry);
  };

  moveHandlers.set(bus, Effect.fnUntraced(function* (store, session) {
    let entry;
    for (let current = path.resolve(session.location.directory); ; current = path.dirname(current)) {
      entry = watched.get(current.toLowerCase());
      if (entry || path.dirname(current) === current) break;
    }
    if (!entry || entry.projectID !== session.projectID || !entry.owners.size) return;
    const remaining = yield* store.list({ project: session.projectID, archived: false });
    if (remaining.some((item) => !item.location.workspaceID && inside(entry.root, item.location.directory))) return;
    const directories = new Set();
    for (const [owner, directory] of entry.owners) {
      if (owner.lifecycle.isRetained() || (yield* owner.shell.list()).length || (yield* owner.pty.list()).some((pty) => pty.status === 'running')) return;
      directories.add(directory);
    }
    entry.moved = true;
    yield* release(entry.root, directories);
  }));
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    moveHandlers.delete(bus);
    for (const entry of watched.values()) entry.stop();
  }));

  const recover = Effect.fnUntraced(function* (project, strategy, root, id, linked, error) {
    if (error.forceRequired || !(yield* Effect.promise(() => missing(path.join(root, '.git'))))) return yield* Effect.fail(error);
    const entries = yield* strategy.list(project.worktree).pipe(Effect.orElseSucceed(() => []));
    if (!entries.some((entry) => entry.type === 'root' && same(entry.directory, project.worktree))
      || entries.some((entry) => same(entry.directory, root))) return yield* Effect.fail(error);
    if (!(yield* finish(project.id, root, id, linked))) return yield* new Worktree.OperationError({ message: leftoverMessage });
  });
  const clean = (cwd) => processService.run(ChildProcess.make('git', [
    '--no-optional-locks', '-c', 'core.fsmonitor=false', 'status', '--porcelain', '--untracked-files=normal',
  ], { cwd, stdin: 'ignore', extendEnv: true })).pipe(
    Effect.map((result) => result.exitCode === 0 && !result.stdoutTruncated && !result.stdout.length),
    Effect.orElseSucceed(() => false),
  );
  const remove = Effect.fnUntraced(function* (project, strategy, input) {
    const root = input.directory;
    if (strategy.id !== 'git' || same(project.worktree, root)) return yield* strategy.remove(input);
    const id = yield* Effect.promise(() => directoryId(root).catch(() => undefined));
    if (!id) return yield* strategy.remove(input);
    const key = root.toLowerCase();
    const linked = !(yield* Effect.promise(() => missing(path.join(root, '.git'))));
    const entry = watched.get(key);
    if (linked && entry?.owners.size && (yield* Effect.promise(() => missing(path.join(entry.admin, 'locked'))))
      && (input.force || (yield* clean(root)))) yield* release(root, new Set(entry.owners.values()));
    removing.add(key);
    return yield* strategy.remove(input).pipe(
      Effect.tap(() => release(root)),
      Effect.catch((error) => recover(project, strategy, root, id, linked, error)),
      Effect.tap(() => Effect.sync(() => watched.get(key)?.stop())),
      Effect.ensuring(Effect.sync(() => removing.delete(key))),
    );
  });
  return {
    remove,
    observe: (location, owner) => Effect.gen(function* () {
      const stop = yield* Effect.promise(() => observe(location, owner).catch(() => undefined));
      if (stop) yield* Effect.addFinalizer(() => Effect.sync(stop));
    }),
  };
});
