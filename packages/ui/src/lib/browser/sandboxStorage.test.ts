import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { SANDBOX_STORAGE_SCRIPT } from './sandboxStorage';

test('an opaque preview gets independent local and session storage without real cookies', () => {
  const denied = { configurable: true, get() { throw new Error('opaque origin'); } };
  const window = Object.defineProperties({}, { localStorage: denied, sessionStorage: denied });
  const document = Object.defineProperty({}, 'cookie', denied);
  runInNewContext(SANDBOX_STORAGE_SCRIPT, { window, document });
  const result = runInNewContext(`
    window.localStorage.setItem("key", "value");
    document.cookie = "key=value";
    [window.localStorage.key(0), window.localStorage.getItem("key"),
      window.sessionStorage.getItem("key"), document.cookie]
  `, { window, document });
  expect(result).toEqual(['key', 'value', null, '']);
});
