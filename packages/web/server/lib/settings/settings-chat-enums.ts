import { z } from 'zod';
import type { SettingsDocument } from './settings-helpers.js';

const chatEnumSettingsSchema = z.object({
  largeTextPasteBehavior: z.string().trim().pipe(z.enum(['ask', 'attach', 'inline', 'inline-double-paste'])).catch(undefined),
  documentAttachBehavior: z.string().trim().pipe(z.enum(['ask', 'save', 'convert'])).catch(undefined),
  imageExportTarget: z.string().trim().pipe(z.enum(['file', 'clipboard', 'both'])).catch(undefined),
  fileEditorKeymap: z.string().trim().pipe(z.enum(['default', 'vim'])).catch(undefined),
});

export type ChatEnumSettings = Partial<z.infer<typeof chatEnumSettingsSchema>>;

export const sanitizeChatEnumSettings = (candidate: SettingsDocument): ChatEnumSettings => {
  const parsed = chatEnumSettingsSchema.parse(candidate);
  const result: ChatEnumSettings = {};
  if (parsed.largeTextPasteBehavior !== undefined) result.largeTextPasteBehavior = parsed.largeTextPasteBehavior;
  if (parsed.documentAttachBehavior !== undefined) result.documentAttachBehavior = parsed.documentAttachBehavior;
  if (parsed.imageExportTarget !== undefined) result.imageExportTarget = parsed.imageExportTarget;
  if (parsed.fileEditorKeymap !== undefined) result.fileEditorKeymap = parsed.fileEditorKeymap;
  return result;
};
