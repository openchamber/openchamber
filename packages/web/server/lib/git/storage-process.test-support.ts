import { fork } from 'node:child_process';
import { connectStorageFixture, READ_HOLD_STDIO } from '../source-control/storage-read-hold.test-support.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';

export async function gitStorageProcess(kind: string, filePath: string) {
  const child = fork(new URL('./storage-process.fixture.ts', import.meta.url), [kind, filePath], {
    execArgv: ['--import', new URL('../../../scripts/register-server-sources.mjs', import.meta.url).href], stdio: READ_HOLD_STDIO,
  });
  const connection = await connectStorageFixture<JsonObject>(child);
  return {
    ...connection,
    call(method: string, args: (JsonValue | undefined)[] = []) {
      return connection.call({ method, args });
    },
  };
}
