import { expect, test } from 'bun:test';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { inspectThemePackage, sendThemePackage } from './themePackage';

test('gallery links count the confirmed download only, leaving other links unchanged', async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  const base = 'https://api.openchamber.dev/v1/gallery/themes/3f2b8a52-6f0e-4c1b-9d57-0a4c2f7e9b11/';
  const source = { url: `${base}install.octheme` };
  const other = { url: 'https://openchamber.dev/themes/install.octheme' };
  switchRuntimeEndpoint({ apiBaseUrl: 'http://one.test', runtimeKey: 'one' });
  const download = async (_: RequestInfo | URL, init?: RequestInit) => {
    urls.push(JSON.parse(String(init?.body)).url);
    return Response.json({ theme: {}, digest: 'abc', conflict: null });
  };
  globalThis.fetch = Object.assign(download, original);
  try {
    const { digest } = await inspectThemePackage(source);
    expect(urls).toEqual([source.url]);
    await sendThemePackage({ package: source, digest, replace: null });
    await sendThemePackage({ package: other, digest, replace: null });
    expect(urls).toEqual([source.url, `${base}download.octheme`, other.url]);
  } finally {
    globalThis.fetch = original;
  }
});
