import { afterAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement, HTMLTextAreaElement: browser.HTMLTextAreaElement,
  Event: browser.Event, FocusEvent: browser.FocusEvent, CustomEvent: browser.CustomEvent, MouseEvent: browser.MouseEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});

const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MessageFilesDisplay } = await import('./FileAttachment');
const { cachedPoster, extractVideoPoster } = await import('@/lib/video/poster');
const { SyncProvider } = await import('@/sync/sync-context');
const { useUIStore } = await import('@/stores/useUIStore');
const { ensureHomeDirectoryResolved } = await import('@/stores/useDirectoryStore');
const { OpenCode } = await import('@opencode/client');
import type { FilePart } from '@/lib/opencode/model';
import type { ToolPopupContent } from './message/types';

// The store looks the home directory up on import. An answer during a test changes the directory and restarts poster decoding.
await ensureHomeDirectoryResolved();

/** Build the same base64 data URL shape `fileAttachmentUrl` produces. */
const textDataUrl = (text: string, mime = 'text/plain'): string => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${mime};base64,${btoa(binary)}`;
};

let fileSeq = 0;
const file = (overrides: Partial<FilePart> = {}): FilePart => {
  fileSeq += 1;
  return {
    id: `file-${fileSeq}`,
    sessionID: 'session',
    messageID: 'message',
    type: 'file',
    mime: 'text/plain',
    filename: 'pasted-context-1.txt',
    url: textDataUrl('hello pasted world'),
    ...overrides,
  };
};

const sdk = OpenCode.make({
  baseUrl: 'http://localhost',
  fetch: async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } }),
});

const container = document.createElement('div');
document.body.appendChild(container);
const root = createRoot(container);
let popups: ToolPopupContent[] = [];

const renderFiles = async (files: FilePart[], compact: boolean) => {
  popups = [];
  const onShowPopup = (popup: ToolPopupContent) => {
    popups.push(popup);
  };
  await act(async () => {
    root.render(
      <SyncProvider sdk={sdk} directory="">
        <I18nProvider>
          <TooltipProvider>
            <MessageFilesDisplay files={files} onShowPopup={onShowPopup} compact={compact} />
          </TooltipProvider>
        </I18nProvider>
      </SyncProvider>,
    );
  });
};

const clickChip = async (chip: Element) => {
  await act(async () => {
    chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

afterAll(async () => {
  await act(async () => root.unmount());
  browser.close();
});

test('video posters skip a black first frame, reuse successful samples, and keep a playable fallback on decode failure', async () => {
  const clip = file({ filename: 'recording.mp4', mime: 'video/mp4', url: 'data:video/mp4;base64,AA==' });
  const videos: HTMLVideoElement[] = [];
  const create = document.createElement.bind(document);
  const image = 'data:image/jpeg;base64,AA==';
  let black = true;
  let duration = 11;
  Object.defineProperty(document, 'createElement', { configurable: true, value: (tag: string, options?: ElementCreationOptions) => {
    const element = create(tag, options);
    if (tag === 'video' && element instanceof window.HTMLVideoElement) {
      Object.defineProperties(element, { videoWidth: { value: 1920 }, videoHeight: { value: 1080 }, duration: { value: duration } });
      videos.push(element);
    }
    if (tag === 'canvas') {
      Object.defineProperties(element, {
        getContext: { value: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(64).fill(black ? 0 : 255) }) }) },
        toDataURL: { value: () => image },
      });
    }
    return element;
  } });
  try {
    await renderFiles([clip], true);
    const decoder = videos.find(video => video.hasAttribute('src'))!;
    const attempts = videos.length;
    await act(async () => { decoder.dispatchEvent(new Event('loadeddata')); });
    expect(decoder.currentTime).toBeGreaterThan(0);
    black = false;
    await act(async () => { decoder.dispatchEvent(new Event('seeked')); });
    expect(decoder.hasAttribute('src')).toBe(false);
    const tile = container.querySelector('button[aria-label="recording.mp4"]')!;
    expect(tile.querySelector('img')?.getAttribute('src')).toBe(image);
    expect(tile.textContent).toContain('0:11');
    expect(tile.classList.contains('h-16')).toBe(true);
    expect(tile.classList.contains('aspect-[16/10]')).toBe(true);
    await clickChip(tile);
    expect(popups[0].video).toEqual({ url: clip.url });
    await renderFiles([], true);
    await renderFiles([clip], true);
    expect(videos).toHaveLength(attempts);
    await renderFiles([{ ...clip, filename: 'bad-video-with-a-long-name.mp4', url: 'data:video/mp4;base64,AQ==' }], true);
    await act(async () => { videos.at(-1)!.dispatchEvent(new Event('error')); });
    const fallback = container.querySelector('button')!;
    expect(fallback.textContent).toContain('bad-video-with-a-long-name.mp4');
    expect(fallback.querySelector('img')).toBeNull();
    expect(fallback.querySelector('.line-clamp-2')).not.toBeNull();
    expect(fallback.disabled).toBe(false);

    black = true;
    const dark = { type: 'file' };
    const sampling = extractVideoPoster(dark, '', 'runtime', 'blob:dark', new AbortController().signal);
    const recording = videos.at(-1)!;
    recording.dispatchEvent(new Event('loadeddata'));
    for (const time of [0.15, 0.5, 1, 2]) {
      expect(recording.currentTime).toBe(time);
      recording.dispatchEvent(new Event('seeked'));
    }
    expect(await sampling).toEqual({ thumbnail: image, duration: '0:11' });
    expect(cachedPoster(dark, '', 'runtime')?.thumbnail).toBe(image);
    expect(recording.hasAttribute('src')).toBe(false);

    duration = 0.08;
    const short = extractVideoPoster(clip, 'short', 'runtime', 'blob:short', new AbortController().signal);
    const brief = videos.at(-1)!;
    brief.dispatchEvent(new Event('loadeddata'));
    expect(brief.currentTime).toBeCloseTo(0.072, 3);
    brief.currentTime = 0.072; // Chromium rounds the clamped seek down.
    brief.dispatchEvent(new Event('seeked'));
    expect(brief.hasAttribute('src')).toBe(false);
    expect(await short).toEqual({ thumbnail: image, duration: '0:00' });
    duration = 11;
    black = false;

    const controller = new AbortController();
    const pending = extractVideoPoster(clip, 'new', 'runtime', clip.url, controller.signal);
    controller.abort();
    expect(await pending).toBeNull();
    expect(videos.at(-1)?.hasAttribute('src')).toBe(false);
    const owners = Array.from({ length: 33 }, () => ({ type: 'file' }));
    for (const owner of owners) {
      const result = extractVideoPoster(owner, 'source', 'runtime', clip.url, new AbortController().signal);
      videos.at(-1)?.dispatchEvent(new Event('loadeddata'));
      expect((await result)?.duration).toBe('0:11');
    }
    expect(cachedPoster(owners[0], 'source', 'runtime')).toBeUndefined();
    expect(cachedPoster(owners[32], 'source', 'runtime')?.thumbnail).toBe(image);
    expect(cachedPoster(owners[32], 'source', 'another runtime')).toBeUndefined();
  } finally {
    Reflect.deleteProperty(document, 'createElement');
  }
});

describe('MessageFilesDisplay pasted text files', () => {
  test('a non-compact text chip opens the popup with the decoded content', async () => {
    await renderFiles([file()], false);

    const chip = [...container.querySelectorAll('button')].find((entry) => entry.textContent?.includes('pasted-context-1.txt'));
    expect(chip).toBeDefined();
    await clickChip(chip!);

    expect(popups).toHaveLength(1);
    expect(popups[0].open).toBe(true);
    expect(popups[0].title).toBe('pasted-context-1.txt');
    expect(popups[0].content).toBe('hello pasted world');
    expect(popups[0].image).toBeUndefined();
  });

  test('a compact text chip is clickable and opens the same popup', async () => {
    await renderFiles([file()], true);

    const chip = [...container.querySelectorAll('button')].find((entry) => entry.textContent?.includes('pasted-context-1.txt'));
    expect(chip).toBeDefined();
    await clickChip(chip!);

    expect(popups).toHaveLength(1);
    expect(popups[0].content).toBe('hello pasted world');
    expect(popups[0].image).toBeUndefined();
  });

  test('multibyte content survives the data URL decode', async () => {
    const content = 'héllo 模板 — second line';
    await renderFiles([file({ url: textDataUrl(content) })], false);

    const chip = [...container.querySelectorAll('button')].find((entry) => entry.textContent?.includes('pasted-context-1.txt'));
    await clickChip(chip!);

    expect(popups[0].content).toBe(content);
  });

  test('a compact image thumbnail keeps the image popup payload', async () => {
    await renderFiles([file({ mime: 'image/png', filename: 'shot.png', url: 'data:image/png;base64,aGVsbG8=' })], true);

    const chip = [...container.querySelectorAll('button')].find((entry) => entry.getAttribute('aria-label') === 'shot.png');
    expect(chip).toBeDefined();
    await clickChip(chip!);

    expect(popups).toHaveLength(1);
    expect(popups[0].content).toBe('');
    expect(popups[0].image?.url).toBe('data:image/png;base64,aGVsbG8=');
    expect(popups[0].image?.mimeType).toBe('image/png');
  });

  for (const compact of [false, true]) {
    test(`a ${compact ? 'compact ' : ''}pdf sent inline opens the document dialog`, async () => {
      await renderFiles([file({ mime: 'application/pdf', filename: 'doc.pdf', url: 'data:application/pdf;base64,aGVsbG8=' })], compact);

      const chip = [...container.querySelectorAll('button')].find((entry) => entry.textContent?.includes('doc.pdf'));
      expect(chip?.hasAttribute('disabled')).toBe(false);
      await clickChip(chip!);

      expect(popups).toHaveLength(1);
      expect(popups[0].image).toBeUndefined();
      expect(popups[0].document).toEqual({ url: 'data:application/pdf;base64,aGVsbG8=', filename: 'doc.pdf' });
    });
  }

  test('a compact chip of a file attached by path opens that file instead of an image preview', async () => {
    const opened: Array<{ directory: string; path: string }> = [];
    const original = useUIStore.getState().openContextFile;
    useUIStore.setState({ openContextFile: (directory, path) => { opened.push({ directory, path }); } });
    try {
      await renderFiles([file({ filename: 'notes.md', url: 'file:///repo/docs/notes.md' })], true);

      const chip = [...container.querySelectorAll('button')].find((entry) => entry.textContent?.includes('notes.md'));
      expect(chip).toBeDefined();
      await clickChip(chip!);

      expect(popups).toHaveLength(0);
      expect(opened.map((entry) => entry.path)).toEqual(['/repo/docs/notes.md']);
    } finally {
      useUIStore.setState({ openContextFile: original });
    }
  });
});
