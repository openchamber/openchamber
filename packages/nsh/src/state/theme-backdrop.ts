import { cleanup, computed, effect, Image, signal, untracked, type Accessor, type ImageAsset } from "nsh";

import { runtimeFetch } from "@/lib/runtime-fetch";
import type { Theme, ThemeBackground } from "@/types/theme";

import { getRuntimeApiBaseUrl, getRuntimeKey } from "./runtime-switch";
import { colorHex, parseColor } from "./theme-color";

export type BackdropBackground = Omit<ThemeBackground, "image"> & { image?: ImageAsset };

const RETRY_DELAYS = [1000, 2000, 4000, 8000];
const backdrop = signal<BackdropBackground | undefined>(undefined);
export const activeThemeBackdrop: Accessor<BackdropBackground | undefined> = backdrop;

export function bindThemeBackdrop(current: Accessor<Theme>) {
  const picture = signal<{ key: string; image: ImageAsset } | undefined>(undefined);
  const imageKey = computed(() => {
    const theme = current();
    return theme.background?.image && theme.backgroundImageRevision
      ? JSON.stringify([getRuntimeKey(), getRuntimeApiBaseUrl(), theme.metadata.id, theme.backgroundImageRevision])
      : "";
  });

  effect(() => {
    const key = imageKey();
    if (!key) return;
    const { metadata: { id }, backgroundImageRevision: revision } = untracked(current);
    if (!revision) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let objectUrl: string | undefined;
    let attempt = 0;
    const load = async () => {
      try {
        const response = await runtimeFetch(`/api/config/themes/${encodeURIComponent(id)}/background-image`, {
          query: { v: revision },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Theme backdrop request failed");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        if (!blob.type.startsWith("image/")) throw new Error("Theme backdrop is not an image");
        const url = URL.createObjectURL(blob);
        objectUrl = url;
        const size = await Image.getSize(url);
        if (!controller.signal.aborted) picture.set({ key, image: { url, size } });
      } catch {
        if (controller.signal.aborted) return;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = undefined;
        const delay = RETRY_DELAYS[attempt++];
        if (delay !== undefined) timer = setTimeout(() => void load(), delay);
      }
    };
    void load();
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      picture.set(undefined);
    };
  });

  effect(() => {
    const theme = current();
    const background = theme.background;
    const loaded = picture();
    const key = imageKey();
    const image = loaded?.key === key ? loaded.image : undefined;
    const dim = Math.round((background?.dim ?? 0) * 100) / 100;
    const color = (value: string | undefined) => {
      const resolved = value && parseColor(value, theme.metadata.variant);
      return resolved ? colorHex(resolved) : undefined;
    };
    const pattern = background?.pattern;
    const patternColor = color(pattern?.color);
    const paintedPattern = pattern && patternColor ? { ...pattern, color: patternColor } : undefined;
    backdrop.set(image || dim || paintedPattern ? {
      image, dim, dimColor: color(background?.dimColor), fit: background?.fit, position: background?.position, pattern: paintedPattern,
    } : undefined);
  });
  cleanup(() => backdrop.set(undefined));
}
