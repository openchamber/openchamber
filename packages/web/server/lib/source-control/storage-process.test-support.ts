import { fork } from 'node:child_process';
import { connectStorageFixture, READ_HOLD_STDIO } from './storage-read-hold.test-support.js';
import type { Serializable } from 'node:child_process';
import type { StorageFixtureRequest } from './storage-read-hold.test-support.js';

export async function storageProcess(kind: string, filePath: string, scenario?: 'fail-lock-open' | 'advance-lock-clock') {
  const args = scenario ? [kind, filePath, scenario] : [kind, filePath];
  const child = fork(new URL('./storage-process.fixture.ts', import.meta.url), args, {
    execArgv: ['--import', new URL('../../../scripts/register-server-sources.mjs', import.meta.url).href], stdio: READ_HOLD_STDIO,
  });
  const connection = await connectStorageFixture<Serializable>(child);
  return {
    ...connection,
    call(method: string, args: NonNullable<StorageFixtureRequest['args']> = [], options: Pick<StorageFixtureRequest, 'hold' | 'outcome'> = {}) {
      return connection.call({ method, args, ...options });
    },
    release(id: string) { child.send({ release: id }); },
  };
}
