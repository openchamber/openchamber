import { SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { usePreviewDomain } from '@/hooks/usePreviewDomain';

export function PreviewDomainField() {
  const { t } = useI18n();
  const { value, setValue, invalid, setInvalid, failed, saving, save } = usePreviewDomain();
  const label = t('settings.machines.previewDomain');
  return (
    <SettingsStackedField label={label} settingsItem="machines.preview-domain">
      <Input aria-label={label} aria-invalid={invalid} type="url" dir="ltr" maxLength={512}
        placeholder="https://preview.example.net" disabled={value === undefined || saving} value={value ?? ''}
        onChange={(event) => { setValue(event.target.value); setInvalid(false); }}
        onBlur={() => void save()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
      {invalid && <p role="status" className="typography-meta text-destructive">{t('settings.machines.previewDomainFormat')}</p>}
      {failed && <p role="status" className="typography-meta text-destructive">{t(value === undefined ? 'common.unavailable' : 'filesView.toast.saveFailed')}</p>}
    </SettingsStackedField>
  );
}
