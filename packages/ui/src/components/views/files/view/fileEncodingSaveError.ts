import { FILE_TEXT_ENCODING_LABELS } from '@/lib/api/files-api';
import { isFilesystemError } from '@/lib/api/files-errors';
import { type useI18n } from '@/lib/i18n';

export const fileEncodingSaveErrorMessage = (error: unknown, t: ReturnType<typeof useI18n>['t']): string | null => {
  if (!isFilesystemError(error)) return null;
  switch (error.reason) {
    case 'unencodable':
      return t('filesView.toast.unencodableCharacter', {
        encoding: FILE_TEXT_ENCODING_LABELS[error.encoding ?? 'unknown'],
        character: error.character ?? '',
      });
    case 'unknown-encoding':
      return t('filesView.toast.unknownEncodingSave');
    case 'encoding-changed':
      return t('filesView.toast.encodingChanged');
    default:
      return null;
  }
};

export const fileEncodingToastId = (path: string) => `file-encoding:${path}`;
