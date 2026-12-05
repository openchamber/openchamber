import { isDesktopLocalOriginActive } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { afterDelay } from '@/lib/timing/afterDelay';
import type { Theme } from '@/types/theme';

const VARIABLE = '--theme-background-image';
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

let shownKey: string | null = null;
let loading: AbortController | null = null;
let objectUrl: string | null = null;

function show(nextUrl: string | null): void {
  const root = document.documentElement;
  if (nextUrl === null) root.style.removeProperty(VARIABLE);
  else root.style.setProperty(VARIABLE, `url("${nextUrl}")`);
  if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
  objectUrl = nextUrl;
}

async function download(themeId: string, revision: string, signal: AbortSignal): Promise<string | null> {
  const response = await runtimeFetch(
    `/api/config/themes/${encodeURIComponent(themeId)}/background-image?v=${encodeURIComponent(revision)}`,
    { credentials: isDesktopLocalOriginActive() ? 'omit' : 'include', signal },
  );
  if (!response.ok) return null;
  const image = await response.blob();
  return image.type.startsWith('image/') ? URL.createObjectURL(image) : null;
}

export function applyThemeBackgroundImage(theme: Theme, runtimeKey: string): void {
  const revision = theme.backgroundImageRevision;
  const key = revision ? JSON.stringify([runtimeKey, theme.metadata.id, revision]) : null;
  if (key === shownKey) return;
  shownKey = key;
  loading?.abort();
  loading = null;
  show(null);
  if (key === null || revision === undefined) return;

  const controller = new AbortController();
  loading = controller;
  let attempt = 0;
  const failed = () => {
    if (controller.signal.aborted) return;
    const delay = RETRY_DELAYS_MS[attempt];
    attempt += 1;
    if (delay !== undefined) {
      const cancel = afterDelay(delay, load);
      controller.signal.addEventListener('abort', cancel, { once: true });
      return;
    }
    loading = null;
    shownKey = null;
  };
  const load = () => {
    download(theme.metadata.id, revision, controller.signal).then((url) => {
      if (controller.signal.aborted) {
        if (url !== null) URL.revokeObjectURL(url);
        return;
      }
      if (url === null) {
        failed();
        return;
      }
      loading = null;
      show(url);
    }, failed);
  };
  load();
}
