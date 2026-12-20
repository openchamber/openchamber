import type { HostResultPayload } from './contract.ts';
import type { GuestProjectIcon } from './workspace.ts';

export const isGuestProjectIcon = (
  value: HostResultPayload | undefined,
): value is GuestProjectIcon => {
  if (!value || Object(value) !== value) return false;
  // SAFETY: the host result is untrusted wire data; every field read below is
  // checked before the value is accepted as a GuestProjectIcon.
  const icon = value as { kind?: unknown; mime?: unknown; dataUrl?: unknown; background?: unknown; symbol?: unknown; color?: unknown };
  if (icon.kind === 'image') {
    const mime = String(icon.mime);
    const dataUrl = String(icon.dataUrl);
    const background = icon.background === null ? null : String(icon.background);
    return mime === icon.mime && mime.length > 0
      && dataUrl === icon.dataUrl && dataUrl.startsWith('data:')
      && (background === null || background === icon.background);
  }
  if (icon.kind === 'symbol') {
    const symbol = String(icon.symbol);
    const color = icon.color === null ? null : String(icon.color);
    return symbol === icon.symbol && symbol.length > 0
      && (color === null || color === icon.color);
  }
  return false;
};
