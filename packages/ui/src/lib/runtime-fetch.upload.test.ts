import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { uploadTempFiles } from './opencode/temp-files';
import { setRuntimeExtraHeaders } from './runtime-auth';
import { runtimeFetch, setRuntimeRequestObserver } from './runtime-fetch';
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from './runtime-switch';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from './runtime-url';

const origin = 'https://upload.example';
const route = '/api/experimental/fs/write';
const file = new File(['abcdef'], 'clip.mp4');
const upload = { method: 'POST', body: file, onUploadProgress: () => {} };
const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
const resolver = getRuntimeUrlResolver();
const previous = ['window', 'XMLHttpRequest'].map((key) => ({ key, descriptor: Object.getOwnPropertyDescriptor(globalThis, key) }));
const observed: (number | null)[] = [];

type UploadTarget = { onprogress?: (event: { loaded: number; total: number }) => void };

class UploadRequest {
  upload: UploadTarget = {};
  headers = new Headers();
  responseType = '';
  withCredentials = false;
  method = '';
  url = '';
  body?: Blob;
  status = 0;
  statusText = '';
  response = new ArrayBuffer(0);
  aborts = 0;
  onabort?: () => void;
  onerror?: () => void;
  onload?: () => void;
  onloadend?: () => void;

  open(method: string, url: string) { this.method = method; this.url = url; }
  setRequestHeader(key: string, value: string) { this.headers.append(key, value); }
  getAllResponseHeaders() { return 'content-type: application/json\r\nx-ref: demo:1\r\n'; }
  send(body: Blob) { this.body = body; started(this); }
  abort() { this.aborts++; this.onabort?.(); this.onloadend?.(); }
  finish(status: number, response = new ArrayBuffer(0), statusText = '') {
    this.status = status;
    this.statusText = statusText;
    this.response = response;
    this.onload?.();
    this.onloadend?.();
  }
}

let started: (xhr: UploadRequest) => void;
let sent: Promise<UploadRequest>;

async function rejectionName(result: Promise<Response>) {
  try {
    await result;
  } catch (error) {
    if (error instanceof Error) return error.name;
    throw error;
  }
  throw new Error('Expected upload to fail');
}

beforeEach(() => {
  sent = new Promise((resolve) => { started = resolve; });
  const window = Object.assign(new EventTarget(), { location: new URL(origin) });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window });
  Object.defineProperty(globalThis, 'XMLHttpRequest', { configurable: true, value: UploadRequest });
  configureRuntimeUrlResolver({ apiBaseUrl: origin });
  observed.length = 0;
  setRuntimeRequestObserver(({ status }) => observed.push(status));
});

afterEach(() => {
  setRuntimeRequestObserver(null);
  setRuntimeExtraHeaders({});
  if (getRuntimeKey() !== original.runtimeKey) switchRuntimeEndpoint(original);
  setRuntimeUrlResolver(resolver);
  for (const { key, descriptor } of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('temp writes send the original File through folder trust and report bounded intermediate bytes', async () => {
  const progress: number[][] = [];
  const controller = new AbortController();
  const result = uploadTempFiles([{ filename: file.name, bytes: file }], {
    signal: controller.signal, isCurrentRuntime: captureRuntimeInstance(),
    onProgress: (loaded, total) => progress.push([loaded, total]),
  }, {
    directory: '/répo', root: origin, tempDirectory: async () => '/tmp',
    writeBytes: async () => { throw new Error('Unexpected buffered write'); },
    uploadError: (status) => new Error(String(status)),
  });
  const xhr = await sent;
  expect(xhr.body).toBe(file);
  expect(xhr.method).toBe('POST');
  expect(new URL(xhr.url).pathname).toBe(route);
  expect(xhr.headers.get('content-type')).toBe('application/octet-stream');
  expect(xhr.headers.get('x-opencode-directory')).toBe(encodeURIComponent('/répo'));
  expect(xhr.withCredentials).toBe(false);
  expect(xhr.responseType).toBe('arraybuffer');
  for (const loaded of [2, 4, 8]) xhr.upload.onprogress?.({ loaded, total: 8 });
  expect(progress).toEqual([[0, 6], [2, 6], [4, 6], [6, 6]]);
  xhr.finish(200, new TextEncoder().encode('{"data":{"path":"/tmp/clip.mp4"}}').buffer);
  expect(await result).toEqual([{ filename: file.name, path: '/tmp/clip.mp4' }]);
  controller.abort();
  expect(xhr.aborts).toBe(0);
  expect(observed).toEqual([200]);
});

test('pre-aborted uploads never start', async () => {
  const controller = new AbortController();
  controller.abort();
  let sends = 0;
  started = () => { sends++; };
  const result = runtimeFetch(route, { ...upload, signal: controller.signal });
  expect(await rejectionName(result)).toBe('AbortError');
  expect(sends).toBe(0);
});

for (const reason of ['cancel', 'switch runtime', 'network failure']) {
  test(`a direct upload stops on ${reason}`, async () => {
    const controller = new AbortController();
    const result = runtimeFetch(route, { ...upload, signal: controller.signal, isCurrentVisit: captureRuntimeInstance() });
    const xhr = await sent;
    xhr.upload.onprogress?.({ loaded: 1, total: 6 });
    if (reason === 'cancel') controller.abort();
    if (reason === 'switch runtime') switchRuntimeEndpoint({ apiBaseUrl: 'https://other.example', runtimeKey: 'other' });
    if (reason === 'network failure') {
      xhr.onerror?.();
      xhr.onloadend?.();
    }
    expect(await rejectionName(result)).toBe(reason === 'network failure' ? 'TypeError' : 'AbortError');
    expect(observed).toEqual([null]);
    controller.abort();
    expect(xhr.aborts).toBe(reason === 'network failure' ? 0 : 1);
  });
}

test('a 413 keeps status text, headers and response bytes for a credentialed request', async () => {
  const result = runtimeFetch(route, { ...upload, credentials: 'include' });
  const xhr = await sent;
  expect(xhr.withCredentials).toBe(true);
  const bytes = new Uint8Array([0, 255, 128]);
  xhr.finish(413, bytes.buffer, 'Payload Too Large');
  const response = await result;
  expect(response.status).toBe(413);
  expect(response.statusText).toBe('Payload Too Large');
  expect(response.headers.get('x-ref')).toBe('demo:1');
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  expect(observed).toEqual([413]);
});

for (const status of [204, 205, 304]) {
  test(`an upload answering ${status} has a null body`, async () => {
    const result = runtimeFetch(route, upload);
    (await sent).finish(status);
    const response = await result;
    expect(response.status).toBe(status);
    expect(response.body).toBeNull();
  });
}

test('upload 401 triggers the usual runtime session check', async () => {
  let requested: (url: string) => void;
  const probe = new Promise<string>((resolve) => { requested = resolve; });
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    requested(String(url));
    return Response.json({});
  });
  try {
    const result = runtimeFetch(route, upload);
    (await sent).finish(401);
    expect((await result).status).toBe(401);
    expect(await probe).toBe(`${origin}/auth/session`);
  } finally {
    fetch.mockRestore();
  }
});

test('runtime proxy credentials require fetch with redirects refused even when progress is requested', async () => {
  setRuntimeExtraHeaders({ 'X-Proxy-Secret': 'synthetic-only' });
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 403 }));
  try {
    const response = await runtimeFetch(route, { ...upload, redirect: 'follow' });
    expect(response.status).toBe(403);
    const init = fetch.mock.calls[0]?.[1];
    expect(init?.redirect).toBe('error');
    expect(init?.body).toBe(file);
    expect(new Headers(init?.headers).get('X-Proxy-Secret')).toBe('synthetic-only');
  } finally {
    fetch.mockRestore();
  }
});

test('the VS Code webview still sends binary writes over its fetch bridge', async () => {
  Object.assign(window, { __VSCODE_CONFIG__: { panelType: 'chat' } });
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 204 }));
  try {
    expect((await runtimeFetch(route, upload)).status).toBe(204);
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(file);
  } finally {
    fetch.mockRestore();
  }
});
