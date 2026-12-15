import fsSync from 'node:fs';
import { EventEmitter, once } from 'node:events';
import { Readable, Writable } from 'node:stream';
import { isPlainObject, isString } from '../shared/object-guards.js';
import type { ChildProcess, Serializable, StdioOptions } from 'node:child_process';
import type { FileHandle } from 'node:fs/promises';
import type { PathLike } from 'node:fs';
import type { MutationCompletion } from './mutation-storage.js';

// A storage fixture child holds a read of its store until the parent releases it, so a test can make
// two processes overlap without guessing how long either takes. The child writes its notices to fd 5
// and waits on fd 4 with blocking calls, which also work inside synchronous store code.
export const READ_HOLD_STDIO: StdioOptions = ['ignore', 'inherit', 'inherit', 'ipc', 'pipe', 'pipe'];
export const HELD_READ_LOCK_WAIT_MS = Number.MAX_SAFE_INTEGER;
const OVERLAP_TIMEOUT_MS = 10_000;
const STARTUP_TIMEOUT_MS = 5_000;

export function createReadHold(filePath: string | undefined, lockPath: string) {
  let armed = false;
  const notify = (event: string) => fsSync.writeSync(5, `${event}\n`);
  return {
    arm() { armed = true; },
    beforeRead(path: PathLike | FileHandle | number) {
      if (!armed || path !== filePath) return;
      armed = false;
      notify('read');
      fsSync.readSync(4, Buffer.alloc(1), 0, 1, null);
    },
    noteBusyLock(path: PathLike | FileHandle | number, error: NodeJS.ErrnoException) {
      if (path === lockPath && error.code === 'EEXIST') notify('lock-busy');
    },
  };
}

function watchReadHold(child: ChildProcess) {
  const release = child.stdio.at(4);
  const noticePipe = child.stdio.at(5);
  if (!(release instanceof Writable) || !(noticePipe instanceof Readable)) throw new TypeError('Storage fixture pipes are missing');
  const notices: string[] = [];
  const emitter = new EventEmitter();
  let buffered = '';
  noticePipe.setEncoding('utf8').on('data', (chunk: string) => {
    const lines = (buffered + chunk).split('\n');
    buffered = lines.pop() ?? '';
    for (const notice of lines) {
      notices.push(notice);
      emitter.emit('notice');
    }
  });
  // The write callback forwards pipe errors to the caller.
  release.on('error', () => {});
  return {
    notices,
    releaseRead: () => new Promise<void>((resolve, reject) => {
      release.write('r', (error) => error ? reject(error) : resolve());
    }),
    async reported(names: string[], since: number, signal?: AbortSignal) {
      for (;;) {
        const notice = notices.slice(since).find((entry) => names.includes(entry));
        if (notice !== undefined) return notice;
        await once(emitter, 'notice', { signal });
      }
    },
  };
}

function earlyReplyError(reply: Serializable): Error {
  if (isPlainObject(reply) && reply.ok === false && isPlainObject(reply.error)) {
    const message = isString(reply.error.message) ? reply.error.message : 'Storage fixture call failed';
    return Object.assign(new Error(message), reply.error);
  }
  return new Error('Storage fixture finished its call before the held read was released');
}

export type StorageFixtureRequest = {
  method: string;
  args?: (Serializable | null | undefined)[];
  hold?: boolean;
  outcome?: MutationCompletion['state'];
};

async function stopFixture(child: ChildProcess) {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  const exit = once(child, 'exit');
  child.kill('SIGKILL');
  await exit;
}

export async function startStorageFixturePair<Fixture extends { stop(): Promise<void> }>(
  first: Promise<Fixture>,
  second: Promise<Fixture>,
): Promise<[Fixture, Fixture]> {
  try {
    return await Promise.all([first, second]);
  } catch (error) {
    const started = await Promise.allSettled([first, second]);
    await Promise.allSettled(started.map((result) => result.status === 'fulfilled' ? result.value.stop() : undefined));
    throw error;
  }
}

export async function connectStorageFixture<Reply extends Serializable>(
  child: ChildProcess,
  startupDeadline = AbortSignal.timeout(STARTUP_TIMEOUT_MS),
) {
  const events: Reply[] = [];
  const pending = new Map<string, { resolve: (reply: Reply) => void; reject: (error: Error) => void }>();
  let sequence = 0;
  let failure: Error | undefined;
  child.on('message', (message: Reply) => {
    events.push(message);
    if (isPlainObject(message) && Object.hasOwn(message, 'ok') && isString(message.id)) {
      pending.get(message.id)?.resolve(message);
      pending.delete(message.id);
    }
  });
  const exited = once(child, 'exit').then(([code, signal]) => {
    throw new Error(`Storage fixture exited (${signal ?? code})`);
  });
  void exited.catch((error: Error) => {
    failure = error;
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  });
  let readHold;
  try {
    readHold = watchReadHold(child);
    const [message] = await Promise.race([once(child, 'message', { signal: startupDeadline }), exited]);
    if (!isPlainObject(message) || message.event !== 'ready') throw new Error('Storage fixture did not send a ready event');
  } catch (error) {
    await stopFixture(child);
    if (startupDeadline.aborted) throw new Error('Storage fixture startup timed out', { cause: error });
    throw error;
  }

  const call = (request: StorageFixtureRequest) => {
    const id = String(++sequence);
    const result = new Promise<Reply>((resolve, reject) => {
      if (failure) {
        reject(failure);
        return;
      }
      pending.set(id, { resolve, reject });
      child.send({ ...request, id }, (error) => {
        if (!error) return;
        pending.delete(id);
        reject(error);
      });
    });
    // Lock owners in contention tests can be stopped without awaiting their held call.
    void result.catch(() => {});
    return { id, result };
  };
  return {
    ...readHold,
    events,
    call,
    async holdNextRead() {
      const reply = await call({ method: 'hold-next-read' }).result;
      if (isPlainObject(reply) && reply.ok === false) {
        throw earlyReplyError(reply);
      }
    },
    stop: () => stopFixture(child),
  };
}

type ReadHolding = Pick<Awaited<ReturnType<typeof connectStorageFixture>>, 'notices' | 'reported' | 'releaseRead' | 'holdNextRead' | 'stop'>;

export async function overlapStoreReads<Reply extends Serializable>(
  pair: [ReadHolding, ReadHolding],
  start: () => [Promise<Reply>, Promise<Reply>],
) {
  const abort = new AbortController();
  const timedOut = once(AbortSignal.timeout(OVERLAP_TIMEOUT_MS), 'abort', { signal: abort.signal }).then(() => {
    throw new Error('Storage fixtures timed out while overlapping reads');
  });
  try {
    await Promise.race([Promise.all(pair.map((child) => child.holdNextRead())), timedOut]);
    const since = [pair[0].notices.length, pair[1].notices.length] as const;
    const calls = start();
    const released = [false, false];
    const failed = new Promise<never>((_, reject) => {
      calls.forEach((call, index) => {
        void call.then((reply) => {
          if (!released[index]) reject(earlyReplyError(reply));
        }, reject);
      });
    });
    const interrupted = Promise.race([failed, timedOut]);
    const wait = (index: 0 | 1, names: string[]) =>
      pair[index].reported(names, since[index], abort.signal);
    const first = await Promise.race([wait(0, ['read']).then(() => 0 as const), wait(1, ['read']).then(() => 1 as const), interrupted]);
    const second = first === 0 ? 1 : 0;
    const notice = await Promise.race([wait(second, ['lock-busy', 'read']), interrupted]);
    if (notice === 'read') throw new Error('The store let both processes read at once instead of holding one behind its lock');
    released[first] = true;
    await Promise.race([pair[first].releaseRead(), interrupted]);
    await Promise.race([wait(second, ['read']), interrupted]);
    released[second] = true;
    await Promise.race([pair[second].releaseRead(), interrupted]);
    return await Promise.race([Promise.all(calls), interrupted]);
  } catch (error) {
    await Promise.allSettled(pair.map((child) => child.stop()));
    throw error;
  } finally {
    abort.abort();
  }
}
