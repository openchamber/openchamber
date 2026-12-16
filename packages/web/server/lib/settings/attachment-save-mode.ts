import { z } from 'zod';
import type { SettingsDocument } from './settings-helpers.js';

const attachmentSaveMode = z.enum(['none', 'pasted-images', 'all']);
type AttachmentSaveMode = z.infer<typeof attachmentSaveMode>;
export type AttachmentSettings = { attachmentSaveMode?: AttachmentSaveMode };
export const legacyAttachmentSaveMode = z.boolean().transform((value): AttachmentSaveMode =>
  value ? 'pasted-images' : 'none');

export const sanitizeAttachmentSaveMode = (settings: SettingsDocument): AttachmentSettings => {
  const parsed = settings.attachmentSaveMode === undefined
    ? legacyAttachmentSaveMode.safeParse(settings.savePastedImagesAsFiles)
    : attachmentSaveMode.safeParse(settings.attachmentSaveMode);
  return parsed.success ? { attachmentSaveMode: parsed.data } : {};
};

export const removeMigratedAttachmentSettings = (settings: SettingsDocument): void => {
  if (settings.attachmentSaveMode === undefined) return;
  delete settings.savePastedImagesAsFiles;
  delete settings.saveAllAttachmentsAsFiles;
};
