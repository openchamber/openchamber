import { PANEL_ID } from './manifest.ts';

export const GUEST_ICON_PACKS_MAX = 8;
export const GUEST_ICON_PACK_ICONS_MAX = 256;
export const GUEST_ICON_PACK_MANIFEST_BYTES_MAX = 131_072;
export const GUEST_ICON_PACK_IMAGE_BYTES_MAX = 1_048_576;
export const GUEST_ICON_PACK_IMAGE_SIDE_MAX = 512;
export const ICON_PACK_KEY = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

export type GuestIconPack = {
  id: string;
  name: string;
  tint?: boolean | undefined;
  icons: Record<string, string>;
  details?: Record<string, string> | undefined;
};

export const parseGuestIconRef = (value: string): { extensionId: string; packId: string; iconId: string } | null => {
  const [extensionId, packId, iconId, extra] = value.split(':', 4);
  if (!extensionId || !packId || !iconId || extra !== undefined) return null;
  return PANEL_ID.test(extensionId) && ICON_PACK_KEY.test(packId) && ICON_PACK_KEY.test(iconId)
    ? { extensionId, packId, iconId }
    : null;
};
