import React from 'react';

import { Button, ButtonFeedback } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { useHostedFontManager } from '@/hooks/useHostedFontManager';
import { useI18n } from '@/lib/i18n';
import { isIOSDevice } from '@/lib/platform';
import type { HostedFont } from '@/lib/api/hosted-fonts';
import {
  SettingsControlGroup,
  SETTINGS_HELPER_CLASS,
} from '@/components/sections/shared/SettingsSection';

const ACCEPTED_FONT_TYPES = '.woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf';

const readableBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

interface HostedFontManagerProps {
  onFontsChange: (fonts: HostedFont[]) => void;
}

export const HostedFontManager: React.FC<HostedFontManagerProps> = ({ onFontsChange }) => {
  const { t } = useI18n();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const manager = useHostedFontManager(onFontsChange);

  if (!manager.supported) return null;
  return (
    <SettingsControlGroup
      title={t('settings.openchamber.visual.hostedFonts.title')}
      description={t('settings.openchamber.visual.hostedFonts.description')}
      settingsItem="appearance.hosted-fonts"
      contentClassName="space-y-3"
    >
      <input
        ref={inputRef}
        type="file"
        accept={isIOSDevice() ? undefined : ACCEPTED_FONT_TYPES}
        className="sr-only"
        aria-label={t('settings.openchamber.visual.hostedFonts.fileAria')}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void manager.upload(file).finally(() => { if (inputRef.current) inputRef.current.value = ''; });
        }}
      />
      <Button type="button" size="sm" variant="outline" onClick={() => inputRef.current?.click()} disabled={manager.loading || manager.uploading} aria-busy={manager.uploading}>
        <Icon name="upload-2" className="size-4" />
        <ButtonFeedback state={manager.uploading ? 'pending' : null}>
          {manager.uploading && manager.uploadProgress !== null
            ? t('settings.openchamber.visual.hostedFonts.uploadingProgress', { progress: String(manager.uploadProgress) })
            : t('settings.openchamber.visual.hostedFonts.upload')}
        </ButtonFeedback>
      </Button>
      {manager.loading ? <p className={SETTINGS_HELPER_CLASS}>{t('settings.openchamber.visual.hostedFonts.loading')}</p> : null}
      {!manager.loading && !manager.error && manager.fonts.length === 0 ? <p className={SETTINGS_HELPER_CLASS}>{t('settings.openchamber.visual.hostedFonts.empty')}</p> : null}
      {manager.fonts.length > 0 ? (
        <div className="max-w-[32rem] divide-y divide-edge-muted">
          {manager.fonts.map((font) => (
            <div key={font.id} className="flex min-h-11 items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="typography-ui-label truncate text-foreground">{font.family}</div>
                <div className="typography-meta text-muted-foreground">{font.format.toUpperCase()} · {readableBytes(font.size)}</div>
              </div>
              <Button type="button" size="sm" variant="ghost" disabled={manager.deletingId !== null} aria-busy={manager.deletingId === font.id} onClick={() => void manager.remove(font)}>
                <ButtonFeedback state={manager.deletingId === font.id ? 'pending' : null}>{t('settings.common.actions.delete')}</ButtonFeedback>
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      <div className="min-h-5" role="status" aria-live="polite">
        {manager.error ? <p className="typography-meta text-[var(--status-error-text)]">{manager.error}</p> : null}
      </div>
    </SettingsControlGroup>
  );
};
