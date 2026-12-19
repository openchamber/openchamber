import type { AttachmentSaveMode } from '@/stores/ui/types';

export const parseAttachmentSaveMode = (
  value: unknown,
  document: Readonly<Record<string, unknown>>,
): AttachmentSaveMode | undefined => {
  if (value === 'none' || value === 'pasted-images' || value === 'all') return value;
  if (value !== undefined) return undefined;
  if (document.savePastedImagesAsFiles === true) return 'pasted-images';
  if (document.savePastedImagesAsFiles === false) return 'none';
  return undefined;
};
