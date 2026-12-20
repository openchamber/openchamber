import { z } from 'zod';

import {
  GUEST_ICON_PACKS_MAX,
  GUEST_ICON_PACK_ICONS_MAX,
  GUEST_ICON_PACK_IMAGE_SIDE_MAX,
  ICON_PACK_KEY,
  type GuestIconPack,
} from './icon-packs.ts';
import {
  GUEST_PROVIDER_LOGOS_MAX,
  isGuestProviderLogoPath,
  isOpenCodeProviderId,
  isSafeAssetPath,
} from './manifest.ts';

export const guestProviderLogosSchema = z.record(z.string().refine(isOpenCodeProviderId), z.string().trim().refine(isGuestProviderLogoPath))
  .refine((logos) => {
    const count = Object.keys(logos).length;
    return count >= 1 && count <= GUEST_PROVIDER_LOGOS_MAX;
  });

const uniqueNames = (names: string[]) => new Set(names).size === names.length;
export const iconPackPath = z.string().max(500).refine((path) => (
  isSafeAssetPath(path) && path.split('/').length <= 17 && !path.includes('/.')
), 'Expected a package file with at most 16 directories and no hidden names');
const iconKey = z.string().regex(ICON_PACK_KEY);
const iconImages = z.unknown()
  .refine((value) => !value || !Object.hasOwn(value, '__proto__'), 'Invalid icon key')
  .pipe(z.record(iconKey, iconPackPath.regex(/\.png$/i)))
  .refine((images) => Object.keys(images).length <= GUEST_ICON_PACK_ICONS_MAX, 'Too many images');

export const guestIconPackSchema = z.object({
  id: iconKey,
  name: z.string().trim().min(1).max(128),
  tint: z.boolean().optional(),
  icons: iconImages.refine((images) => Object.keys(images).length > 0, 'Declare at least one icon'),
  details: iconImages.optional(),
}).superRefine((pack, ctx) => {
  for (const key of Object.keys(pack.details ?? {})) {
    if (!Object.hasOwn(pack.icons, key)) ctx.addIssue({ code: 'custom', path: ['details', key], message: 'Unknown icon' });
  }
}) satisfies z.ZodType<GuestIconPack>;

export const guestIconPacksSchema = z.array(guestIconPackSchema).min(1).max(GUEST_ICON_PACKS_MAX)
  .refine((packs) => uniqueNames(packs.map((pack) => pack.id)), 'Duplicate icon pack id');

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];
export const ICON_PNG_HEADER_BYTES = 24;

export const isIconPngHeader = (header: Uint8Array): boolean => {
  if (header.length < ICON_PNG_HEADER_BYTES || PNG_START.some((byte, index) => header[index] !== byte)) return false;
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  return [view.getUint32(16), view.getUint32(20)].every((side) => side >= 1 && side <= GUEST_ICON_PACK_IMAGE_SIDE_MAX);
};
