import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { z } from 'zod';

import * as desktop from '@/lib/desktop';
import { I18nProvider } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import * as runtimeAsset from '@/lib/runtime-asset';
import * as runtimeAuth from '@/lib/runtime-auth';
import * as runtimeFetchModule from '@/lib/runtime-fetch';
import { GeneratedVideo, SessionVideo } from './SessionVideo';

const grantBody = z.object({ sources: z.array(z.string()), messageId: z.string().optional() });
const requests: Array<{ path: string; file: unknown; body: z.infer<typeof grantBody> }> = [];
const runtimeFetch: typeof runtimeFetchModule.runtimeFetch = async (input, init) => {
  const path = String(input);
  const body = grantBody.parse(JSON.parse(String(init?.body ?? '{"sources":[]}')));
  const query = init?.query;
  requests.push({ path, file: query instanceof URLSearchParams ? query.get('path') : query?.path, body });
  if (path === '/api/fs/raw') return new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'video/mp4' } });
  return Response.json({ results: body.sources.map((source) => ({
    source, ...(source.includes('gone') ? { status: 'missing' } : { status: 'ready', path: source, outsideFileGrant: 'grant_1', expiresAt: Date.now() + 60_000 }),
  })) });
};

const directory = '/project';
const names = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'IS_REACT_ACT_ENVIRONMENT'];
const video = opencodeClient.getScopedSdkClient(directory).experimental.generate.video;
let descriptors: Map<string, PropertyDescriptor | undefined>;
let host: HTMLDivElement;
let root: Root;
const spies = {
  vscode: spyOn(desktop, 'isVSCodeRuntime'), needsFetch: spyOn(runtimeAsset, 'runtimeAssetsNeedFetch'),
  fetch: spyOn(runtimeFetchModule, 'runtimeFetch'), refreshToken: spyOn(runtimeAuth, 'refreshRuntimeUrlAuthToken'), expiredJob: spyOn(video, 'get'),
};

beforeEach(() => {
  requests.length = 0;
  for (const spy of Object.values(spies)) spy.mockReset();
  spies.vscode.mockReturnValue(false);
  spies.needsFetch.mockReturnValue(false);
  spies.fetch.mockImplementation(runtimeFetch);
  spies.refreshToken.mockResolvedValue('');
  spies.expiredJob.mockRejectedValue(new Error('Video not found'));
  descriptors = new Map(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const dom = new Window({ url: 'http://app.test' });
  Object.assign(globalThis, {
    window: dom, document: dom.document, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, IS_REACT_ACT_ENVIRONMENT: true,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

afterAll(() => { for (const spy of Object.values(spies)) spy.mockRestore(); });

const render = (node: React.ReactNode) => act(async () => root.render(<I18nProvider>{node}</I18nProvider>));
const notice = (path: string) => (
  <GeneratedVideo directory={directory} notice={{ kind: 'video', state: 'completed', jobID: 'video_1', sessionID: 'ses_1', messageID: 'msg_1', path, text: `Saved video: ${path}.` }} />
);
const galleryLoad = mock(async () => { throw new Error('Video not found'); });
const gallery = (path: string) => (
  <SessionVideo directory={directory} name="clip" path={path} source={{ kind: 'path', path, sessionId: 'ses_1', messageId: 'msg_1', load: galleryLoad }} />
);
const failPlayback = () => act(async () => { host.querySelector('video')?.dispatchEvent(new window.Event('error')); });
const src = () => host.querySelector('video')?.getAttribute('src');

test('a clip outside the project plays from its message after the job record expired', async () => {
  for (const clip of [notice('/tmp/a.mp4'), gallery('/tmp/a-1.mp4')]) {
    await render(clip);
    const url = new URL(src() ?? '', 'http://app.test');
    expect(url.pathname).toBe('/api/fs/raw');
    expect(url.searchParams.get('outsideFileGrant')).toBe('grant_1');
  }
  expect(src()).toContain('a-1.mp4');
  expect(requests.map(({ body }) => body.messageId)).toEqual(['msg_1', 'msg_1']);
  expect(spies.expiredJob).not.toHaveBeenCalled();
});

test('a job that saved two clips shows a player for each', async () => {
  const paths = ['/project/pair.mp4', '/project/pair-1.mp4'];
  await render(<GeneratedVideo directory={directory} notice={{
    kind: 'video', state: 'completed', jobID: 'video_1', sessionID: 'ses_1', messageID: 'msg_1', path: paths[0],
    text: `Video request finished. Saved 2 videos: ${paths.join(', ')}.`,
  }} />);
  const played = [...host.querySelectorAll('video')].map((player) => new URL(player.getAttribute('src') ?? '', 'http://app.test').searchParams.get('path'));
  expect(played).toEqual(paths);
});

test('a clip that is gone leaves its path in the chat and in the gallery', async () => {
  for (const clip of [notice('/tmp/gone.mp4'), gallery('/tmp/gone-1.mp4')]) {
    await render(clip);
    expect(host.querySelector('video')).toBeNull();
    expect(host.textContent).toContain('Preview unavailable');
    expect(host.textContent).toContain('/tmp/gone');
  }
  expect(spies.expiredJob).toHaveBeenCalledTimes(1);
});

test('VS Code shows the path without reading the clip', async () => {
  spies.vscode.mockReturnValue(true);
  for (const clip of [notice('/project/cut.mp4'), gallery('/project/cut-1.mp4')]) {
    await render(clip);
    expect(host.querySelector('video')).toBeNull();
    expect(host.textContent).toContain('Preview unavailable');
    expect(host.textContent).toContain('/project/cut');
  }
  expect(requests).toEqual([]);
  expect(spies.refreshToken).not.toHaveBeenCalled();
  expect(spies.expiredJob).not.toHaveBeenCalled();
});

test('a connection that cannot use file URLs plays project clips from fetched bytes', async () => {
  spies.needsFetch.mockReturnValue(true);
  for (const clip of [notice('/project/phone.mp4'), gallery('/project/phone-1.mp4')]) {
    await render(clip);
    expect(src()?.startsWith('blob:')).toBe(true);
  }
  expect(requests.map(({ path, file }) => [path, file])).toEqual([
    ['/api/fs/raw', '/project/phone.mp4'], ['/api/fs/raw', '/project/phone-1.mp4'],
  ]);
});

test('a late failure asks for a fresh URL and resumes, while an immediate one gives up', async () => {
  let now = Date.now();
  const clock = spyOn(Date, 'now').mockImplementation(() => now);
  try {
    await render(gallery('/project/long.mp4'));
    now += 61_000;
    const player = host.querySelector('video');
    if (!player) throw new Error('Missing player');
    player.currentTime = 7;
    spies.refreshToken.mockReset();
    spies.refreshToken.mockResolvedValue('');
    await failPlayback();
    const reloaded = host.querySelector('video');
    if (!reloaded) throw new Error('Missing reloaded player');
    expect(reloaded === player).toBe(false);
    expect(spies.refreshToken).toHaveBeenCalled();
    await act(async () => { reloaded.dispatchEvent(new window.Event('loadedmetadata')); });
    expect(reloaded.currentTime).toBe(7);
    await failPlayback();
    expect(host.textContent).toContain('Preview unavailable');
  } finally {
    clock.mockRestore();
  }
});

test('a project clip whose file was deleted plays from the job, right away or after a late failure', async () => {
  let now = Date.now();
  const clock = spyOn(Date, 'now').mockImplementation(() => now);
  const load = mock(async () => new Blob([new Uint8Array([1, 2])], { type: 'video/mp4' }));
  const deleted = (path: string) => (
    <SessionVideo directory={directory} name="clip" path={path} source={{ kind: 'path', path, sessionId: 'ses_1', messageId: 'msg_1', load }} />
  );
  try {
    await render(deleted('/project/deleted.mp4'));
    await failPlayback();
    expect(src()?.startsWith('blob:')).toBe(true);
    await render(deleted('/project/deleted-1.mp4'));
    expect(src()).toContain('deleted-1.mp4');
    now += 61_000;
    await failPlayback();
    expect(src()).toContain('deleted-1.mp4');
    await failPlayback();
    expect(src()?.startsWith('blob:')).toBe(true);
    await failPlayback();
    expect(host.textContent).toContain('Preview unavailable');
    expect(load).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});
