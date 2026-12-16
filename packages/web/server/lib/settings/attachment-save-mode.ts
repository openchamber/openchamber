import { z } from 'zod';

export const attachmentSaveModeSchema = z.enum(['none', 'pasted-images', 'all']);
type AttachmentSaveMode = z.infer<typeof attachmentSaveModeSchema>;
export type AttachmentSettings = { attachmentSaveMode?: AttachmentSaveMode };
type StoredAttachmentSettings = {
  attachmentSaveMode?: unknown;
  savePastedImagesAsFiles?: unknown;
  saveAllAttachmentsAsFiles?: unknown;
};
export const legacyAttachmentSaveMode = z.boolean().transform((value): AttachmentSaveMode =>
  value ? 'pasted-images' : 'none');

export const toLegacyPastedImageSetting = (mode: AttachmentSaveMode): boolean => mode !== 'none';

export const sanitizeAttachmentSaveMode = (settings: StoredAttachmentSettings): AttachmentSettings => {
  const parsed = settings.attachmentSaveMode === undefined
    ? legacyAttachmentSaveMode.safeParse(settings.savePastedImagesAsFiles)
    : attachmentSaveModeSchema.safeParse(settings.attachmentSaveMode);
  return parsed.success ? { attachmentSaveMode: parsed.data } : {};
};

export const removeMigratedAttachmentSettings = (settings: StoredAttachmentSettings): void => {
  if (settings.attachmentSaveMode === undefined) return;
  delete settings.savePastedImagesAsFiles;
  delete settings.saveAllAttachmentsAsFiles;
};
