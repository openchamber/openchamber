import { CODE_FONT_OPTION_MAP, UI_FONT_OPTION_MAP, type FontFaceSource, type MonoFontOption, type UiFontOption } from '@/lib/fontOptions';
import { hostedFontFamily, hostedFontId } from '@/lib/fontOptions';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { isVSCodeRuntime } from './desktop';
import { fetchBypassingRuntimeBridge } from './runtime-fetch';
import { waitAtMost } from './timing/waitAtMost';
import { withAbortDeadline } from './timing/withAbortDeadline';

const loadedFaces = new Map<string, { family: string; file: FaceFile }>();
const embedCSSByFace = new Map<string, Promise<string>>();
const PENDING_FACE_WAIT_MS = 2_000;
const pendingFaces = new Map<string, Promise<void>>();
const hostedFaces = new Map<string, { family: string; face: FontFace; bytes: ArrayBuffer; mime: string }>();
const hostedFontDataURLs = new Map<string, Promise<string>>();
const pendingHostedFaces = new Map<string, { epoch: number; promise: Promise<HostedFontLoadStatus> }>();
let selectedHostedFontIds = new Set<string>();
let hostedFontEpoch = 0;

type HostedFontLoadStatus = 'loaded' | 'not-found' | 'unsupported';

interface FaceFile {
  weight: string;
  url: string;
}

const jsdelivrFile = (packageName: string, fileName: string) => {
  const encoded = encodeURIComponent(packageName).replace('%40', '@').replace('%2F', '/');
  return `https://cdn.jsdelivr.net/npm/${encoded}/files/${fileName}`;
};

const faceFiles = (source: FontFaceSource): FaceFile[] => {
  if ('weightRange' in source) {
    const [min, max] = source.weightRange;
    return [{ weight: `${min} ${max}`, url: jsdelivrFile(source.packageName, `${source.filePrefix}-latin-wght-normal.woff2`) }];
  }
  if ('urls' in source) {
    return source.weights.map((weight) => ({ weight: String(weight), url: source.urls[weight] }));
  }
  return source.weights.map((weight) => ({
    weight: String(weight),
    url: jsdelivrFile(source.packageName, `${source.filePrefix}-latin-${weight}-normal.woff2`),
  }));
};

const readFontDataURL = (url: string): Promise<string> => withAbortDeadline(2_000, async (signal) => {
  const response = await fetchBypassingRuntimeBridge(url, {
    cache: 'force-cache',
    credentials: 'omit',
    signal,
  });
  if (!response.ok) throw new Error(`Font request failed: ${response.status}`);
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const data = reader.result;
      if (data === null || data instanceof ArrayBuffer) reject(new Error('Unable to encode font'));
      else resolve(data);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
});

const embedCSSFor = (key: string, family: string, file: FaceFile): Promise<string> => {
  if (isVSCodeRuntime()) return Promise.resolve('');
  const cached = embedCSSByFace.get(key);
  if (cached) return cached;
  const reading = readFontDataURL(file.url)
    .then((data) => `@font-face{font-family:${JSON.stringify(family)};font-weight:${file.weight};src:url("${data}") format("woff2");}`)
    .catch(() => {
      embedCSSByFace.delete(key);
      return '';
    });
  embedCSSByFace.set(key, reading);
  return reading;
};

const loadFace = (family: string, file: FaceFile) => {
  const key = `${family}:${file.weight}`;
  if (loadedFaces.has(key)) {
    return Promise.resolve();
  }

  const pending = pendingFaces.get(key);
  if (pending) {
    return pending;
  }

  if (typeof document === 'undefined' || typeof FontFace === 'undefined' || !document.fonts) {
    return Promise.resolve();
  }

  const face = new FontFace(family, `url(${file.url}) format('woff2')`, {
    style: 'normal',
    weight: file.weight,
    display: 'swap',
  });

  document.fonts.add(face);
  const promise = face.load()
    .then(() => {
      loadedFaces.set(key, { family, file });
      void embedCSSFor(key, family, file);
    })
    .catch((error) => {
      document.fonts.delete(face);
      console.warn(`Failed to load font: ${family} ${file.weight}`, error);
    })
    .finally(() => {
      pendingFaces.delete(key);
    });

  pendingFaces.set(key, promise);
  return promise;
};

const loadSource = (source: FontFaceSource | undefined) => {
  if (!source) {
    return Promise.resolve();
  }

  return Promise.all(faceFiles(source).map((file) => loadFace(source.family, file))).then(() => undefined);
};

const removeHostedFace = (id: string) => {
  const loaded = hostedFaces.get(id);
  if (loaded && globalThis.document?.fonts) globalThis.document.fonts.delete(loaded.face);
  hostedFaces.delete(id);
  hostedFontDataURLs.delete(id);
};

const loadHostedFont = (id: string): Promise<HostedFontLoadStatus> => {
  if (hostedFaces.has(id)) return Promise.resolve('loaded');
  const pending = pendingHostedFaces.get(id);
  if (pending) return pending.promise;
  if (!globalThis.document?.fonts || !globalThis.FontFace) {
    return Promise.resolve('unsupported');
  }
  const api = getRegisteredRuntimeAPIs()?.hostedFonts;
  if (!api) return Promise.resolve('unsupported');
  const epoch = hostedFontEpoch;
  const loading = Promise.resolve().then(() => api.read(id)).then(async (result): Promise<HostedFontLoadStatus> => {
    if (epoch !== hostedFontEpoch || !selectedHostedFontIds.has(id)) return 'unsupported';
    if (result.status !== 'ok') return result.status;
    const family = hostedFontFamily(id);
    const bytes = result.bytes;
    const face = new FontFace(family, bytes, { style: 'normal', display: 'swap' });
    document.fonts.add(face);
    try {
      await face.load();
    } catch (error) {
      document.fonts.delete(face);
      console.warn(`Failed to load hosted font: ${id}`, error);
      return 'unsupported';
    }
    if (epoch !== hostedFontEpoch || !selectedHostedFontIds.has(id)) {
      document.fonts.delete(face);
      return 'unsupported';
    }
    hostedFaces.set(id, { family, face, bytes, mime: result.mime });
    return 'loaded';
  }).catch((error): HostedFontLoadStatus => {
    console.warn(`Failed to read hosted font: ${id}`, error);
    return 'unsupported';
  }).finally(() => {
    if (pendingHostedFaces.get(id)?.epoch === epoch) pendingHostedFaces.delete(id);
  });
  pendingHostedFaces.set(id, { epoch, promise: loading });
  return loading;
};

export const syncHostedFonts = async (fonts: readonly (UiFontOption | MonoFontOption)[]) => {
  const ids = new Set(fonts.flatMap((font) => hostedFontId(font) ?? []));
  selectedHostedFontIds = ids;
  for (const id of hostedFaces.keys()) if (!ids.has(id)) removeHostedFace(id);
  const results = await Promise.all([...ids].map(async (id) => [id, await loadHostedFont(id)] as const));
  return new Map(results);
};

export const unloadHostedFont = (id: string) => {
  selectedHostedFontIds.delete(id);
  removeHostedFace(id);
};

export const resetHostedFonts = () => {
  hostedFontEpoch += 1;
  selectedHostedFontIds = new Set();
  for (const id of hostedFaces.keys()) removeHostedFace(id);
  pendingHostedFaces.clear();
  hostedFontDataURLs.clear();
};

const loadHostedFontDirectly = (id: string) => {
  selectedHostedFontIds.add(id);
  return loadHostedFont(id).then(() => undefined);
};

export const loadUiFont = (font: UiFontOption) => {
  const id = hostedFontId(font);
  return id ? loadHostedFontDirectly(id) : loadSource(UI_FONT_OPTION_MAP[font]?.source);
};

export const loadMonoFont = (font: MonoFontOption) => {
  const id = hostedFontId(font);
  return id ? loadHostedFontDirectly(id) : loadSource(CODE_FONT_OPTION_MAP[font]?.source);
};

const fontDataURL = (bytes: ArrayBuffer, mime: string): Promise<string> => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const data = reader.result;
    if (data === null || data instanceof ArrayBuffer) reject(new Error('Unable to encode font'));
    else resolve(data);
  };
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(new Blob([bytes], { type: mime }));
}).catch(() => '');

const hostedFontDataURL = (id: string, bytes: ArrayBuffer, mime: string) => {
  const cached = hostedFontDataURLs.get(id);
  if (cached) return cached;
  const encoding = fontDataURL(bytes, mime).then((data) => {
    if (!data) hostedFontDataURLs.delete(id);
    return data;
  });
  hostedFontDataURLs.set(id, encoding);
  return encoding;
};

export const loadedAppFontCSS = async (stacks: readonly string[]): Promise<string> => {
  const families = new Set(stacks.flatMap((stack) =>
    stack.split(',').map((name) => name.trim().replace(/^(['"])(.*)\1$/, '$2').toLowerCase()),
  ));
  const loading = [...pendingFaces.values(), ...[...pendingHostedFaces.values()].map(({ promise }) => promise)];
  if (loading.length > 0) {
    await waitAtMost(PENDING_FACE_WAIT_MS, Promise.all(loading));
  }
  const matched = Array.from(loadedFaces.entries()).filter(([, { family }]) => families.has(family.toLowerCase()));
  const css = await Promise.all(matched.map(([key, { family, file }]) => embedCSSFor(key, family, file)));
  const hosted = await Promise.all([...hostedFaces.entries()]
    .filter(([, { family }]) => families.has(family.toLowerCase()))
    .map(async ([id, { family, bytes, mime }]) => {
      const data = await hostedFontDataURL(id, bytes, mime);
      return data ? `@font-face{font-family:${JSON.stringify(family)};src:url("${data}");}` : '';
    }));
  return [...css, ...hosted].filter(Boolean).join('\n');
};
