import { z } from 'zod';
import type { SettingsDocument } from './settings-helpers.js';

const enumSettingsSchema = z.object({
  largeTextPasteBehavior: z.string().trim().pipe(z.enum(['ask', 'attach', 'inline', 'inline-double-paste'])).optional().catch(undefined),
  documentAttachBehavior: z.string().trim().pipe(z.enum(['ask', 'save', 'convert'])).optional().catch(undefined),
  imageExportTarget: z.string().trim().pipe(z.enum(['file', 'clipboard', 'both'])).optional().catch(undefined),
  fileEditorKeymap: z.string().trim().pipe(z.enum(['default', 'vim'])).optional().catch(undefined),
});

export type EnumSettingsFields = z.infer<typeof enumSettingsSchema>;

export const sanitizeEnumSettings = (candidate: SettingsDocument): EnumSettingsFields => {
  const { largeTextPasteBehavior, documentAttachBehavior, imageExportTarget, fileEditorKeymap } = enumSettingsSchema.parse(candidate);
  const result: EnumSettingsFields = {};
  if (largeTextPasteBehavior !== undefined) result.largeTextPasteBehavior = largeTextPasteBehavior;
  if (documentAttachBehavior !== undefined) result.documentAttachBehavior = documentAttachBehavior;
  if (imageExportTarget !== undefined) result.imageExportTarget = imageExportTarget;
  if (fileEditorKeymap !== undefined) result.fileEditorKeymap = fileEditorKeymap;
  return result;
};
