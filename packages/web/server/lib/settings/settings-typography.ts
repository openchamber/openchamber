import { z } from 'zod';
import type { SettingsDocument } from './settings-helpers.js';

const clampedInt = (min: number, max: number) =>
  z.number().finite().transform((value) => Math.max(min, Math.min(max, Math.round(value)))).optional().catch(undefined);

const typographySettingsSchema = z.object({
  fontSize: clampedInt(50, 200),
  chatFontSize: clampedInt(50, 200),
  chatLineHeight: clampedInt(75, 150),
  terminalFontSize: clampedInt(9, 52),
  editorFontSize: clampedInt(9, 32),
});

export type TypographySettings = {
  fontSize?: number;
  chatFontSize?: number;
  chatLineHeight?: number;
  terminalFontSize?: number;
  editorFontSize?: number;
};

export const sanitizeTypographySettings = (candidate: SettingsDocument): TypographySettings => {
  const parsed = typographySettingsSchema.parse(candidate);
  const result: TypographySettings = {};
  if (parsed.fontSize !== undefined) result.fontSize = parsed.fontSize;
  if (parsed.chatFontSize !== undefined) result.chatFontSize = parsed.chatFontSize;
  if (parsed.chatLineHeight !== undefined) result.chatLineHeight = parsed.chatLineHeight;
  if (parsed.terminalFontSize !== undefined) result.terminalFontSize = parsed.terminalFontSize;
  if (parsed.editorFontSize !== undefined) result.editorFontSize = parsed.editorFontSize;
  return result;
};
