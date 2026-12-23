import React from 'react';
import type { Theme, ThemeStateVariant } from '@/types/theme';
import { colorAlpha, contrastRatio, mixColor, readableText, toHexColor } from './color';

type ChatPalette = {
  canvas: string;
  status: Pick<Theme['colors']['status'], 'info' | 'success' | 'warning' | 'error'>;
};

const STATE_ATTRIBUTES = { daypart: 'data-oc-daypart', agent: 'data-oc-agent', activity: 'data-oc-activity' } as const;
type StateGroup = keyof typeof STATE_ATTRIBUTES;
const STATE_GROUPS = ['daypart', 'agent', 'activity'] as const satisfies readonly StateGroup[];
export type ActiveThemeStates = Partial<Record<StateGroup, string | null>>;

function paint(canvas: string | null, color: string, amount = 1): string | null {
  const alpha = amount === 0 ? 0 : colorAlpha(color);
  if (alpha === null) return null;
  if (alpha === 0) return canvas;
  const hex = toHexColor(color);
  if (!hex || alpha * amount === 1) return hex;
  return canvas && mixColor(color, canvas, amount);
}

function activeVariants(theme: Theme, active: ActiveThemeStates): ThemeStateVariant[] {
  return STATE_GROUPS.flatMap((group) => {
    const variants: Record<string, ThemeStateVariant | undefined> = theme.states?.[group] ?? {};
    const name = active[group];
    const variant = name && Object.hasOwn(variants, name) ? variants[name] : undefined;
    return variant ? [variant] : [];
  });
}

export function chatPalette(theme: Theme, active: ActiveThemeStates, inPanel: boolean): ChatPalette | null {
  const variants = activeVariants(theme, active);
  const color = (pick: (colors: Theme['colors']) => string): string => {
    const own = pick(theme.colors);
    return variants.reduce((value, { colors }) => {
      const next = colors ? pick(colors) : own;
      return next === own ? value : next;
    }, own);
  };
  const latest = <T>(pick: (look: Pick<ThemeStateVariant, 'background' | 'parts'>) => T | undefined): T | undefined => (
    variants.reduce((value, variant) => pick(variant) ?? value, pick(theme))
  );

  const surface = color((colors) => colors.surface.background);
  let canvas = paint(null, surface);
  if (inPanel) {
    const panel = latest(({ parts }) => parts?.contextPanel?.background);
    if (panel) canvas = paint(null, panel);
  } else {
    if (theme.background?.image) canvas = null;
    const dim = Math.round((latest(({ background }) => background?.dim) ?? 0) * 100) / 100;
    canvas = paint(canvas, latest(({ background }) => background?.dimColor) ?? surface, dim);
    if (latest(({ background }) => background?.pattern)) canvas = null;
  }
  const chat = latest(({ parts }) => parts?.chat?.background);
  if (chat) canvas = paint(canvas, chat);
  return canvas ? {
    canvas,
    status: {
      info: color((colors) => colors.status.info),
      success: color((colors) => colors.status.success),
      warning: color((colors) => colors.status.warning),
      error: color((colors) => colors.status.error),
    },
  } : null;
}

export const readableOnChat = ({ canvas }: ChatPalette, color: string): string | undefined => (
  contrastRatio(color, canvas) === null ? undefined : readableText(color, canvas)
);

const listeners = new Set<() => void>();
let observer: MutationObserver | null = null;

function subscribeStates(listener: () => void): () => void {
  listeners.add(listener);
  if (!observer) {
    observer = new MutationObserver(() => { for (const notify of [...listeners]) notify(); });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: Object.values(STATE_ATTRIBUTES) });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    observer?.disconnect();
    observer = null;
  };
}

const subscribeNothing = () => () => {};
const palettes = new WeakMap<Theme, Map<string, ChatPalette | null>>();

function currentPalette(theme: Theme, inPanel: boolean): ChatPalette | null {
  const active: ActiveThemeStates = {};
  if (theme.states) {
    for (const group of STATE_GROUPS) {
      const name = document.documentElement.getAttribute(STATE_ATTRIBUTES[group]);
      if (name && Object.hasOwn(theme.states[group] ?? {}, name)) active[group] = name;
    }
  }
  const key = JSON.stringify([inPanel, active]);
  let known = palettes.get(theme);
  if (!known) palettes.set(theme, known = new Map());
  let palette = known.get(key);
  if (palette === undefined) {
    palette = chatPalette(theme, active, inPanel);
    const content = JSON.stringify(palette);
    palette = [...known.values()].find((other) => JSON.stringify(other) === content) ?? palette;
    known.set(key, palette);
  }
  return palette;
}

export function useChatPalette(theme: Theme | undefined, inPanel: boolean): ChatPalette | null {
  const read = () => theme ? currentPalette(theme, inPanel) : null;
  return React.useSyncExternalStore(theme?.states ? subscribeStates : subscribeNothing, read, read);
}
