import { isDesktopLocalOriginActive } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { afterDelay } from '@/lib/timing/afterDelay';
import type { Theme } from '@/types/theme';

type Slot = 'ui' | 'code';

const SLOTS: readonly Slot[] = ['ui', 'code'];
const FAMILY = { ui: 'OpenChamber Theme UI', code: 'OpenChamber Theme Code' } satisfies Record<Slot, string>;
const VARIABLE = { ui: '--theme-font-ui', code: '--theme-font-code' } satisfies Record<Slot, string>;
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

interface LoadedSlots {
  ui: Loaded;
  code: Loaded;
}

interface Loaded {
  key: string | null;
  controller: AbortController | null;
  face: FontFace | null;
  data: { bytes: ArrayBuffer; type: string } | null;
}

const loaded: LoadedSlots = {
  ui: { key: null, controller: null, face: null, data: null },
  code: { key: null, controller: null, face: null, data: null },
};

async function download(themeId: string, slot: Slot, revision: string, signal: AbortSignal): Promise<{ bytes: ArrayBuffer; type: string } | null> {
  const response = await runtimeFetch(
    `/api/config/themes/${encodeURIComponent(themeId)}/font/${slot}?v=${encodeURIComponent(revision)}`,
    { credentials: isDesktopLocalOriginActive() ? 'omit' : 'include', signal },
  );
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !type.startsWith('font/')) return null;
  return { bytes: await response.arrayBuffer(), type };
}

function clear(slot: Slot): void {
  const state = loaded[slot];
  state.controller?.abort();
  state.controller = null;
  if (state.face) document.fonts.delete(state.face);
  state.face = null;
  state.data = null;
  document.documentElement.style.removeProperty(VARIABLE[slot]);
}

function load(theme: Theme, slot: Slot, revision: string, key: string): void {
  const state = loaded[slot];
  const controller = new AbortController();
  state.controller = controller;
  document.documentElement.style.setProperty(VARIABLE[slot], `"${FAMILY[slot]}"`);
  let attempt = 0;
  const failed = () => {
    if (controller.signal.aborted) return;
    const delay = RETRY_DELAYS_MS[attempt];
    attempt += 1;
    if (delay !== undefined) {
      const cancel = afterDelay(delay, run);
      controller.signal.addEventListener('abort', cancel, { once: true });
      return;
    }
    state.controller = null;
    if (state.key === key) state.key = null;
  };
  const run = () => {
    download(theme.metadata.id, slot, revision, controller.signal)
      .then(async (data) => {
        if (data === null) throw new Error('font unavailable');
        const face = new FontFace(FAMILY[slot], data.bytes, { display: 'swap' });
        await face.load();
        return { face, data };
      })
      .then(({ face, data }) => {
        if (controller.signal.aborted) return;
        state.controller = null;
        state.face = face;
        state.data = data;
        document.fonts.add(face);
      }, failed);
  };
  run();
}

export function applyThemeFonts(theme: Theme, runtimeKey: string): void {
  if (!('FontFace' in globalThis) || !('fonts' in document)) return;
  for (const slot of SLOTS) {
    const revision = theme.fontFileRevisions?.[slot];
    const key = revision ? JSON.stringify([runtimeKey, theme.metadata.id, slot, revision]) : null;
    if (key === loaded[slot].key) continue;
    clear(slot);
    loaded[slot].key = key;
    if (key !== null && revision !== undefined) load(theme, slot, revision, key);
  }
}

const toBase64 = (bytes: ArrayBuffer): string => {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (let index = 0; index < view.length; index += 0x8000) binary += String.fromCharCode(...view.subarray(index, index + 0x8000));
  return btoa(binary);
};

export function themeFontEmbedCSS(): string {
  return SLOTS.flatMap((slot) => {
    const { data } = loaded[slot];
    return data ? [`@font-face { font-family: "${FAMILY[slot]}"; src: url(data:${data.type};base64,${toBase64(data.bytes)}); font-display: block; }`] : [];
  }).join('\n');
}
