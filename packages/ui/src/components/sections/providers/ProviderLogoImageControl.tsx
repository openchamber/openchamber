import React from 'react';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { providerLogoFileProblem } from '@/lib/customProviderLogos';

const ACCEPTED_FILES = 'image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg';

type ProviderLogoImageControlProps = {
  preview: React.ReactNode | null;
  exists?: boolean;
  busy?: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
};

export const ProviderLogoImageControl: React.FC<ProviderLogoImageControlProps> = ({ preview, exists = Boolean(preview), busy = false, onPick, onRemove }) => {
  const { t } = useI18n();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [action, setAction] = React.useState<'upload' | 'remove'>('upload');
  const uploading = busy && action === 'upload';
  const removing = busy && action === 'remove';

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = providerLogoFileProblem(file);
    if (problem) {
      toast.error(problem === 'type' ? t('settings.providers.page.logo.error.type') : t('settings.providers.page.logo.error.size'));
      return;
    }
    setAction('upload');
    onPick(file);
  };

  return (
    <div className="flex items-center gap-2">
      {preview ? (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-muted)]">{preview}</span>
      ) : null}
      <Button type="button" variant="outline" size="sm" disabled={busy} aria-busy={uploading} onClick={() => inputRef.current?.click()}>
        <ButtonFeedback state={uploading ? 'pending' : null}>{t('settings.providers.page.logo.upload')}</ButtonFeedback>
      </Button>
      {exists ? (
        <Button type="button" variant="ghost" size="sm" disabled={busy} aria-busy={removing} onClick={() => { setAction('remove'); onRemove(); }}>
          <ButtonFeedback state={removing ? 'pending' : null}>{t('settings.providers.page.logo.remove')}</ButtonFeedback>
        </Button>
      ) : null}
      <input ref={inputRef} type="file" accept={ACCEPTED_FILES} className="hidden" onChange={handleChange} />
    </div>
  );
};
