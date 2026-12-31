import { afterAll, expect, mock, spyOn, test } from 'bun:test';
import { strToU8, zipSync } from 'fflate';
import { attachmentBasename, attachmentWireName } from '@/lib/attachmentIdentity';

let decodeHeic = async (): Promise<Blob> => new Blob(['jpeg-data'], { type: 'image/jpeg' });

mock.module('heic2any', () => ({
  default: async () => decodeHeic(),
}));

/**
 * A dropped file's on-disk path reaches the attachment, so the model is handed
 * the file's location instead of a bare basename. This lives in its own file:
 * it installs the desktop globals the intake gate reads, which would leak into
 * the store's other cases if they shared a process.
 */

// The store installs its `onload` as a closure over the reader, never as a
// `this`-bound handler, so the stub only needs the no-argument shape.
class ImmediateFileReader {
  result: string | ArrayBuffer | null = 'data:text/plain;base64,aGVsbG8=';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  error: DOMException | null = null;
  readAsDataURL(blob: Blob) {
    queueMicrotask(() => { if (blob.type === 'audio/mpeg') this.onerror?.(); else this.onload?.(); });
  }
}

const origin = 'http://127.0.0.1:3901';
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const previousFileReader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  writable: true,
  value: {
    // The OpenCode client the store imports subscribes to runtime switches.
    addEventListener: () => {},
    removeEventListener: () => {},
    location: { search: '' },
    __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
    __OPENCHAMBER_LOCAL_ORIGIN__: origin,
    __OPENCHAMBER_API_BASE_URL__: origin,
    __OPENCHAMBER_DESKTOP__: {
      invoke: async () => null,
      // Stands in for Electron's `webUtils.getPathForFile`.
      pathForFile: (file: File) => `/Users/me/Documents/${file.name}`,
    },
  },
});
Object.defineProperty(globalThis, 'FileReader', { configurable: true, writable: true, value: ImmediateFileReader });

afterAll(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (previousFileReader) Object.defineProperty(globalThis, 'FileReader', previousFileReader);
  else Reflect.deleteProperty(globalThis, 'FileReader');
});

test('a desktop-dropped file carries its on-disk path while the chip label stays the basename', async () => {
  const { useInputStore } = await import('./input-store');

  const attached = await useInputStore.getState().addAttachedFile(
    new File(['hello'], 'report.txt', { type: 'text/plain' }),
  );

  expect(attached).toBe(true);
  const [file] = useInputStore.getState().attachedFiles;
  expect(file?.filename).toBe('report.txt');
  expect(file?.agentPath).toBe('/Users/me/Documents/report.txt');
});

for (const [label, name, bytes] of [
  ['over the inline limit', 'dump.log', 15 * 1024 * 1024],
  ['over the OpenCode attachment limit', 'book.pdf', 25 * 1024 * 1024],
] as const) {
  test(`a desktop file ${label} goes as a note naming its path, never as its bytes`, async () => {
    const { useInputStore } = await import('./input-store');
    const store = useInputStore.getState();
    store.clearAttachedFiles();

    expect(await store.addAttachedFile(new File([new Uint8Array(bytes)], name))).toBe(true);

    const [file] = useInputStore.getState().attachedFiles;
    expect(file?.filename).toBe(name);
    expect(file?.size).toBe(bytes);
    expect(file?.agentPath).toBe(`/Users/me/Documents/${name}`);
    expect(file?.dataUrl.startsWith('data:text/plain;')).toBe(true);
    expect(await file?.file?.text()).toContain(`/Users/me/Documents/${name}`);
  });
}

test('a desktop reference survives prompt history and stops an @-mention of its path', async () => {
  const { useInputStore } = await import('./input-store');
  const { createInputHistorySubmission } = await import('@/stores/useInputHistoryStore');
  const { mapInputHistoryEntriesToValues } = await import('@/components/chat/inputHistory');
  const { isMentionAlreadyAttached } = await import('@/components/chat/composer/attachments/inlineMentionAttachments');
  const store = useInputStore.getState();
  store.clearAttachedFiles();
  await store.addAttachedFile(new File([new Uint8Array(15 * 1024 * 1024)], 'dump.log'));
  const attachments = useInputStore.getState().attachedFiles;

  const entry = { ...createInputHistorySubmission('text', attachments), submittedAt: 1 };
  const [restored] = mapInputHistoryEntriesToValues([entry])[0].attachments;

  expect(restored?.dataUrl).toBe(attachments[0]?.dataUrl);
  expect(attachmentWireName(restored)).toBe('/Users/me/Documents/dump.log');
  const mention = { serverPath: '/Users/me/Documents/dump.log', filename: 'dump.log' };
  expect(isMentionAlreadyAttached(mention, attachments)).toBe(true);
  expect(isMentionAlreadyAttached(mention, [restored])).toBe(true);
});

test('a desktop file of a type the prompt cannot carry goes as a note naming its path', async () => {
  const { useInputStore } = await import('./input-store');
  const store = useInputStore.getState();
  store.clearAttachedFiles();

  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  expect(await store.addAttachedFile(new File([zip], 'book.epub'))).toBe(true);

  const [file] = useInputStore.getState().attachedFiles;
  expect(file?.agentPath).toBe('/Users/me/Documents/book.epub');
  expect(await file?.file?.text()).toContain('/Users/me/Documents/book.epub');
});

test('a desktop document that cannot be prepared goes as a note naming its path', async () => {
  const { useInputStore } = await import('./input-store');
  const store = useInputStore.getState();
  store.clearAttachedFiles();

  expect(await store.addAttachedFile(new File(['not a zip'], 'broken.docx'))).toBe(true);

  const [file] = useInputStore.getState().attachedFiles;
  expect(file?.serverPath).toBe('/Users/me/Documents/broken.docx');
  expect(await file?.file?.text()).toContain('/Users/me/Documents/broken.docx');
});

test('a desktop file that can no longer be read goes as a note naming its path', async () => {
  const { useInputStore } = await import('./input-store');
  const store = useInputStore.getState();
  store.clearAttachedFiles();

  expect(await store.addAttachedFile(new File([new Uint8Array([0, 1, 2])], 'gone.mp3', { type: 'audio/mpeg' }))).toBe(true);

  expect(useInputStore.getState().attachedFiles[0]?.serverPath).toBe('/Users/me/Documents/gone.mp3');
});

test('a path note for something with no size, such as a folder, has no empty parentheses', async () => {
  const { useInputStore } = await import('./input-store');
  const store = useInputStore.getState();
  store.clearAttachedFiles();

  expect(await store.addAttachedFile(new File([], 'folder.docx'))).toBe(true);

  expect(await useInputStore.getState().attachedFiles[0]?.file?.text()).toContain('/Users/me/Documents/folder.docx. Its content');
});

test('a desktop reference is dropped when the draft is cleared while it is prepared', async () => {
  const { useInputStore } = await import('./input-store');
  const store = useInputStore.getState();
  store.clearAttachedFiles();

  const adding = store.addAttachedFile(new File([new Uint8Array(15 * 1024 * 1024)], 'dump.log'));
  store.clearAttachedFiles();

  expect(await adding).toBe(false);
  expect(useInputStore.getState().attachedFiles).toEqual([]);
});

for (const [name, content] of [
  ['capture.har', { log: { comment: 'x'.repeat(11 * 1024 * 1024), entries: [{ name: 'Authorization', value: 'removed-by-intake' }] } }],
  ['analysis.ipynb', { cells: [{ cell_type: 'code', source: 'x'.repeat(11 * 1024 * 1024), outputs: [{ data: { 'image/png': 'removed-by-intake' } }] }] }],
] as const) {
  test(`a large ${name} is held as its prepared text: a path would hand over what intake removes`, async () => {
    const { useInputStore } = await import('./input-store');
    const store = useInputStore.getState();
    store.clearAttachedFiles();

    expect(await store.addAttachedFile(new File([JSON.stringify(content)], name))).toBe(true);
    const [held] = useInputStore.getState().attachedFiles;
    expect(held).toMatchObject({ filename: name, saveOnSend: true, dataUrl: '' });
    expect(held.agentPath).toBeUndefined();
    expect(held.serverPath).toBeUndefined();
    expect(await held.file.text()).not.toContain('removed-by-intake');
  });
}

for (const [wireName, basename] of [
  ['/Users/me/Documents/report.txt', 'report.txt'],
  ['C:\\Users\\me\\report.txt', 'report.txt'],
  ['/Users/me/Documents/photo.heic', 'photo.heic'],
  ['weird\\name.txt', 'weird\\name.txt'],
  ['report.txt', 'report.txt'],
]) {
  test(`restoring ${wireName} keeps its citation name and resend identity`, async () => {
    const { useInputStore } = await import('./input-store');
    const { findAttachmentCitationRanges } = await import('@/components/chat/attachmentCitations');
    const store = useInputStore.getState();
    store.clearAttachedFiles();
    store.addRestoredAttachment({ url: 'data:text/plain;base64,aGVsbG8=', mimeType: 'text/plain', filename: wireName });

    const [restored] = useInputStore.getState().attachedFiles;
    expect(restored.filename).toBe(basename);
    expect(restored.file?.name).toBe(basename);
    expect(attachmentWireName(restored)).toBe(wireName);
    expect(findAttachmentCitationRanges(`[${basename}]`, [restored.filename])).toHaveLength(1);
  });
}

test('a content-transformed attachment does not carry the path to the unsanitized original', async () => {
  const { useInputStore } = await import('./input-store');
  useInputStore.getState().clearAttachedFiles();

  const har = JSON.stringify({ log: { entries: [{ request: { headers: [{ name: 'authorization', value: 'Bearer secret' }] } }] } });
  const attached = await useInputStore.getState().addAttachedFile(
    new File([har], 'capture.har', { type: 'application/json' }),
  );

  expect(attached).toBe(true);
  const [file] = useInputStore.getState().attachedFiles;
  expect(file?.filename).toBe('capture.har');
  expect(file?.agentPath).toBeUndefined();
  expect(await file?.file?.text()).not.toContain('Bearer secret');
});

test('only the extracted document text carries the original path', async () => {
  const { prepareLocalAttachments } = await import('./input-store');
  const file = new File([zipSync({
    'word/document.xml': strToU8('<w:document xmlns:w="w" xmlns:a="a" xmlns:r="r"><w:body><w:p><w:r><w:t>Report</w:t></w:r></w:p><w:p><a:blip r:embed="image"/></w:p></w:body></w:document>'),
    'word/_rels/document.xml.rels': strToU8('<Relationships><Relationship Id="image" Target="media/chart.png" Type="image"/></Relationships>'),
    'word/media/chart.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  })], 'report.docx');

  const attached = await prepareLocalAttachments(file);

  expect(attached).toHaveLength(2);
  expect(attached?.[0]?.agentPath).toBe('/Users/me/Documents/report.docx');
  expect(await attached?.[0]?.file?.text()).toContain('[report-image-1.png]');
  expect(attached?.[1]?.filename).toBe('report-image-1.png');
  expect(attached?.[1]?.agentPath).toBeUndefined();
});

test('notebooks with omitted outputs do not carry the original path', async () => {
  const { prepareLocalAttachments } = await import('./input-store');
  const notebook = { cells: [{ cell_type: 'code', source: ['print(1)'], outputs: [
    { data: { 'image/png': 'binary-output' } },
  ] }] };
  const attached = await prepareLocalAttachments(new File([JSON.stringify(notebook)], 'analysis.IPYNB'));

  expect(attached).toHaveLength(1);
  expect(attached?.[0]?.agentPath).toBeUndefined();
  expect(await attached?.[0]?.file?.text()).not.toContain('binary-output');
});

for (const extension of ['heic', 'heif']) {
  test(`converted ${extension} keeps the original path and matching citation name`, async () => {
    const { prepareLocalAttachments } = await import('./input-store');
    const attached = await prepareLocalAttachments(new File(['heic-data'], `photo.${extension}`, { type: `image/${extension}` }));
    const file = attached?.[0];

    expect(file).toBeDefined();
    expect(file?.mimeType).toBe('image/jpeg');
    expect(await file?.file?.text()).toBe('jpeg-data');
    expect(file?.agentPath).toBe(`/Users/me/Documents/photo.${extension}`);
    expect(file?.filename).toBe(`photo.${extension}`);
    if (file) expect(attachmentBasename(attachmentWireName(file))).toBe(file.filename);
  });
}

test('a HEIC the decoder cannot read still goes as a note naming its path on desktop', async () => {
  const { useInputStore } = await import('./input-store');
  const { opencodeClient } = await import('@/lib/opencode/client');
  const write = spyOn(opencodeClient, 'writeOpenCodeTempFiles');
  useInputStore.getState().clearAttachedFiles();
  decodeHeic = async () => {
    throw new Error('ERR_LIBHEIF format not supported');
  };
  try {
    // The documented desktop fallback: a file the client cannot prepare goes
    // as a note naming its path on the shared disk, so the agent can convert
    // it with its own tools.
    expect(
      await useInputStore.getState().addAttachedFile(new File(['heic-data'], 'IMG_4015.heic', { type: 'image/heic' })),
    ).toBe(true);
    const [file] = useInputStore.getState().attachedFiles;
    expect(file?.mimeType).toBe('text/plain');
    expect(file?.filename).toBe('IMG_4015.heic');
    expect(await file?.file?.text()).toContain('/Users/me/Documents/IMG_4015.heic');
    // The file is already on the shared disk, so nothing is copied.
    expect(write).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
    decodeHeic = async () => new Blob(['jpeg-data'], { type: 'image/jpeg' });
  }
});

test('a document attached as is keeps its bytes for Send even with a path on disk, which a remote OpenCode cannot open', async () => {
  const { useInputStore } = await import('./input-store');
  const { opencodeClient } = await import('@/lib/opencode/client');
  const write = spyOn(opencodeClient, 'writeOpenCodeTempFiles');
  useInputStore.getState().clearAttachedFiles();
  try {
    expect(
      await useInputStore.getState().addAttachedFile(new File(['docx'], 'report.docx'), undefined, undefined, { saveOnSend: 'reference' }),
    ).toBe(true);
    const [file] = useInputStore.getState().attachedFiles;
    expect(file?.saveOnSend).toBe(true);
    expect(file?.agentPath).toBeUndefined();
    expect(write).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});

test('each of two attaches running at once is told its own file', async () => {
  const { useInputStore } = await import('./input-store');
  const store = useInputStore.getState();
  store.clearAttachedFiles();
  const landed: Record<string, string | undefined> = {};

  await Promise.all(['first.txt', 'second.txt'].map((name) => store.addAttachedFile(
    new File([name], name, { type: 'text/plain' }),
    undefined,
    ([file]) => { landed[name] = file?.filename; },
  )));

  expect(landed).toEqual({ 'first.txt': 'first.txt', 'second.txt': 'second.txt' });
});

test('a desktop-dropped WAV or MP4 keeps its bytes, so a model that lists the type gets the media and a note to its copy', async () => {
  const { useInputStore } = await import('./input-store');
  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); }, removeItem: (key: string) => { memory.delete(key); } },
  });
  const { useConfigStore } = await import('@/stores/useConfigStore');
  const { opencodeClient } = await import('@/lib/opencode/client');
  const { attachedFilesForModel } = await import('./model-attachment-paths');
  const model = { providerID: 'google', modelID: 'selected' };
  const originalMetadata = useConfigStore.getState().getModelMetadata;
  const write = spyOn(opencodeClient, 'writeOpenCodeTempFiles').mockImplementation(async (_directory, files) => (
    files.map(({ filename }) => ({ filename, path: `/tmp/opencode/openchamber/test/${filename}` }))
  ));
  try {
    for (const [name, type, modality] of [['beeps.wav', 'audio/wav', 'audio'], ['clip.mp4', 'video/mp4', 'video']] as const) {
      const store = useInputStore.getState();
      store.clearAttachedFiles();
      expect(await store.addAttachedFile(new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0xff, 0xfe])], name, { type }))).toBe(true);
      const [file] = useInputStore.getState().attachedFiles;
      expect(file?.mimeType).toBe(type);
      expect(file?.dataUrl.startsWith(`data:${type};base64,`)).toBe(true);
      expect(file?.agentPath).toBe(`/Users/me/Documents/${name}`);

      useConfigStore.setState({
        getModelMetadata: () => ({ id: model.modelID, providerId: model.providerID, modalities: { input: ['text', modality] } }),
      });
      const [sent, note] = await attachedFilesForModel(model, [file!], '/repo', () => true);
      expect(sent).toBe(file!);
      expect(await note?.file.text()).toContain(`[${name}](/tmp/opencode/openchamber/test/${name})`);

      useConfigStore.setState({
        getModelMetadata: () => ({ id: model.modelID, providerId: model.providerID, modalities: { input: ['text'] } }),
      });
      const pathOnly = await attachedFilesForModel(model, [file!], '/repo', () => true);
      expect(pathOnly).toHaveLength(1);
      expect(pathOnly[0]?.mimeType).toBe('text/plain');
    }
  } finally {
    write.mockRestore();
    useConfigStore.setState({ getModelMetadata: originalMetadata });
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
