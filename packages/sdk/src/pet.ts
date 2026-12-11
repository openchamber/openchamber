import { z } from 'zod';

import {
  GUEST_PET_SIZE_MAX,
  GUEST_PET_SIZE_MIN,
  GUEST_PET_TITLE_MAX,
  isSafeAssetPath,
} from './manifest.ts';

export const petSchema = z.object({
  face: z.string().trim().refine((value) => isSafeAssetPath(value) && /\.(svg|png)$/i.test(value)),
  title: z.string().trim().min(1).max(GUEST_PET_TITLE_MAX).optional(),
  size: z.number().int().min(GUEST_PET_SIZE_MIN).max(GUEST_PET_SIZE_MAX).optional(),
}).strict();

export const hasPetFrame = (contributes: { pet?: unknown }): boolean => Boolean(contributes.pet);

export const hasStatusFrame = (contributes: { statusSection?: true | { entry?: string } }): boolean => {
  const section = contributes.statusSection;
  if (section === true) return true;
  return Boolean(section?.entry);
};

export const petFailureMessage = (): string => (
  `contributes.pet is { face: "<package .svg or .png>", title?: "1 to ${GUEST_PET_TITLE_MAX} characters", size?: ${GUEST_PET_SIZE_MIN} to ${GUEST_PET_SIZE_MAX} }.`
);
