import { SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { Input } from '@/components/ui/input';
import { useProjectsFolderSetting } from '@/hooks/useProjectsFolderSetting';
import { useI18n } from '@/lib/i18n';

export function ProjectsFolderField() {
  const { t } = useI18n();
  const { value, setValue, loadFailed, save } = useProjectsFolderSetting();

  return (
    <SettingsStackedField label={t('settings.machines.projectsFolder.label')} info={t('settings.machines.projectsFolder.info')} settingsItem="machines.projects-folder">
      <Input
        value={value ?? ''}
        disabled={value === undefined}
        placeholder="~/projects"
        dir="ltr"
        maxLength={4096}
        aria-label={t('settings.machines.projectsFolder.label')}
        className="w-full max-w-[24rem]"
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      />
      {loadFailed && <p role="status" className="typography-meta text-destructive">{t('settings.machines.projectsFolder.loadFailed')}</p>}
    </SettingsStackedField>
  );
}
