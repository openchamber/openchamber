import assert from 'node:assert/strict';
import test from 'node:test';
import { contextMenuItems, createClipboardMenuHook, createCopyImageMenuHook, createCopyLinkMenuHook } from './context-menu-clipboard.mjs';
import { CONTEXT_MENU_LABEL_DICTIONARIES } from './menu-locales.mjs';

class TestClipboardItem {
  constructor(data) {
    this.data = data;
  }
}

test('each menu copies its own destination and bookmark in one awaited write', async () => {
  const writes = [];
  const pending = Promise.withResolvers();
  const hook = createCopyLinkMenuHook({
    clipboard: { write: (items) => { writes.push(items); return pending.promise; } },
    ClipboardItem: TestClipboardItem,
    onError: () => assert.fail('unexpected copy failure'),
  });
  const first = {};
  const second = {};
  const properties = { linkURL: 'https://example.com/a%20b?q=one&x=two#section', linkText: 'Read this' };
  assert.deepEqual(hook({ copyLink: () => first }, properties), []);
  hook({ copyLink: () => second }, { linkURL: 'https://example.org/', linkText: 'Another link' });

  let settled = false;
  const copy = first.click().then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  assert.deepEqual(writes, [[new TestClipboardItem({
    'text/plain': properties.linkURL,
    'electron application/bookmark': { title: 'Read this', url: properties.linkURL },
  })]]);
  pending.resolve();
  await copy;
  await second.click();
  assert.equal(writes.length, 2);
  assert.equal(writes[1][0].data['text/plain'], 'https://example.org/');
});

for (const failure of ['construct', 'write', 'reject']) {
  test(`handles ${failure} failure once without exposing clipboard data`, async () => {
    const error = new Error('private clipboard URL');
    const reports = [];
    const item = {};
    const hook = createCopyLinkMenuHook({
      clipboard: {
        write: () => {
          if (failure === 'write') throw error;
          return Promise.reject(error);
        },
      },
      ClipboardItem: failure === 'construct' ? class {
        constructor() { throw error; }
      } : TestClipboardItem,
      onError: (...args) => reports.push(args),
    });
    hook({ copyLink: () => item }, { linkURL: 'https://example.com/private', linkText: 'Private' });
    await item.click();
    assert.deepEqual(reports, [[]]);
  });
}

const uint32 = (value) => Buffer.from([value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
const uint16 = (value) => Buffer.from([value >>> 8, value & 255]);
const pngBytes = (width, height) => Buffer.concat([
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), uint32(width), uint32(height), Buffer.from([0xfb, 0xff, 0xfe]),
]);
const jpegBytes = (width, height) => Buffer.concat([
  Buffer.from('ffd8ffe0', 'hex'), uint16(16), Buffer.alloc(14),
  Buffer.from('ffc00011', 'hex'), Buffer.from([8]), uint16(height), uint16(width), Buffer.alloc(10),
]);
const dataUrl = (bytes, mime = 'image/png') => `data:${mime};base64,${bytes.toString('base64')}`;

const mainFrame = { processId: 4, parent: null };
const sandboxedFrame = { processId: 5, parent: mainFrame };

const copyImageSetup = ({ fetch = () => assert.fail('unexpected request'), write } = {}) => {
  const writes = [];
  const reports = [];
  const defaultCopies = [];
  const hook = createCopyImageMenuHook({
    clipboard: { write: write ?? (async (items) => { writes.push(items); }) },
    ClipboardItem: TestClipboardItem,
    onError: (error) => reports.push(error.message),
  });
  const copy = async (properties) => {
    const item = { click: () => defaultCopies.push(properties.srcURL) };
    const window = { webContents: { mainFrame, session: { fetch } } };
    assert.deepEqual(hook({ copyImage: () => item }, { mediaType: 'image', hasImageContents: true, ...properties }, window), []);
    await item.click();
  };
  return { copy, writes, reports, defaultCopies };
};

test('an image in another process is copied from its data URL, percent-encoded or not', async () => {
  const bytes = pngBytes(64, 48);
  for (const srcURL of [dataUrl(bytes), `data:image/png;BASE64,${encodeURIComponent(bytes.toString('base64'))}`]) {
    const { copy, writes, reports, defaultCopies } = copyImageSetup();
    await copy({ frame: sandboxedFrame, srcURL });
    assert.deepEqual([reports, defaultCopies], [[], []]);
    assert.deepEqual(Object.keys(writes[0][0].data), ['image/png']);
    assert.deepEqual(Buffer.from(await writes[0][0].data['image/png'].arrayBuffer()), bytes);
  }
});

for (const [format, mime, bytes] of [['PNG', 'image/png', pngBytes(64, 48)], ['JPEG', 'image/jpeg', jpegBytes(64, 48)]]) {
  test(`a ${format} in another process is fetched without credentials and written as ${mime}`, async () => {
    const requests = [];
    const fetch = async (url, init) => {
      requests.push([url, init.credentials]);
      return new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
    };
    const { copy, writes, reports } = copyImageSetup({ fetch });
    await copy({ frame: sandboxedFrame, srcURL: 'https://example.com/a.png' });
    assert.deepEqual([requests, reports], [[['https://example.com/a.png', 'omit']], []]);
    assert.deepEqual(Object.keys(writes[0][0].data), [mime]);
    assert.deepEqual(Buffer.from(await writes[0][0].data[mime].arrayBuffer()), bytes);
  });
}

test('a frame counts as another process when any ancestor is', async () => {
  const leaf = { processId: 4, parent: { processId: 5, parent: mainFrame } };
  const { copy, writes, defaultCopies } = copyImageSetup();
  await copy({ frame: leaf, srcURL: dataUrl(pngBytes(8, 8)) });
  assert.deepEqual([writes.length, defaultCopies], [1, []]);
});

test('images of the main process keep the default copy', async () => {
  for (const frame of [null, mainFrame, { processId: 4, parent: mainFrame }]) {
    const { copy, writes, reports, defaultCopies } = copyImageSetup();
    await copy({ frame, srcURL: 'https://example.com/a.png' });
    assert.deepEqual([writes, reports, defaultCopies], [[], [], ['https://example.com/a.png']]);
  }
});

const endlessBody = (state) => new Response(new ReadableStream({
  pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
  cancel() { state.cancelled = true; },
}));

const imageFailures = [
  ['unsupported image format', { srcURL: dataUrl(Buffer.from('GIF89a'), 'image/gif') }],
  ['unsupported image format', { srcURL: dataUrl(jpegBytes(64, 48).subarray(0, 20)) }],
  ['image dimensions too large', { srcURL: dataUrl(pngBytes(20000, 20000)) }],
  ['image dimensions too large', { srcURL: dataUrl(jpegBytes(20000, 20000), 'image/jpeg') }],
  ['unsupported data URL', { srcURL: 'data:image/svg+xml,%3Csvg%2F%3E' }],
  ['unsupported image URL scheme', { srcURL: 'blob:https://example.com/0000' }],
  ['unsupported image URL scheme', { srcURL: 'file:///etc/passwd' }],
  ['unsupported image URL scheme', { srcURL: 'openchamber-ui://app/a.png' }],
  ['image source unavailable', { srcURL: '' }],
  ['image source unavailable', { mediaType: 'canvas', srcURL: '' }],
  ['image source unavailable', { hasImageContents: false, srcURL: 'https://example.com/a.png' }],
];

test('an image that cannot be copied is reported once with a fixed reason and leaves the clipboard alone', async () => {
  for (const [reason, properties] of imageFailures) {
    const { copy, writes, reports, defaultCopies } = copyImageSetup();
    await copy({ frame: sandboxedFrame, ...properties });
    assert.deepEqual([reports, writes, defaultCopies], [[reason], [], []], properties.srcURL);
  }
});

test('a failed or oversized request is reported and its body is not read on', async () => {
  const state = {};
  const responses = [
    ['image request failed with status 404', new Response('missing', { status: 404 })],
    ['image too large', new Response(pngBytes(8, 8), { headers: { 'content-length': String(64 * 1024 * 1024) } })],
    ['image too large', endlessBody(state)],
  ];
  for (const [reason, response] of responses) {
    const { copy, writes, reports } = copyImageSetup({ fetch: async () => response });
    await copy({ frame: sandboxedFrame, srcURL: 'https://example.com/a.png' });
    assert.deepEqual([reports, writes], [[reason], []]);
  }
  assert.equal(state.cancelled, true);
});

test('a clipboard write failure is reported once', async () => {
  const { copy, reports } = copyImageSetup({ write: () => Promise.reject(new Error('write failed')) });
  await copy({ frame: sandboxedFrame, srcURL: dataUrl(pngBytes(8, 8)) });
  assert.deepEqual(reports, ['write failed']);
});

test('one hook serves link and image copies and logs each failure', async () => {
  const warnings = [];
  const link = {};
  const image = {};
  const hook = createClipboardMenuHook({
    clipboard: { write: () => Promise.reject(new Error('write failed')) },
    ClipboardItem: TestClipboardItem,
    log: { warn: (...args) => warnings.push(args) },
  });
  const properties = {
    linkURL: 'https://example.com/private',
    linkText: 'Private',
    frame: sandboxedFrame,
    mediaType: 'image',
    hasImageContents: true,
    srcURL: dataUrl(pngBytes(8, 8)),
  };
  assert.deepEqual(hook({ copyLink: () => link, copyImage: () => image }, properties, { webContents: { mainFrame } }), []);
  await link.click();
  await image.click();
  assert.deepEqual(warnings, [
    ['[context-menu] Failed to copy link to clipboard'],
    ['[context-menu] Failed to copy image to clipboard:', 'write failed'],
  ]);
});

test('the context menu offers Paste and Match Style, the plain-text paste for formatted clipboards', () => {
  assert.equal(contextMenuItems.showPasteAndMatchStyle, true);
});

test('every other locale labels it in its own words, not in English and not as plain Paste', () => {
  const english = 'Paste and Match Style';
  assert.equal(CONTEXT_MENU_LABEL_DICTIONARIES.en.pasteAndMatchStyle, 'Paste and &Match Style');
  for (const locale of Object.keys(CONTEXT_MENU_LABEL_DICTIONARIES).filter((entry) => entry !== 'en')) {
    const { paste, pasteAndMatchStyle } = CONTEXT_MENU_LABEL_DICTIONARIES[locale];
    assert.ok(pasteAndMatchStyle, `${locale} has a label`);
    assert.notEqual(pasteAndMatchStyle, english, `${locale} still has the English label`);
    assert.notEqual(pasteAndMatchStyle, paste, `${locale} label equals plain Paste`);
  }
});

test('Paste and Match Style uses the wording of the platform and browser menus', () => {
  const expected = {
    de: 'Einsetzen und Stil anpassen',
    es: 'Pegar con el mismo estilo',
    fr: 'Coller et appliquer le style',
    ko: '붙여넣고 스타일 일치',
    pl: 'Wklej i dostosuj styl',
    'pt-BR': 'Colar com o mesmo estilo',
    uk: 'Вставити та допасувати стиль',
    gl: 'Pegar co mesmo estilo',
  };
  for (const [locale, label] of Object.entries(expected)) {
    assert.equal(CONTEXT_MENU_LABEL_DICTIONARIES[locale].pasteAndMatchStyle, label, locale);
  }
});
