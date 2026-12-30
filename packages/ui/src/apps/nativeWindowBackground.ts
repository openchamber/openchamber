import { toHexColor } from '@/lib/theme/color';
import type { ThemeMode } from '@/types/theme';

type WindowTheme = { mode: ThemeMode; light: string; dark: string };
export type NativeWindowBackground = { mode: ThemeMode; light?: string; dark?: string };
export type SetNativeWindowBackground = (background: NativeWindowBackground) => Promise<void>;

let probe: CanvasRenderingContext2D | null | undefined;

const opaqueHex = (value: string): string | undefined => {
  const hex = toHexColor(value);
  if (hex) return hex.length === 7 ? hex : undefined;
  if (!value || !('CSS' in globalThis) || !CSS.supports('color', value)) return undefined;
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return undefined;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = value;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  if (a !== 255) return undefined;
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
};

export const syncNativeWindowBackground = (theme: WindowTheme, setBackground: SetNativeWindowBackground): (() => void) => {
  const background = { mode: theme.mode, light: opaqueHex(theme.light), dark: opaqueHex(theme.dark) };
  let seen: string | null = null;

  const read = () => {
    const { style } = document.body;
    const hiddenForQrScan = style.getPropertyPriority('background-color') === 'important';
    const value = hiddenForQrScan ? '' : style.backgroundColor;
    if (value === seen) return;
    seen = value;
    if (value) setBackground(background).catch(() => undefined);
  };

  read();
  const observer = new MutationObserver(read);
  observer.observe(document.body, { attributes: true, attributeFilter: ['style'] });
  return () => observer.disconnect();
};
