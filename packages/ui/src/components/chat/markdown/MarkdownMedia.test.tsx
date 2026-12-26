import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { z } from 'zod';
import { configureRuntimeUrlResolver } from '@/lib/runtime-url';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { MarkdownMediaProvider } from './MarkdownMediaContext';
import { MarkdownMediaLinkContext, MarkdownMediaOwner } from './markdown-media-context';
import { MarkdownImage, MarkdownParagraph, MarkdownPicture, MarkdownSource, MarkdownVideo } from './MarkdownMedia';
import { Streamdown } from 'streamdown';
import { getMarkdownProcessingOptions } from './streamdownPlugins';
import { setRuntimeUrlAuthToken } from '@/lib/runtime-auth';
import { adoptRelayTunnel, deactivateRelayTunnel } from '@/lib/relay/runtime-tunnel';
import type { RelayTunnelClient } from '@/lib/relay/tunnel-client';
import { I18nProvider } from '@/lib/i18n';
import { uploadUrls } from '@/components/references/projectUploads';
import { MAX_OPEN_FILE_BYTES } from '@/lib/fileOpenLimits';

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const originalFetch = globalThis.fetch;
let root: Pick<Root, 'render' | 'unmount'>;
let host: HTMLDivElement;
let requests: string[];
let batches: string[][];
let revoked: string[];
const flush = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
function Chat({ children, settled = true, id = 'message' }: { children: React.ReactNode; settled?: boolean; id?: string }) {
  return <MarkdownMediaProvider content={id} mode="assistant" sessionId="session" messageId={id} directory="/repo" settled={settled}>{children}</MarkdownMediaProvider>;
}
function Document({ children, scheme = 'dark' }: { children: React.ReactNode; scheme?: 'light' | 'dark' }) {
  return <MarkdownMediaProvider content="document" mode="document" directory="/repo" settled documentAssets={{ filePath: '/repo/docs/readme.md', workspaceRoot: '/repo', onOpenFile: () => {}, colorScheme: scheme }}>{children}</MarkdownMediaProvider>;
}
beforeEach(() => {
  const dom = new Window({ url: 'https://app.test' });
  Object.defineProperty(dom, 'IntersectionObserver', { configurable: true, value: undefined });
  Object.assign(globalThis, { window: dom, document: dom.document, Event: dom.Event, CustomEvent: dom.CustomEvent, localStorage: dom.localStorage, sessionStorage: dom.sessionStorage, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element, HTMLImageElement: dom.HTMLImageElement, IS_REACT_ACT_ENVIRONMENT: true });
  configureRuntimeUrlResolver({ apiBaseUrl: 'https://runtime.test' });
  requests = []; batches = []; revoked = [];
  Object.assign(URL, { createObjectURL: () => 'blob:document-image', revokeObjectURL: (url: string) => revoked.push(url) });
  globalThis.fetch = async (input, init) => {
    const url = String(input); requests.push(url);
    if (url.includes('/auth/url-token')) return Response.json({ token: 'short-lived', expiresAt: Date.now() + 60_000 });
    if (url.includes('markdown-image-grants')) {
      const body = z.object({ sources: z.array(z.string()) }).parse(JSON.parse(String(init?.body)));
      batches.push(body.sources);
      return Response.json({ results: body.sources.map((source) => ({ source, status: 'ready', path: `/repo/${source}`, expiresAt: Date.now() + 60_000 })) });
    }
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  };
  host = document.createElement('div'); document.body.append(host);
  const reactRoot = createRoot(host);
  root = { render: (node) => reactRoot.render(<I18nProvider>{node}</I18nProvider>), unmount: () => reactRoot.unmount() };
});
afterEach(async () => { await act(async () => root.unmount()); globalThis.fetch = originalFetch; });

describe('React-owned Markdown media', () => {
  test('keeps remote chat images as links and badges as labels without issuing image requests', async () => {
    await act(async () => root.render(<Chat><MarkdownImage src="https://remote.test/a.png" alt="A" /><a href="https://target.test"><MarkdownMediaLinkContext.Provider value><MarkdownImage src="https://remote.test/b.png" alt="badge" /></MarkdownMediaLinkContext.Provider></a></Chat>));
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelectorAll('a')).toHaveLength(2);
    expect(host.querySelector('a a')).toBeNull();
    expect(requests).toEqual([]);
  });
  test('unsafe image schemes stay inert while file images go through the server grant', async () => {
    const source = '![local](file:///workspace/image.png)\n\n![unsafe](javascript:alert%281%29)';
    const render = (settled: boolean) => root.render(<Chat settled={settled} id="scheme-policy">
      <Streamdown
        mode="static"
        parseIncompleteMarkdown={false}
        controls={false}
        {...getMarkdownProcessingOptions(false, false)}
        urlTransform={(value) => value}
        components={{ img: MarkdownImage }}
      >{source}</Streamdown>
    </Chat>);
    await act(async () => render(false));
    expect(host.querySelector('img[src], a[href^="javascript:"], a[href^="file:"]')).toBeNull();
    expect(requests).toEqual([]);
    await act(async () => render(true));
    await flush(); await flush();
    expect(batches).toEqual([['file:///workspace/image.png']]);
    expect(host.querySelectorAll('img')).toHaveLength(1);
    expect(host.querySelector('[src^="file:"]')).toBeNull();
    expect(host.querySelector('[src^="javascript:"], [href^="javascript:"]')).toBeNull();
  });
  test('hides the incomplete-image sentinel', async () => {
    await act(async () => root.render(<Chat><MarkdownImage src="streamdown:incomplete-image" alt="pending" /></Chat>));
    expect(host.textContent).toBe('');
    expect(host.querySelector('img')).toBeNull();
  });
  test('waits for settlement and batches at most 12 unique local sources', async () => {
    const children = Array.from({ length: 13 }, (_, i) => <MarkdownImage key={i} src={`${i}.png`} />);
    await act(async () => root.render(<Chat settled={false} id="batch">{children}</Chat>));
    await flush(); expect(requests).toEqual([]);
    await act(async () => root.render(<Chat id="batch">{children}</Chat>));
    await flush(); await flush();
    expect(batches).toEqual([Array.from({ length: 12 }, (_, i) => `${i}.png`)]);
    expect(host.querySelectorAll('img')).toHaveLength(12);
    expect(host.textContent).toContain('12.png');
    expect(host.querySelector('img')?.getAttribute('data-oc-media-source')).toBe('0.png');
  });
  test('resolves document sources and srcsets against the file directory and revokes owned URLs', async () => {
    await act(async () => root.render(<Document><MarkdownPicture><MarkdownSource media="(prefers-color-scheme: dark)" srcSet="./dark.png 1x, https://cdn.test/dark.png 2x" /><MarkdownImage src="../../outside.png" alt="outside" /></MarkdownPicture></Document>));
    await flush(); await flush();
    expect(requests.some((url) => url.includes('path=%2Frepo%2Fdocs%2Fdark.png'))).toBe(true);
    expect(requests.some((url) => url.includes('path=%2Foutside.png') && url.includes('allowOutsideWorkspace=true'))).toBe(true);
    expect(host.querySelector('source')?.getAttribute('media')).toBe('(min-width: 0px)');
    expect(host.querySelector('source')?.getAttribute('srcset')).toBe('blob:document-image 1x, https://cdn.test/dark.png 2x');
    await act(async () => root.render(<Document scheme="light"><MarkdownPicture><MarkdownSource media="(prefers-color-scheme: dark)" srcSet="./dark.png 1x, https://cdn.test/dark.png 2x" /><MarkdownImage src="../../outside.png" alt="outside" /></MarkdownPicture></Document>));
    expect(host.querySelector('source')?.getAttribute('media')).toBe('(max-width: -1px)');
    const count = requests.length;
    await flush(); expect(requests.length).toBe(count);
    await act(async () => root.render(null));
    expect(revoked).toHaveLength(2);
  });
  test('model output clips read nothing until played; documents draw bare GitHub clip URLs as players', async () => {
    await act(async () => root.render(<Chat><MarkdownImage src="https://remote.test/asset" alt="clip.mp4" /></Chat>));
    expect(host.querySelectorAll('video')).toHaveLength(1);
    expect(host.querySelector('video')?.preload).toBe('none');
    // A bare clip URL on its own line becomes a player in documents only, as before.
    const bare = <MarkdownParagraph node={{ type: 'element', tagName: 'p', properties: {}, children: [{ type: 'element', tagName: 'a', properties: { href: 'https://github.com/user-attachments/assets/123-abcd' }, children: [{ type: 'text', value: 'https://github.com/user-attachments/assets/123-abcd' }] }] }}><a href="https://github.com/user-attachments/assets/123-abcd">https://github.com/user-attachments/assets/123-abcd</a></MarkdownParagraph>;
    await act(async () => root.render(<Chat>{bare}</Chat>));
    expect(host.querySelector('video')).toBeNull();
    await act(async () => root.render(<Document><MarkdownImage src="https://remote.test/asset" alt="clip.mp4" /><MarkdownParagraph node={{ type: 'element', tagName: 'p', properties: {}, children: [{ type: 'element', tagName: 'a', properties: { href: 'https://github.com/user-attachments/assets/123-abcd' }, children: [{ type: 'text', value: 'https://github.com/user-attachments/assets/123-abcd' }] }] }}><a href="https://github.com/user-attachments/assets/123-abcd">https://github.com/user-attachments/assets/123-abcd</a></MarkdownParagraph></Document>));
    expect(host.querySelectorAll('video')).toHaveLength(2);
    for (const video of host.querySelectorAll('video')) { expect(video.preload).toBe('metadata'); expect(video.controls).toBe(true); expect(video.autoplay).toBe(false); }
    expect(requests).toEqual([]);
  });
  test('remote video failure preserves the original safe link and never exposes an authenticated URL', async () => {
    await act(async () => root.render(<Chat><MarkdownVideo src="https://remote.test/clip.mp4" title="clip" /></Chat>));
    await act(async () => host.querySelector('video')?.dispatchEvent(new window.Event('error')));
    expect(host.querySelector('a')?.getAttribute('href')).toBe('https://remote.test/clip.mp4');
    expect(host.textContent).toBe('clip');
    expect(host.querySelector('[data-oc-media-state="failed"] use')?.getAttribute('href')).toBe('#oc-file-video');
  });
  test('video tries matching sanitized child sources in order and prefers an explicit src', async () => {
    const render = (html: string) => root.render(<Document>
      <Streamdown mode="static" {...getMarkdownProcessingOptions(true, false)} components={{ video: MarkdownVideo, source: MarkdownSource }}>
        {html}
      </Streamdown>
    </Document>);
    const children = [
      '<source src="javascript:alert(1)">',
      '<source media="(min-width: 8000px)" src="./wide.mp4">',
      '<source media="(min-width: 1px)" src="https://example.com/clip.webm">',
      '<source src="./working.mp4" type="video/mp4">',
    ].join('');
    await act(async () => render(`<video>${children}</video>`));
    const first = host.querySelector('video');
    expect(first?.src).toBe('https://example.com/clip.webm');
    await act(async () => first?.dispatchEvent(new window.Event('error')));
    const second = host.querySelector('video');
    expect(second?.src).toContain('path=%2Frepo%2Fdocs%2Fworking.mp4');
    expect(second?.controls).toBe(true);
    expect(second?.hasAttribute('playsinline')).toBe(true);
    expect(second?.preload).toBe('metadata');
    await act(async () => render(`<video src="./direct.mp4">${children}</video>`));
    expect(host.querySelector('video')?.src).toContain('path=%2Frepo%2Fdocs%2Fdirect.mp4');
  });
  test('assistant text plays a clip from image syntax and asks for no file named only in an HTML video', async () => {
    const source = [
      '![clip](clip.mp4)',
      '<video src="direct.mp4"></video>',
      `<video>\n${Array.from({ length: 12 }, (_, i) => `<source src="fallback-${i}.mp4">`).join('\n')}\n</video>`,
      '![shot](shot.png)',
    ].join('\n\n');
    await act(async () => root.render(<Chat id="assistant-video">
      <Streamdown mode="static" {...getMarkdownProcessingOptions(false, false)} components={{ img: MarkdownImage, video: MarkdownVideo, source: MarkdownSource }}>
        {source}
      </Streamdown>
    </Chat>));
    await flush(); await flush();
    expect(batches).toEqual([['clip.mp4', 'shot.png']]);
    expect(host.querySelectorAll('video')).toHaveLength(1);
    expect(host.querySelector('video')?.src).toContain('path=%2Frepo%2Fclip.mp4');
    expect(host.querySelector('img')?.src).toContain('path=%2Frepo%2Fshot.png');
    expect(host.textContent).toContain('<video src="direct.mp4"></video>');
  });
  test('reconnects loaded media and gallery after a real hidden interval', async () => {
    const popups: import('../message/types').ToolPopupContent[] = [];
    globalThis.fetch = async (input, init) => {
      if (String(input).includes('url-token')) return Response.json({ token: 'short', expiresAt: Date.now() + 60_000 });
      const body = z.object({ sources: z.array(z.string()) }).parse(JSON.parse(String(init?.body)));
      batches.push(body.sources);
      return Response.json({ results: body.sources.map((source) => ({ source, status: 'ready', path: `/repo/${source}`, expiresAt: 1 })) });
    };
    const render = (mode: 'visible' | 'hidden') => root.render(
      <React.Activity mode={mode}>
        <MarkdownMediaProvider
          content="replay"
          mode="assistant"
          sessionId="replay"
          messageId="replay"
          directory="/repo"
          settled
          onShowPopup={(popup) => popups.push(popup)}
        >
          <MarkdownImage src="replay.png" />
        </MarkdownMediaProvider>
      </React.Activity>,
    );
    await act(async () => render('visible')); await flush();
    const image = host.querySelector('img');
    if (!image) throw new Error('Missing image');
    Object.defineProperties(image, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
    await act(async () => image.dispatchEvent(new window.Event('load')));
    await act(async () => render('hidden')); await flush();
    const hiddenBatches = batches.length;
    await act(async () => render('visible')); await flush();
    expect(host.querySelector('img')).toBe(image);
    await act(async () => host.querySelector('button')?.click()); await flush();
    expect(batches.length).toBeGreaterThan(hiddenBatches);
    expect(popups).toHaveLength(1);
    expect(popups[0]?.image?.gallery).toHaveLength(1);
    expect(popups[0]?.image?.gallery?.[0]?.protected).toBe(true);
  });
  test('replaces revoked document URLs and rejects a pre-hide body completion after reconnect', async () => {
    const reads: Array<{ signal: AbortSignal | null | undefined; complete: (response: Response) => void }> = [];
    let urls = 0;
    URL.createObjectURL = () => `blob:replay-${++urls}`;
    globalThis.fetch = (_input, init) => new Promise<Response>((complete) => reads.push({ signal: init?.signal, complete }));
    const render = (mode: 'visible' | 'hidden') => root.render(
      <React.Activity mode={mode}>
        <Document>
          <MarkdownImage src="./replay.png" />
          <MarkdownSource srcSet="./replay.png 1x" />
        </Document>
      </React.Activity>,
    );
    await act(async () => render('visible'));
    expect(reads).toHaveLength(1);
    await act(async () => render('hidden')); await flush();
    expect(reads[0]?.signal?.aborted).toBe(true);
    await act(async () => render('visible'));
    expect(reads).toHaveLength(2);
    await act(async () => reads[1]?.complete(new Response(png))); await flush();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:replay-1');
    expect(host.querySelector('source')?.getAttribute('srcset')).toBe('blob:replay-1 1x');
    await act(async () => reads[0]?.complete(new Response(png))); await flush();
    expect(urls).toBe(1);
    await act(async () => render('hidden')); await flush();
    expect(revoked).toEqual(['blob:replay-1']);
    await act(async () => render('visible'));
    expect(host.querySelector('img')?.hasAttribute('src')).toBe(false);
    expect(host.querySelector('source')?.hasAttribute('srcset')).toBe(false);
    await act(async () => reads[2]?.complete(new Response(png))); await flush();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:replay-2');
  });
  test('reconnects unchanged memoized children after a same-key runtime renewal while hidden', async () => {
    await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime.test', runtimeKey: 'hidden-device' }));
    const children = <Document><MarkdownImage src="./renew-hidden.png" /></Document>;
    const render = (mode: 'visible' | 'hidden') => root.render(<React.Activity mode={mode}>{children}</React.Activity>);
    await act(async () => render('visible')); await flush();
    const before = requests.filter((url) => url.includes('/api/fs/raw')).length;
    await act(async () => render('hidden')); await flush();
    await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime.test', runtimeKey: 'hidden-device', clientToken: 'renewed' }));
    await act(async () => render('visible')); await flush();
    expect(requests.filter((url) => url.includes('/api/fs/raw')).length).toBe(before + 1);
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:document-image');
  });
  test('loads an assistant image that first nears the viewport after reconnect', async () => {
    let enter: (() => void) | undefined;
    let observers = 0;
    class Observer implements IntersectionObserver {
      root = null; rootMargin = '200px'; readonly scrollMargin = '0px'; thresholds = [0];
      constructor(callback: IntersectionObserverCallback) {
        enter = () => callback([{ isIntersecting: true, intersectionRatio: 1, target: host, time: 0, boundingClientRect: host.getBoundingClientRect(), intersectionRect: host.getBoundingClientRect(), rootBounds: null }], this);
      }
      observe() { observers += 1; }
      unobserve() {}
      disconnect() { if (this.observing) { observers -= 1; this.observing = false; } }
      takeRecords() { return []; }
      private observing = true;
    }
    Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: Observer });
    const render = (mode: 'visible' | 'hidden') => root.render(
      <React.Activity mode={mode}>
        <Chat id="late-near">
          <MarkdownImage src="late.png" />
        </Chat>
      </React.Activity>,
    );
    await act(async () => render('visible'));
    expect(observers).toBe(1);
    expect(batches).toHaveLength(0);
    await act(async () => render('hidden')); await flush();
    expect(observers).toBe(0);
    await act(async () => render('visible'));
    expect(observers).toBe(1);
    await act(async () => enter?.()); await flush();
    expect(observers).toBe(0);
    expect(batches).toEqual([['late.png']]);
    expect(host.querySelector('img')?.getAttribute('src')).toContain('/api/fs/raw');
  });
  test('aborts runtime-owned reads synchronously and rejects their late completion', async () => {
    const reads: Array<{ signal: AbortSignal | null | undefined; complete: (response: Response) => void }> = [];
    let urls = 0;
    URL.createObjectURL = () => `blob:runtime-${++urls}`;
    globalThis.fetch = (input, init) => {
      if (String(input).includes('url-token')) return Promise.resolve(Response.json({ token: 'short', expiresAt: Date.now() + 60_000 }));
      return new Promise<Response>((complete) => reads.push({ signal: init?.signal, complete }));
    };
    await act(async () => root.render(<Document><MarkdownImage src="./runtime.png" /></Document>));
    await act(async () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://replacement.test', runtimeKey: 'replacement' });
      expect(reads[0]?.signal?.aborted).toBe(true);
    });
    expect(reads).toHaveLength(2);
    await act(async () => reads[1]?.complete(new Response(png))); await flush();
    await act(async () => reads[0]?.complete(new Response(png))); await flush();
    expect(urls).toBe(1);
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:runtime-1');
  });
  test('does not open an obsolete gallery when its grant finishes after reconnect', async () => {
    const popups: import('../message/types').ToolPopupContent[] = [];
    let complete: (() => void) | undefined;
    globalThis.fetch = async (input, init) => {
      if (String(input).includes('url-token')) return Response.json({ token: 'short', expiresAt: Date.now() + 60_000 });
      const body = z.object({ sources: z.array(z.string()) }).parse(JSON.parse(String(init?.body)));
      batches.push(body.sources);
      if (batches.length === 2) await new Promise<void>((resolve) => { complete = resolve; });
      return Response.json({ results: body.sources.map((source) => ({ source, status: 'ready', path: `/repo/${source}`, expiresAt: 1 })) });
    };
    const render = (mode: 'visible' | 'hidden') => root.render(
      <React.Activity mode={mode}>
        <MarkdownMediaProvider
          content="pending-gallery"
          mode="assistant"
          sessionId="pending-gallery"
          messageId="pending-gallery"
          directory="/repo"
          settled
          onShowPopup={(popup) => popups.push(popup)}
        >
          <MarkdownImage src="gallery.png" />
        </MarkdownMediaProvider>
      </React.Activity>,
    );
    await act(async () => render('visible')); await flush();
    const image = host.querySelector('img');
    if (!image) throw new Error('Missing image');
    Object.defineProperties(image, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
    await act(async () => image.dispatchEvent(new window.Event('load')));
    await act(async () => host.querySelector('button')?.click());
    expect(complete).toBeDefined();
    await act(async () => render('hidden')); await flush();
    await act(async () => render('visible')); await flush();
    await act(async () => complete?.()); await flush();
    expect(popups).toHaveLength(0);
    await act(async () => host.querySelector('button')?.click()); await flush();
    expect(popups).toHaveLength(1);
  });
  test('does not copy credential-bearing video sources into metadata or fallback links', async () => {
    await act(async () => root.render(<Chat><MarkdownVideo src="https://runtime.test/api/fs/raw?path=clip.mp4&oc_url_token=secret" title="clip.mp4" /></Chat>));
    await act(async () => host.querySelector('video')?.dispatchEvent(new window.Event('error')));
    await act(async () => host.querySelector('video')?.dispatchEvent(new window.Event('error')));
    expect(host.innerHTML).not.toContain('secret');
    expect(host.querySelector('a')).toBeNull();
    expect(host.textContent).toBe('clip.mp4');
  });
  test('cancels pending document body reads and ignores completion after owner replacement', async () => {
    let complete: ((value: Response) => void) | undefined;
    let signal: AbortSignal | null | undefined;
    globalThis.fetch = (input, init) => {
      if (String(input).includes('url-token')) return Promise.resolve(Response.json({ token: 'short', expiresAt: Date.now() + 60_000 }));
      signal = input instanceof Request ? input.signal : init?.signal;
      return new Promise((resolve) => { complete = resolve; });
    };
    await act(async () => root.render(<Document><MarkdownImage src="./old.png" /></Document>));
    await act(async () => root.render(<Document><MarkdownImage src="https://cdn.test/new.png" /></Document>));
    complete?.(new Response(png)); await flush();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://cdn.test/new.png');
    expect(host.innerHTML).not.toContain('blob:');
    // Source replacement cancels publication; runtime disposal also aborts transport.
    await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://another.test', runtimeKey: 'media-test-switch' }));
    expect(signal?.aborted).toBe(true);
  });
  test('observes only its owned node and waits until it is near the viewport', async () => {
    let enter: (() => void) | undefined;
    const previous = window.IntersectionObserver;
    class Observer implements IntersectionObserver {
      root = null;
      rootMargin = '200px';
      readonly scrollMargin = '0px';
      thresholds = [0];
      constructor(callback: IntersectionObserverCallback) {
        enter = () => callback([{ isIntersecting: true, intersectionRatio: 1, target: host, time: 0, boundingClientRect: host.getBoundingClientRect(), intersectionRect: host.getBoundingClientRect(), rootBounds: null }], this);
      }
      observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
    }
    Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: Observer });
    try {
      await act(async () => root.render(<Chat id="viewport"><MarkdownImage src="near.png" /></Chat>));
      await flush(); expect(requests).toEqual([]);
      await act(async () => enter?.()); await flush();
      expect(batches).toEqual([['near.png']]);
    } finally { Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: previous }); }
  });
  test('a document reads an image or a picture only once it comes near the visible part of its scroller', async () => {
    const observers: Array<{ options?: IntersectionObserverInit; targets: Element[]; enter: () => void }> = [];
    const previous = window.IntersectionObserver;
    class Observer implements IntersectionObserver {
      root = null;
      rootMargin = '';
      readonly scrollMargin = '0px';
      thresholds = [0];
      private readonly record: { options?: IntersectionObserverInit; targets: Element[]; enter: () => void };
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.record = { options, targets: [], enter: () => callback(this.record.targets.map((target) => ({ isIntersecting: true, intersectionRatio: 1, target, time: 0, boundingClientRect: host.getBoundingClientRect(), intersectionRect: host.getBoundingClientRect(), rootBounds: null })), this) };
        observers.push(this.record);
      }
      observe(target: Element) { this.record.targets.push(target); }
      unobserve() {} disconnect() {} takeRecords() { return []; }
    }
    Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: Observer });
    host.style.overflowY = 'auto';
    Object.defineProperties(host, { scrollHeight: { configurable: true, value: 5000 }, clientHeight: { configurable: true, value: 800 } });
    try {
      // A table scrolls sideways and computes `overflow-y: auto` too, but it is not the root.
      await act(async () => root.render(<Document scheme="light"><div style={{ overflowX: 'auto', overflowY: 'auto' }}><MarkdownImage src="./far.png" /></div><MarkdownPicture><MarkdownSource srcSet="./wide.png" /><MarkdownImage src="./fallback.png" /></MarkdownPicture></Document>));
      await flush();
      expect(requests).toEqual([]);
      expect(observers.map((observer) => [observer.options?.root, observer.options?.rootMargin])).toEqual([[host, '100% 0px'], [host, '100% 0px']]);
      expect(observers.map((observer) => observer.targets[0]?.tagName)).toEqual(['IMG', 'PICTURE']);

      await act(async () => observers[1]?.enter()); await flush(); await flush();
      const reads = () => requests.filter((url) => url.includes('/api/fs/raw')).map((url) => new URL(url).searchParams.get('path'));
      expect(reads()).toEqual(['/repo/docs/wide.png', '/repo/docs/fallback.png']);

      await act(async () => observers[0]?.enter()); await flush(); await flush();
      expect(reads()).toEqual(['/repo/docs/wide.png', '/repo/docs/fallback.png', '/repo/docs/far.png']);

      Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
      await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://proxy.test', requestHeaders: { 'X-Proxy': 'fixture' } }));
      requests = []; observers.length = 0;
      await act(async () => root.render(<Document><MarkdownVideo src="./far.mp4" /></Document>)); await flush();
      expect(reads()).toEqual([]);
      expect(observers.map((observer) => [observer.options?.root, observer.options?.rootMargin])).toEqual([[host, '100% 0px']]);
      await act(async () => observers[0]?.enter()); await flush();
      expect(reads()).toEqual(['/repo/docs/far.mp4']);
      expect(host.querySelector('video')?.src.startsWith('blob:')).toBe(true);

      await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime.test', clientToken: null, requestHeaders: {} }));
      observers.length = 0;
      await act(async () => root.render(<Document><MarkdownVideo src="./direct.mp4" /></Document>)); await flush();
      expect(observers).toHaveLength(0);
      expect(host.querySelector('video')?.src).toContain('path=%2Frepo%2Fdocs%2Fdirect.mp4');
    } finally { Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: previous }); }
  });
  test('a picture source of the other theme is read only once the theme switches to it', async () => {
    const picture = (scheme: 'light' | 'dark') => <Document scheme={scheme}><MarkdownPicture><MarkdownSource media="(prefers-color-scheme: dark)" srcSet="./dark.png" /><MarkdownImage src="./light.png" /></MarkdownPicture></Document>;
    const reads = () => requests.filter((url) => url.includes('/api/fs/raw')).map((url) => new URL(url).searchParams.get('path'));
    await act(async () => root.render(picture('light'))); await flush(); await flush();
    expect(reads()).toEqual(['/repo/docs/light.png']);
    expect(host.querySelector('source')?.hasAttribute('srcset')).toBe(false);
    await act(async () => root.render(picture('dark'))); await flush(); await flush();
    expect(reads()).toEqual(['/repo/docs/light.png', '/repo/docs/dark.png']);
    expect(host.querySelector('source')?.getAttribute('srcset')).toBe('blob:document-image');
  });
  test('a body reads a project upload route itself and leaves any other path a plain address', async () => {
    const upload = '/api/source-control/gitlab/uploads/66dbcd21ec5d24ed6ea225176098d52b/shot.png?owner=team';
    await act(async () => root.render(<MarkdownMediaProvider content="body" mode="document" directory="/repo" settled><MarkdownImage src={upload} alt="shot" /></MarkdownMediaProvider>));
    await flush();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:document-image');
    expect(requests).toEqual([`https://runtime.test${upload}`]);
    requests = [];
    await act(async () => root.render(<MarkdownMediaProvider content="other" mode="document" directory="/repo" settled><MarkdownImage src="/api/fs/raw?path=/etc/passwd" alt="other" /></MarkdownMediaProvider>));
    await flush();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/api/fs/raw?path=/etc/passwd');
    expect(requests).toEqual([]);
  });
  test('a body reads a failed project upload again when it is shown again', async () => {
    const upload = '/api/source-control/gitlab/uploads/66dbcd21ec5d24ed6ea225176098d52b/shot.png?owner=team';
    const answered = globalThis.fetch;
    globalThis.fetch = async () => new Response(null, { status: 503 });
    const body = (shown: boolean) => <MarkdownMediaProvider content="body" mode="document" directory="/repo" settled>{shown ? <MarkdownImage src={upload} alt="shot" /> : null}</MarkdownMediaProvider>;
    await act(async () => root.render(body(true)));
    await flush();
    expect(host.querySelector('[data-oc-media-state="failed"]')).not.toBeNull();
    globalThis.fetch = answered;
    await act(async () => root.render(body(false)));
    await act(async () => root.render(body(true)));
    await flush();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:document-image');
  });
  test('local mode keeps relative sources and document images remain valid children of picture', async () => {
    await act(async () => root.render(<MarkdownMediaProvider content="local" mode="local" directory="/repo" settled><MarkdownImage src="./local.png" /></MarkdownMediaProvider>));
    await flush(); expect(host.querySelector('img')?.getAttribute('src')).toBe('./local.png'); expect(requests).toEqual([]);
    await act(async () => root.render(<Document><MarkdownPicture><MarkdownSource srcSet="https://cdn.test/theme.svg" /><MarkdownImage src="https://cdn.test/fallback.svg" /></MarkdownPicture></Document>));
    await flush();
    expect(host.querySelector('picture > img')?.getAttribute('src')).toBe('https://cdn.test/fallback.svg');
    expect(host.querySelector('picture button')).toBeNull();
  });
  test('opens a gallery across mounted message parts with original copy sources', async () => {
    const popups: import('../message/types').ToolPopupContent[] = [];
    const part = (source: string) => <MarkdownMediaProvider content={source} mode="assistant" sessionId="gallery" messageId="message" directory="/repo" settled onShowPopup={(popup) => popups.push(popup)}><MarkdownImage src={source} /></MarkdownMediaProvider>;
    await act(async () => root.render(<>{part('a.png')}{part('b.png')}</>)); await flush(); await flush();
    for (const image of host.querySelectorAll('img')) {
      Object.defineProperties(image, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
      await act(async () => image.dispatchEvent(new window.Event('load')));
    }
    await act(async () => host.querySelector('button')?.click()); await flush();
    expect(popups[0]?.image?.gallery).toHaveLength(2);
    expect(popups[0]?.image?.index).toBe(0);
    expect(host.querySelector('img')?.getAttribute('data-oc-media-source')).toBe('a.png');
    expect(host.querySelector('img')?.getAttribute('src')).toContain('/api/fs/raw');
  });
  test('local video keeps its label until metadata loads and never bridges a whole video in VS Code', async () => {
    await act(async () => root.render(<Chat settled={false} id="local-video"><MarkdownVideo src="clip.mp4" /></Chat>));
    expect(host.querySelector('[data-oc-media-label] use')?.getAttribute('href')).toBe('#oc-file-video');
    await act(async () => root.render(<Chat id="local-video"><MarkdownVideo src="clip.mp4" /></Chat>)); await flush();
    expect(host.textContent).toContain('clip.mp4');
    expect(host.querySelector('[data-oc-media-state="loading"]')).not.toBeNull();
    const video = host.querySelector('video');
    expect(video?.src).toContain('/api/fs/raw?path=%2Frepo%2Fclip.mp4');
    expect(requests.some((url) => url.includes('/api/fs/raw'))).toBe(false);
    expect(video?.hidden).toBe(true);
    await act(async () => video?.dispatchEvent(new window.Event('loadedmetadata')));
    expect(host.querySelector('video')?.hidden).toBe(false);
    Object.defineProperty(window, '__VSCODE_CONFIG__', { configurable: true, value: { workspaceFolder: '/repo' } });
    requests.length = 0;
    await act(async () => root.render(<Chat id="bridge-video"><MarkdownVideo src="clip.mp4" /></Chat>)); await flush();
    expect(host.querySelector('video')).toBeNull(); expect(requests).toEqual([]);
    expect(host.querySelector('[data-oc-media-state="failed"]')?.getAttribute('title')).toBe('Preview unavailable');
  });
  test('Relay preserves chat grants and owns each video URL until source change, disconnect or unmount', async () => {
    const reads: string[] = [];
    const tunnel: RelayTunnelClient = {
      fetch: async (input) => {
        const url = String(input);
        reads.push(url);
        if (url.includes('markdown-image-grants')) return Response.json({ results: [
          { source: 'clip.mp4', status: 'ready', path: '/tmp/clip.mp4', outsideFileGrant: 'fixture' },
        ] });
        return new Response('clip', { headers: { 'content-type': 'video/mp4' } });
      },
      openWebSocket() { throw new Error('unused'); },
      getStatus: () => ({ state: 'connected' }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    };
    adoptRelayTunnel({ relayUrl: 'wss://relay.example/ws', serverId: 'srv_test', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'eA', y: 'eQ' } }, tunnel);
    const upload = '/api/source-control/gitlab/uploads/66dbcd21ec5d24ed6ea225176098d52b/clip.mp4?owner=team';
    let created = 0;
    Object.assign(URL, { createObjectURL: () => `blob:clip-${++created}` });
    try {
      await act(async () => root.render(<Chat><MarkdownVideo src="clip.mp4" /></Chat>));
      expect(host.querySelector('video')?.src).toBe('blob:clip-1');
      expect(reads[1]).toContain('path=%2Ftmp%2Fclip.mp4');
      expect(reads[1]).toContain('outsideFileGrant=fixture');
      expect(host.innerHTML).not.toContain('fixture');
      const show = (src: string) => act(async () => root.render(<Document><MarkdownVideo src={src} /></Document>));
      await show('./one.mp4');
      await show('./two.mp4');
      expect(reads.at(-1)).toContain('path=%2Frepo%2Fdocs%2Ftwo.mp4');
      expect(revoked).toEqual(['blob:clip-1', 'blob:clip-2']);
      await act(async () => root.render(<MarkdownMediaProvider content="body" mode="document" directory="/repo" settled><MarkdownVideo src={upload} /></MarkdownMediaProvider>));
      expect(reads.at(-1)).toBe(upload);
      expect(host.querySelector('video')?.src).toBe('blob:clip-4');
      expect(requests).toEqual([]);
      await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'other' }));
      expect(revoked).toEqual(['blob:clip-1', 'blob:clip-2', 'blob:clip-3', 'blob:clip-4']);
      expect(host.querySelector('video')?.src.startsWith('blob:')).not.toBe(true);
    } finally {
      deactivateRelayTunnel();
      await act(async () => root.render(null));
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    }
  });
  test('switching a protected source cancels its pending body and a denied video never retries directly', async () => {
    Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
    let cancelled = false;
    globalThis.fetch = async (input) => {
      requests.push(String(input));
      if (String(input).includes('pending.mp4')) return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
      return new Response(null, { status: 403 });
    };
    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://proxy.test', requestHeaders: { 'X-Proxy': 'fixture' } });
      await act(async () => root.render(<Document><MarkdownVideo src="pending.mp4" /></Document>));
      await act(async () => root.render(<Document><MarkdownVideo src="denied.mp4" /></Document>));
      expect(cancelled).toBe(true);
      expect(host.querySelector('video')).toBeNull();
      expect(host.querySelector('[data-oc-media-state="failed"]')?.textContent).toBe('denied.mp4');
      expect(requests.filter((url) => url.includes('/api/fs/raw'))).toHaveLength(2);
    } finally {
      await act(async () => root.render(null));
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    }
  });
  test('linked private clips stay labels and never fetch the video as an image', async () => {
    Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
    const upload = '/api/source-control/github/uploads/0123456789abcdef/demo.mp4?owner=team';
    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://proxy.test', requestHeaders: { 'X-Proxy': 'fixture' } });
      await act(async () => root.render(
        <MarkdownMediaProvider content="body" mode="document" directory="/repo" settled>
          <a href="https://example.test/"><MarkdownMediaLinkContext.Provider value>
            <MarkdownImage src={upload} alt="demo" />
            <MarkdownImage src={upload.replace('demo.mp4', 'asset')} alt="clip.mp4" />
          </MarkdownMediaLinkContext.Provider></a>
        </MarkdownMediaProvider>,
      ));
      expect(requests.filter((url) => url.includes('/uploads/'))).toEqual([]);
      expect(host.querySelector('img,video,button')).toBeNull();
      expect(host.querySelectorAll('a [data-oc-media-label]')).toHaveLength(2);
    } finally {
      await act(async () => root.render(null));
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    }
  });
  test('the image reader cancels a video response even when an upload has no extension', async () => {
    const owner = new MarkdownMediaOwner({ directory: '/repo', mode: 'document' });
    let cancelled = false;
    globalThis.fetch = async () => new Response(new ReadableStream({
      cancel() { cancelled = true; },
    }), { headers: { 'content-type': 'video/webm' } });
    try {
      const pending = owner.resolve('/api/source-control/github/uploads/0123456789abcdef/asset?owner=team');
      await expect(pending).rejects.toThrow();
      expect(cancelled).toBe(true);
    } finally {
      owner.dispose();
    }
  });
  test('protected document video stops at the declared preview limit, offers Download and resets on source change', async () => {
    Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
    let cancelled = false;
    globalThis.fetch = async (input, init) => {
      requests.push(String(input));
      if (new Headers(init?.headers).get('x-proxy') !== 'fixture') return new Response(null, { status: 403 });
      if (String(input).includes('large.mp4')) {
        return new Response(new ReadableStream({ cancel: () => { cancelled = true; } }), {
          headers: { 'Content-Length': String(MAX_OPEN_FILE_BYTES + 1), 'Content-Type': 'video/mp4' },
        });
      }
      return new Response('clip', { headers: { 'Content-Type': 'video/mp4' } });
    };
    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://proxy.test', requestHeaders: { 'X-Proxy': 'fixture' } });
      await act(async () => root.render(<Document><MarkdownVideo src="large.mp4" /></Document>));
      expect(cancelled).toBe(true);
      expect(host.textContent).toContain('10 MB');
      expect(host.querySelector('button')?.textContent).toContain('Download');
      expect(host.querySelector('video')).toBeNull();
      await act(async () => root.render(<Document><MarkdownVideo src="small.mp4" /></Document>));
      expect(host.textContent).not.toContain('10 MB');
      expect(host.querySelector('video')?.src.startsWith('blob:')).toBe(true);
      await act(async () => root.render(null));
      expect(revoked).toHaveLength(1);
    } finally {
      await act(async () => switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null }));
    }
  });
  test('a linked document picture is drawn even when its alt text names a video', async () => {
    await act(async () => root.render(<Document><a href="https://example.com/demo.mp4"><MarkdownMediaLinkContext.Provider value>
      <MarkdownImage src="./thumb.png" alt="demo.mp4" />
    </MarkdownMediaLinkContext.Provider></a></Document>));
    await flush();
    expect(host.querySelector('a > img')?.getAttribute('src')).toBe('blob:document-image');
    expect(host.querySelector('[data-oc-media-label]')).toBeNull();
  });
  describe('uploads read through the runtime', () => {
    const clip = 'https://github.com/acme/app/blob/main/demo.mp4?raw=true';
    const context = { instance: 'github.com', directory: '/repo', repositoryId: 'id', accountId: 'account', bindingRevision: 1, provider: 'github', primaryRemote: 'origin' };
    const project = { owner: 'acme', repo: 'app', source: 'origin' } as const;
    const show = async (src: string) => {
      await act(async () => root.render(<MarkdownMediaProvider content="body" mode="document" directory="/repo" settled><MarkdownVideo src={src} /></MarkdownMediaProvider>));
      await flush();
    };
    const failVideo = () => act(async () => { host.querySelector('video')?.dispatchEvent(new window.Event('error')); });
    const githubRoute = () => {
      const urls = uploadUrls(context, project, true);
      return urls.media(urls.absolute?.(new URL(clip)) ?? '');
    };
    const oversized = async () => new Response('x', { headers: { 'Content-Length': String(MAX_OPEN_FILE_BYTES + 1), 'Content-Type': 'video/mp4' } });
    beforeEach(() => {
      Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://proxy.test', clientToken: 'client-secret', requestHeaders: { 'X-Proxy': 'fixture' } });
    });
    afterEach(async () => {
      await act(async () => root.render(null));
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    });

    test('a public oversized clip plays from its host without client credentials', async () => {
      globalThis.fetch = oversized;
      await show(githubRoute());
      expect(host.querySelector('video')?.getAttribute('src')).toBe(clip);
      await act(async () => host.querySelector('video')?.dispatchEvent(new window.Event('loadedmetadata')));
      expect(host.querySelector('video')?.hidden).toBe(false);
      expect(host.querySelector('button')).toBeNull();
      for (const secret of ['client-secret', 'fixture', 'oc_url_token', 'accountId']) expect(host.innerHTML).not.toContain(secret);
    });
    test('a private oversized clip shows the limit with Download once the host refuses it', async () => {
      globalThis.fetch = oversized;
      await show(githubRoute());
      await failVideo();
      expect(host.querySelector('video')).toBeNull();
      expect(host.textContent).toContain('10 MB');
      expect(host.querySelector('button')?.textContent).toContain('Download');
    });
    test('an oversized clip keeps its Download when no later source plays', async () => {
      const answered = globalThis.fetch;
      let later = 404;
      globalThis.fetch = async (input, init) => {
        const url = String(input);
        if (url.includes('url-token')) return answered(input, init);
        return url.includes('large.mp4') || url.includes('/uploads/') ? oversized() : new Response('clip', { status: later });
      };
      const showSources = async (first: string, second: string, files: boolean) => {
        const video = <MarkdownVideo><source src={first} /><source src={second} /></MarkdownVideo>;
        await act(async () => root.render(files ? <Document>{video}</Document>
          : <MarkdownMediaProvider content="body" mode="document" directory="/repo" settled>{video}</MarkdownMediaProvider>));
        await flush();
      };
      await showSources('large.mp4', 'missing.webm', true);
      expect(host.querySelector('bdi')?.textContent).toBe('large.mp4');
      expect(host.querySelector('button')?.textContent).toContain('Download');

      await showSources(githubRoute(), 'https://cdn.test/missing.webm', false);
      expect(host.querySelector('video')?.getAttribute('src')).toBe(clip);
      await failVideo();
      expect(host.querySelector('video')?.getAttribute('src')).toBe('https://cdn.test/missing.webm');
      expect(host.querySelector('button')).toBeNull();
      await failVideo();
      expect(host.querySelector('bdi')?.textContent).toBe('demo.mp4');
      expect(host.querySelector('button')?.textContent).toContain('Download');

      later = 200;
      await showSources('large.mp4', 'small.webm', true);
      expect(host.querySelector('video')?.src.startsWith('blob:')).toBe(true);
      expect(host.querySelector('button')).toBeNull();
    });
    test('a failed read of a GitHub or GitLab clip tries the host and then links to it', async () => {
      globalThis.fetch = async () => new Response(null, { status: 403 });
      const path = '/uploads/66dbcd21ec5d24ed6ea225176098d52b/clip%20one.mp4';
      const gitlab = uploadUrls({ ...context, provider: 'gitlab', instance: 'https://gitlab.test/code' }, { ...project, owner: 'group/team' });
      for (const [route, address] of [[githubRoute(), clip], [gitlab.media(path), `https://gitlab.test/code/group/team/app${path}`]]) {
        await show(route);
        expect(host.querySelector('video')?.getAttribute('src')).toBe(address);
        await failVideo();
        expect(host.querySelector('a')?.getAttribute('href')).toBe(address);
        expect(host.querySelector('button')).toBeNull();
      }
    });
    test('a route that names no web address stays a plain label', async () => {
      globalThis.fetch = async () => new Response(null, { status: 403 });
      await show(`/api/source-control/github/uploads/${Buffer.from('javascript:alert(document.domain)').toString('base64url')}/demo.mp4?owner=acme`);
      expect(host.querySelector('video,a,button')).toBeNull();
      expect(host.textContent).toBe('demo.mp4');
    });
  });
  test('a clip that hits the read deadline offers Download, while a denied or abandoned read does not', async () => {
    Object.assign(window, { Capacitor: { isNativePlatform: () => true } });
    const originalSetTimeout = globalThis.setTimeout;
    let expire: (() => void) | undefined;
    globalThis.setTimeout = Object.assign((run: () => void, ms?: number) => {
      if (ms === 30_000) expire = run;
      return originalSetTimeout(run, ms);
    }, originalSetTimeout);
    const answered = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (String(input).includes('url-token')) return answered(input, init);
      if (String(input).includes('denied.mp4')) return new Response(null, { status: 403 });
      return new Response(new ReadableStream({}), { headers: { 'Content-Type': 'video/mp4' } });
    };
    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://proxy.test', requestHeaders: { 'X-Proxy': 'fixture' } });
      await act(async () => root.render(<Document><MarkdownVideo src="slow.mp4" /></Document>)); await flush();
      expect(host.querySelector('[data-oc-media-state="loading"]')).not.toBeNull();
      await act(async () => expire?.()); await flush();
      expect(host.textContent).toContain('Preview unavailable');
      expect(host.textContent).not.toContain('10 MB');
      expect(host.querySelector('button')?.textContent).toContain('Download');
      await act(async () => root.render(<Document><MarkdownVideo src="abandoned.mp4" /></Document>)); await flush();
      await act(async () => root.render(<Document><MarkdownVideo src="denied.mp4" /></Document>)); await flush();
      expect(host.querySelector('button')).toBeNull();
      expect(host.querySelector('[data-oc-media-state="failed"]')?.textContent).toBe('denied.mp4');
    } finally {
      globalThis.setTimeout = originalSetTimeout;
      await act(async () => root.render(null));
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    }
  });
  test('uses original safe source metadata when sanitation removed src and isolates failed media', async () => {
    globalThis.fetch = async (input, init) => {
      requests.push(String(input));
      if (String(input).includes('url-token')) return Response.json({ token: 'short', expiresAt: Date.now() + 60_000 });
      const body = JSON.parse(String(init?.body)) as { sources: string[] };
      batches.push(body.sources);
      return Response.json({ results: body.sources.map((source) => source === 'bad.png' ? { source, status: 'missing' } : { source, status: 'ready', path: `/repo/${source}` }) });
    };
    await act(async () => root.render(<Chat id="metadata"><MarkdownImage data-oc-media-source="original.png" /><MarkdownImage src="bad.png" /><MarkdownImage src="data:image/png;base64,YmFk" /></Chat>)); await flush();
    expect(host.querySelectorAll('img')).toHaveLength(1);
    expect(host.querySelector('img')?.getAttribute('data-oc-media-source')).toBe('original.png');
    expect(host.textContent).toContain('bad.png');
    expect(host.querySelector('[data-oc-media-source="bad.png"][data-oc-media-state="failed"]')?.getAttribute('title')).toBe("Image couldn't load");
    expect(batches).toEqual([['original.png', 'bad.png']]);
  });
  test('groups a paragraph only once every image has known dimensions', async () => {
    const node = { type: 'element' as const, tagName: 'p', properties: {}, children: ['one.png', 'two.png'].map((src) => ({ type: 'element' as const, tagName: 'img', properties: { src }, children: [] })) };
    await act(async () => root.render(<Chat id="row"><MarkdownParagraph node={node}><MarkdownImage src="one.png" /><MarkdownImage src="two.png" /></MarkdownParagraph></Chat>)); await flush();
    const images = host.querySelectorAll('img');
    expect(host.querySelector('p')?.getAttribute('data-oc-media-row')).toBeNull();
    for (const [index, image] of Array.from(images).entries()) {
      Object.defineProperties(image, { naturalWidth: { value: index ? 200 : 100 }, naturalHeight: { value: 100 } });
      await act(async () => image.dispatchEvent(new window.Event('load')));
    }
    expect(host.querySelector('p')?.getAttribute('data-oc-media-row')).toBe('true');
    expect(images[0]?.style.width).toBe('100%');
    expect(host.querySelector('p')?.style.maxWidth).toContain('100px');
  });
  test('images seen before take their row and size in the first commit, and a failed one gives its place back', async () => {
    const sources = ['seen-one.png', 'seen-two.png'];
    const node = { type: 'element' as const, tagName: 'p', properties: {}, children: sources.map((src) => ({ type: 'element' as const, tagName: 'img', properties: { src }, children: [] })) };
    let first = '';
    const Probe = () => { React.useLayoutEffect(() => { queueMicrotask(() => { first ||= host.innerHTML; }); }); return null; };
    const show = async (id: string) => {
      first = '';
      await act(async () => root.render(<Chat key={id} id={id}><MarkdownParagraph node={node}>{sources.map((src) => <MarkdownImage key={src} src={src} />)}</MarkdownParagraph><Probe /></Chat>));
      await flush();
    };
    await show('seen-first');
    expect(first).not.toContain('aspect-ratio');
    for (const image of Array.from(host.querySelectorAll('img'))) {
      Object.defineProperties(image, { naturalWidth: { value: 400 }, naturalHeight: { value: 100 } });
      await act(async () => image.dispatchEvent(new window.Event('load')));
    }
    await show('seen-again');
    expect(first).toContain('data-oc-media-row="true"');
    expect(first.match(/aspect-ratio: 400 \/ 100/g)).toHaveLength(2);
    expect(first).toContain('seen-one.png');

    await act(async () => host.querySelector('img')?.dispatchEvent(new window.Event('error')));
    expect(host.innerHTML).toContain('data-oc-media-state="failed"');
    expect(host.innerHTML.match(/aspect-ratio/g)).toHaveLength(1);
    await show('seen-after-failure');
    expect(first.match(/aspect-ratio/g)).toHaveLength(1);
  });
  test('VS Code rejects outside and oversized workspace images without grant requests or raw-file reads', async () => {
    Object.defineProperty(window, '__VSCODE_CONFIG__', { configurable: true, value: { workspaceFolder: '/repo' } });
    globalThis.fetch = async (input) => { requests.push(String(input)); return Response.json({ isFile: true, size: 11 * 1024 * 1024 }); };
    await act(async () => root.render(<Chat id="bridge-images"><MarkdownImage src="/outside/secret.png" /><MarkdownImage src="large.png" /></Chat>)); await flush();
    expect(host.querySelector('img')).toBeNull();
    expect(requests).toHaveLength(1); expect(requests[0]).toContain('/api/fs/stat');
    expect(host.textContent).toContain('secret.png'); expect(host.textContent).toContain('large.png');
  });
  test('picture keeps a valid fallback image while a document source is still loading', async () => {
    globalThis.fetch = () => new Promise(() => {});
    await act(async () => root.render(<Document><MarkdownPicture><MarkdownSource srcSet="./theme.png" /><MarkdownImage src="./fallback.png" alt="fallback" /></MarkdownPicture></Document>));
    expect(host.querySelector('picture > img')?.getAttribute('alt')).toBe('fallback');
    expect(host.querySelector('picture > span')).toBeNull();
    expect(host.querySelector('picture > img')?.hasAttribute('src')).toBe(false);
  });
  test('refreshes expired grants once per part when opening a multi-image gallery', async () => {
    const part = <MarkdownMediaProvider content="expiry" mode="assistant" sessionId="expiry" messageId="expiry" directory="/repo" settled onShowPopup={() => {}}><MarkdownImage src="first.png" /><MarkdownImage src="second.png" /></MarkdownMediaProvider>;
    globalThis.fetch = async (input, init) => {
      if (String(input).includes('url-token')) return Response.json({ token: 'short', expiresAt: Date.now() + 60_000 });
      const body = JSON.parse(String(init?.body)) as { sources: string[] }; batches.push(body.sources);
      return Response.json({ results: body.sources.map((source) => ({ source, status: 'ready', path: `/repo/${source}`, expiresAt: 1 })) });
    };
    await act(async () => root.render(part)); await flush();
    for (const image of host.querySelectorAll('img')) {
      Object.defineProperties(image, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
      await act(async () => image.dispatchEvent(new window.Event('load')));
    }
    expect(batches).toHaveLength(1);
    await act(async () => host.querySelector('button')?.click()); await flush();
    expect(batches).toHaveLength(2);
  });
  test('over the relay, opening the viewer reads nothing more through the tunnel', async () => {
    const reads: string[] = [];
    const tunnel: RelayTunnelClient = {
      fetch: async (input) => {
        const url = String(input); reads.push(url);
        if (url.includes('markdown-image-grants')) return Response.json({ results: [{ source: 'first.png', status: 'ready', path: '/repo/first.png', expiresAt: 1 }] });
        return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'), { headers: { 'content-type': 'image/png' } });
      },
      openWebSocket() { throw new Error('unused'); },
      getStatus: () => ({ state: 'connected' }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    };
    adoptRelayTunnel({ relayUrl: 'wss://relay.example/ws', serverId: 'srv_test', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'eA', y: 'eQ' } }, tunnel);
    class Reader {
      result: string | null = null;
      onload: (() => void) | null = null;
      readAsDataURL(blob: Blob) {
        void blob.arrayBuffer().then((bytes) => {
          this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`;
          this.onload?.();
        });
      }
    }
    const originalReader = globalThis.FileReader;
    Object.assign(globalThis, { FileReader: Reader });
    let shown = '';
    try {
      await act(async () => root.render(<MarkdownMediaProvider content="viewer" mode="assistant" sessionId="viewer" messageId="viewer" directory="/repo" settled onShowPopup={(popup) => { shown = popup.image?.url ?? ''; }}><MarkdownImage src="first.png" /></MarkdownMediaProvider>));
      for (let i = 0; i < 50 && !host.querySelector('img'); i += 1) await flush();
      const image = host.querySelector('img');
      if (!image) throw new Error('image was not drawn');
      Object.defineProperties(image, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
      await act(async () => image.dispatchEvent(new window.Event('load')));
      const count = reads.length;
      await act(async () => host.querySelector('button')?.click()); await flush();
      expect(shown.startsWith('data:image/png;base64,')).toBe(true);
      expect(reads).toHaveLength(count);
    } finally {
      deactivateRelayTunnel();
      Object.assign(globalThis, { FileReader: originalReader });
    }
  });

  test('reference documents without a file owner preserve their inline local source', async () => {
    await act(async () => root.render(<MarkdownMediaProvider content="reference" mode="document" directory="/repo" settled><MarkdownImage src="reference.png" /></MarkdownMediaProvider>)); await flush();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('reference.png');
    expect(requests).toEqual([]);
  });
  test('replaces document transport and object URLs after same-runtime credential renewal', async () => {
    await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime.test', runtimeKey: 'same-device' }));
    await act(async () => root.render(<Document><MarkdownImage src="./renew.png" /></Document>)); await flush();
    const firstReads = requests.filter((url) => url.includes('/api/fs/raw')).length;
    await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime.test', runtimeKey: 'same-device', clientToken: 'renewed' })); await flush();
    expect(requests.filter((url) => url.includes('/api/fs/raw')).length).toBe(firstReads + 1);
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:document-image');
    expect(revoked).toHaveLength(1);
  });
  test('real document processing retains an alt-only picture fallback and resolves selected sources', async () => {
    await act(async () => root.render(<Document><Streamdown mode="static" {...getMarkdownProcessingOptions(true, false)} components={{ img: MarkdownImage, picture: MarkdownPicture, source: MarkdownSource, p: MarkdownParagraph }} controls={{ image: false }}>{'<picture><source srcset="./hero.png" media="(prefers-color-scheme: dark)"><img alt="Hero"></picture>'}</Streamdown></Document>)); await flush();
    expect(host.querySelector('picture > img')?.getAttribute('alt')).toBe('Hero');
    expect(host.querySelector('source')?.getAttribute('srcset')).toBe('blob:document-image');
    expect(host.querySelector('source')?.getAttribute('media')).toBe('(min-width: 0px)');
  });
  test('real assistant processing preserves and validates an embedded PNG source', async () => {
    const source = 'data:image/png;base64,iVBORw0KGgoAAAAA';
    await act(async () => root.render(<Chat id="parsed-data"><Streamdown mode="static" {...getMarkdownProcessingOptions(false, false)} components={{ img: MarkdownImage, p: MarkdownParagraph }}>{`![embedded](${source})`}</Streamdown></Chat>)); await flush();
    expect(host.querySelector('img')?.getAttribute('src')).toBe(source);
    expect(host.querySelector('img')?.getAttribute('data-oc-media-source')).toBe(source);
  });
  test('signed active-runtime video errors refresh URL auth and retain the bounded player', async () => {
    setRuntimeUrlAuthToken('expired', 1);
    await act(async () => root.render(<Chat><MarkdownVideo title="clip.mp4"><source src="https://runtime.test/api/fs/raw?path=%2Frepo%2Fclip.mp4&directory=%2Frepo&oc_url_token=expired" /></MarkdownVideo></Chat>));
    const video = host.querySelector('video');
    if (!video) throw new Error('Missing player');
    video.currentTime = 12;
    await act(async () => video.dispatchEvent(new window.Event('error'))); await flush();
    expect(host.querySelector('video')).toBe(video);
    expect(requests.some((url) => url.includes('url-token'))).toBe(true);
    expect(video.getAttribute('src')).toContain('oc_url_token=short-lived');
    await act(async () => video.dispatchEvent(new window.Event('loadedmetadata')));
    expect(video.currentTime).toBe(12);
    expect(video.getAttribute('data-oc-media-source')).toBe('');
    await act(async () => video.dispatchEvent(new window.Event('error')));
    expect(host.querySelector('video')).toBeNull();
    expect(host.querySelector('a')).toBeNull();
  });
  test('a foreign signed-looking raw video URL never triggers runtime auth refresh', async () => {
    await act(async () => root.render(<Chat><MarkdownVideo src="https://foreign.test/api/fs/raw?path=clip.mp4&oc_url_token=foreign" title="clip.mp4" /></Chat>));
    await act(async () => host.querySelector('video')?.dispatchEvent(new window.Event('error')));
    expect(requests).toEqual([]);
    expect(host.querySelector('video')).toBeNull();
    expect(host.querySelector('a')).toBeNull();
    expect(host.innerHTML).not.toContain('foreign');
  });
  test('same-device renewal discards recovered video credentials and resets its first-error retry', async () => {
    const source = 'https://runtime.test/api/fs/raw?path=clip.mp4&oc_url_token=original';
    await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime.test', runtimeKey: 'video-device' }));
    setRuntimeUrlAuthToken('before-renewal', Date.now() + 60_000);
    await act(async () => root.render(<Chat><MarkdownVideo src={source} title="clip.mp4" /></Chat>));
    await act(async () => host.querySelector('video')?.dispatchEvent(new window.Event('error'))); await flush();
    expect(host.querySelector('video')?.getAttribute('src')).toContain('before-renewal');
    await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime.test', runtimeKey: 'video-device', clientToken: 'new-credential' }));
    expect(host.querySelector('video')?.getAttribute('src')).toBe(source);
    setRuntimeUrlAuthToken('after-renewal', Date.now() + 60_000);
    await act(async () => host.querySelector('video')?.dispatchEvent(new window.Event('error'))); await flush();
    expect(host.querySelector('video')?.getAttribute('src')).toContain('after-renewal');
    expect(host.innerHTML).not.toContain('before-renewal');
  });
  test('Plan-equivalent actual renderer resolves document assets without enabling raw HTML', async () => {
    const mediaFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = String(input);
      if (url.includes('/api/fs/raw') || url.includes('/auth/')) return mediaFetch(input, init);
      if (url.includes('/api/fs/home')) return Promise.resolve(Response.json({ home: '/home/user' }));
      return Promise.resolve(Response.json([]));
    };
    const { MarkdownContent } = await import('../MarkdownRendererImpl');
    const { I18nProvider } = await import('@/lib/i18n');
    await act(async () => root.render(<I18nProvider><MarkdownContent content="![flow](../assets/flow.png)" directory="/repo" enableFileReferences={false} documentAssets={{ filePath: '/home/user/plans/plan.md', workspaceRoot: '/repo', onOpenFile: () => {}, colorScheme: 'dark' }} /></I18nProvider>)); await flush();
    expect(requests.some((url) => url.includes('path=%2Fhome%2Fuser%2Fassets%2Fflow.png'))).toBe(true);
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:document-image');
    await act(async () => root.render(<I18nProvider><MarkdownContent content={'<picture><source srcset="./hero.png"><img alt="Hero"></picture>'} directory="/repo" allowRawHtml enableFileReferences={false} documentAssets={{ filePath: '/repo/docs/readme.md', workspaceRoot: '/repo', onOpenFile: () => {}, colorScheme: 'dark' }} /></I18nProvider>)); await flush();
    expect(host.querySelector('picture > img')?.getAttribute('alt')).toBe('Hero');
    expect(host.querySelector('picture > source')?.getAttribute('srcset')).toBe('blob:document-image');
  });

  test('document images and saved copies work without AbortSignal.any or AbortSignal.timeout and release their listeners', async () => {
    const anyDescriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
    const timeoutDescriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
    if (anyDescriptor) Reflect.deleteProperty(AbortSignal, 'any');
    if (timeoutDescriptor) Reflect.deleteProperty(AbortSignal, 'timeout');
    const original = globalThis.fetch;
    const signals: AbortSignal[] = [];
    let behavior: 'answer' | 'pending' = 'answer';
    globalThis.fetch = (_input, init) => {
      if (init?.signal) signals.push(init.signal);
      if (init?.signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
      if (behavior === 'pending') return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
      return Promise.resolve(new Response(new Blob([png], { type: 'image/png' }), { headers: { 'content-type': 'image/png' } }));
    };
    try {
      const documentOwner = new MarkdownMediaOwner({ mode: 'document', directory: '/repo', documentAssets: { filePath: '/repo/readme.md', workspaceRoot: '/repo' } });
      expect(await documentOwner.resolve('./photo.png')).toBe('blob:document-image');
      const documentSignal = signals.at(-1);
      expect(documentSignal?.aborted).toBe(false);
      documentOwner.dispose();
      expect(documentSignal?.aborted).toBe(false);

      const data = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
      const localOwner = new MarkdownMediaOwner({ mode: 'local', directory: '/repo' });
      const abort = new AbortController();
      expect((await localOwner.load(data, abort.signal)).size).toBeGreaterThan(0);
      const loadedSignal = signals.at(-1);
      abort.abort();
      expect(loadedSignal?.aborted).toBe(false);

      const blocked = new AbortController();
      blocked.abort();
      await expect(localOwner.load(data, blocked.signal)).rejects.toThrow();

      const pendingAbort = new AbortController();
      behavior = 'pending';
      const pendingLoad = localOwner.load(data, pendingAbort.signal);
      const pendingSignal = signals.at(-1);
      pendingAbort.abort();
      await expect(pendingLoad).rejects.toThrow();
      expect(pendingSignal?.aborted).toBe(true);

      const pendingOwner = new MarkdownMediaOwner({ mode: 'document', directory: '/repo', documentAssets: { filePath: '/repo/readme.md', workspaceRoot: '/repo' } });
      const pendingResolve = pendingOwner.resolve('./other.png');
      const readSignal = signals.at(-1);
      pendingOwner.disconnect();
      await expect(pendingResolve).rejects.toThrow();
      expect(readSignal?.aborted).toBe(true);
    } finally {
      globalThis.fetch = original;
      if (anyDescriptor) Object.defineProperty(AbortSignal, 'any', anyDescriptor);
      if (timeoutDescriptor) Object.defineProperty(AbortSignal, 'timeout', timeoutDescriptor);
    }
  });
});
