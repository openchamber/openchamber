import { z } from 'zod';

export const PET_DRAG_THRESHOLD = 4;
export const PET_BOTTOM_CLEARANCE = 96;
export const PET_EDGE_INSET = 16;
export const PET_STACK_GAP = 8;

export type PetOrigin = { x: number; y: number };
export type PetBounds = { width: number; height: number };

export const clampPetOrigin = (origin: PetOrigin, bounds: PetBounds, size: number): PetOrigin => ({
  x: Math.min(Math.max(0, origin.x), Math.max(0, bounds.width - size)),
  y: Math.min(Math.max(0, origin.y), Math.max(0, bounds.height - size)),
});

export const defaultPetOrigin = (bounds: PetBounds, size: number, index: number, rtl: boolean): PetOrigin => {
  const y = bounds.height - size - PET_BOTTOM_CLEARANCE - index * (size + PET_STACK_GAP);
  const x = rtl ? PET_EDGE_INSET : bounds.width - size - PET_EDGE_INSET;
  return clampPetOrigin({ x, y }, bounds, size);
};

const storageKey = (id: string) => `oc-pet:${id}`;

const originSchema = z.object({ x: z.number().finite(), y: z.number().finite() });

export const readPetOrigin = (id: string): PetOrigin | null => {
  try {
    const raw = localStorage.getItem(storageKey(id));
    if (!raw) return null;
    const parsed = originSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export const writePetOrigin = (id: string, origin: PetOrigin): void => {
  try {
    localStorage.setItem(storageKey(id), JSON.stringify({ x: origin.x, y: origin.y }));
  } catch {
    return;
  }
};
