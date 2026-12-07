import React from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui';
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

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = providerLogoFileProblem(file);
    if (problem) {
      toast.error(problem === 'type' ? t('settings.providers.page.logo.error.type') : t('settings.providers.page.logo.error.size'));
      return;
    }
    onPick(file);
  };

  return (
    <div className="flex items-center gap-2">
      {preview ? (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-muted)]">{preview}</span>
      ) : null}
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
        {t('settings.providers.page.logo.upload')}
      </Button>
      {exists ? (
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onRemove}>
          {t('settings.providers.page.logo.remove')}
        </Button>
      ) : null}
      <input ref={inputRef} type="file" accept={ACCEPTED_FILES} className="hidden" onChange={handleChange} />
    </div>
  );
};
