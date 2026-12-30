import { z } from 'zod';

import { DEVICE_FORM_FACTORS, DEVICE_POINTERS } from './contract.ts';

const devicePixels = z.number().finite().min(0);

export const deviceContextSchema = z.object({
  formFactor: z.enum(DEVICE_FORM_FACTORS),
  pointer: z.enum(DEVICE_POINTERS),
  insets: z.object({ top: devicePixels, right: devicePixels, bottom: devicePixels, left: devicePixels }),
  keyboard: devicePixels,
});

export const hostFeaturesSchema = z.object({
  deviceStorage: z.literal(true).optional(),
  statusControls: z.literal(true).optional(),
  statusSummary: z.literal(true).optional(),
  popovers: z.literal(true).optional(),
  lateGenerateResults: z.literal(true).optional(),
  modelPicker: z.literal(true).optional(),
  microphone: z.literal(true).optional(),
  notify: z.literal(true).optional(),
  sessionLinks: z.literal(true).optional(),
  serviceBytes: z.literal(true).optional(),
  openSessionAnchor: z.literal(true).optional(),
  openSessionSide: z.literal(true).optional(),
  urlSchemes: z.literal(true).optional(),
  opencodePluginOptions: z.literal(true).optional(),
  pageDirtyGuard: z.literal(true).optional(),
});
