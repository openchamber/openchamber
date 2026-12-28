import { z } from 'zod';

import { GUEST_BLOCK_HEIGHT_MAX, isSafeAssetPath } from './manifest.ts';

export const GUEST_INLINE_FRAME_HEIGHT_MIN = 24;

export const guestHtmlEntrySchema = z.string().trim().refine(
  (value) => isSafeAssetPath(value) && value.toLowerCase().endsWith('.html'),
  { message: 'entry must be a relative .html path inside the package.' },
);

export const guestInlineFrameHeightSchema = z.number().int().min(GUEST_INLINE_FRAME_HEIGHT_MIN).max(GUEST_BLOCK_HEIGHT_MAX);
