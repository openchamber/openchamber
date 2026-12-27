import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { loadedAppFontCSS, loadMonoFont, loadUiFont, resetHostedFonts, syncHostedFonts } from './fontLoader';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { RuntimeAPIs } from '@/lib/api/types';
import { hostedFontOption, hostedFontFamily } from './fontOptions';

test('loads screen fonts without waiting for the export copy, and exports the loaded stacks as self-contained CSS', async () => {
  const browser = new Window();
  const { document, FontFace, FileReader, Response, Blob } = globalThis;
  const registeredFaces = new Set<unknown>();
  const startedFaces: unknown[] = [];
  Object.defineProperty(browser.document, 'fonts', { value: registeredFaces });
  Object.assign(globalThis, {
    document: browser.document,
    FontFace: class {
      async load() {
        if (registeredFaces.has(this)) startedFaces.push(this);
        return this;
      }
    },
    FileReader: browser.FileReader,
    Response: browser.Response,
    Blob: browser.Blob,
  });
  const requests: string[] = [];
  let releaseReads: () => void = () => {};
  const readsHeld = new Promise<void>((resolve) => { releaseReads = resolve; });
  let iosevkaRegularFails = true;
  const fetchFont = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    requests.push(url);
    await readsHeld;
    if (url.includes('iosevka-latin-500')) return new globalThis.Response(null, { status: 503 });
    if (url.includes('iosevka-latin-400') && iosevkaRegularFails) {
      iosevkaRegularFails = false;
      return new globalThis.Response(null, { status: 503 });
    }
    return new globalThis.Response(new globalThis.Blob(['font bytes'], { type: 'font/woff2' }));
  });

  try {
    // The export reads are still held: the screen faces finish anyway.
    await Promise.all([loadUiFont('inter'), loadMonoFont('iosevka'), loadMonoFont('cascadia-code')]);
    expect(startedFaces).toHaveLength(5);
    releaseReads();

    expect(await loadedAppFontCSS(['system-ui', 'ui-monospace'])).toBe('');

    // The first read of one face failed: that face is left out, never cached as empty.
    const first = await loadedAppFontCSS(['Inter, system-ui', '"Iosevka", Menlo, monospace']);
    expect(first.match(/font-family:"Iosevka";font-weight:(400|600);/g)).toHaveLength(1);

    // The next save reads it again and gets it.
    const css = await loadedAppFontCSS(['Inter, system-ui', '"Iosevka", Menlo, monospace']);
    expect(css.match(/font-family:"Inter";font-weight:100 900;/g)).toHaveLength(1);
    expect(css.match(/font-family:"Iosevka";font-weight:(400|600);/g)).toHaveLength(2);
    expect(css.match(/data:font\/woff2;base64,Zm9udCBieXRlcw==/g)).toHaveLength(3);
    expect(css).not.toContain('Cascadia Code');

    // A face still loading when Save starts is waited for, so the PNG uses the face the layout measured.
    let finishLoad: () => void = () => {};
    const slowFace = new Promise<void>((resolve) => { finishLoad = resolve; });
    Object.assign(globalThis, { FontFace: class { async load() { await slowFace; return this; } } });
    const loading = loadMonoFont('jetbrains-mono');
    const exporting = loadedAppFontCSS(['"JetBrains Mono", monospace']);
    finishLoad();
    await loading;
    expect(await exporting).toContain('font-family:"JetBrains Mono"');
  } finally {
    fetchFont.mockRestore();
    Object.assign(globalThis, { document, FontFace, FileReader, Response, Blob });
    await browser.happyDOM.abort();
  }
});

test('loads only selected server fonts from authenticated ArrayBuffers, embeds them for image export, and removes them on fallback', async () => {
  interface TestFontFace { load(): Promise<TestFontFace> }
  const browser = new Window();
  const originals = {
    document: globalThis.document,
    FontFace: globalThis.FontFace,
    FileReader: globalThis.FileReader,
    Blob: globalThis.Blob,
  };
  const registered = new Set<TestFontFace>();
  const deleted: TestFontFace[] = [];
  Object.defineProperty(browser.document, 'fonts', {
    value: {
      add: (face: TestFontFace) => registered.add(face),
      delete: (face: TestFontFace) => { deleted.push(face); return registered.delete(face); },
    },
  });
  const sources: Array<string | BufferSource> = [];
  const readAsDataURL = spyOn(browser.FileReader.prototype, 'readAsDataURL');
  Object.assign(globalThis, {
    document: browser.document,
    FontFace: class {
      constructor(_family: string, source: string | BufferSource) { sources.push(source); }
      async load() { return this; }
    },
    FileReader: browser.FileReader,
    Blob: browser.Blob,
  });
  const id = '1234567890abcdef1234567890abcdef';
  const failedEncodingId = '11111111111111111111111111111111';
  const rejectedId = '22222222222222222222222222222222';
  const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
  const read = async (fontId: string) => {
    if (fontId === rejectedId) throw new Error('server unavailable');
    if (fontId === id || fontId === failedEncodingId) return { status: 'ok' as const, bytes, mime: 'font/woff2' };
    return { status: 'not-found' as const };
  };
  // SAFETY: this loader test calls only the hosted-font capability supplied here.
  registerRuntimeAPIs({ hostedFonts: { read } } as RuntimeAPIs);

  try {
    const option = hostedFontOption(id);
    const result = await syncHostedFonts([option]);
    expect(result.get(id)).toBe('loaded');
    expect(sources).toHaveLength(1);
    expect(sources[0]).toBe(bytes);
    expect(registered.size).toBe(1);

    const css = await loadedAppFontCSS([`"${hostedFontFamily(id)}", system-ui`]);
    expect(css).toContain(`font-family:"${hostedFontFamily(id)}"`);
    expect(css).toContain('data:font/woff2;base64,AQIDBA==');
    expect(await loadedAppFontCSS([`"${hostedFontFamily(id)}", system-ui`])).toBe(css);
    expect(readAsDataURL).toHaveBeenCalledTimes(1);

    const missingId = 'abcdef1234567890abcdef1234567890';
    const missing = await syncHostedFonts([hostedFontOption(missingId)]);
    expect(missing.get(missingId)).toBe('not-found');
    expect(deleted).toHaveLength(1);
    expect(registered.size).toBe(0);

    await syncHostedFonts([option]);
    expect(registered.size).toBe(1);
    resetHostedFonts();
    expect(registered.size).toBe(0);
    expect(deleted).toHaveLength(2);

    await loadUiFont(option);
    expect(registered.size).toBe(1);
    resetHostedFonts();
    await loadMonoFont(option);
    expect(registered.size).toBe(1);

    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const rejected = await syncHostedFonts([hostedFontOption(rejectedId)]);
      expect(rejected.get(rejectedId)).toBe('unsupported');
      expect(await loadedAppFontCSS([`"${hostedFontFamily(rejectedId)}", system-ui`])).toBe('');
    } finally {
      warn.mockRestore();
    }

    await syncHostedFonts([hostedFontOption(failedEncodingId)]);
    Object.assign(globalThis, { FileReader: class { constructor() { throw new Error('encoding failed'); } } });
    expect(await loadedAppFontCSS([`"${hostedFontFamily(failedEncodingId)}", system-ui`])).toBe('');
  } finally {
    resetHostedFonts();
    registerRuntimeAPIs(null);
    readAsDataURL.mockRestore();
    Object.assign(globalThis, originals);
    await browser.happyDOM.abort();
  }
});
