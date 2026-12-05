import React from 'react';
import { Button } from '@/components/ui/button';
import { SettingsFieldRow, SettingsSection, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { createProjectIdFromPath } from '@/lib/projectId';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useI18n } from '@/lib/i18n';
import type { ProjectRef } from '@/lib/openchamberConfig';
import { useProjectIdentity } from '@/hooks/useProjectIdentity';

const VALUE_CLASS = 'min-w-0 oc-truncate typography-ui-label font-mono text-foreground';

const Value: React.FC<{ text: string }> = ({ text }) => <span className={VALUE_CLASS} title={text}>{text}</span>;

export const ProjectRepositorySection: React.FC<{ projectRef: ProjectRef }> = ({ projectRef }) => {
  const { t } = useI18n();
  const projects = useProjectsStore((state) => state.projects);
  const { load, reload } = useProjectIdentity(projectRef.path);

  const labelOf = (projectId: string) => {
    const project = projects.find((entry) => entry.id === projectId || createProjectIdFromPath(entry.path) === projectId);
    return project?.label?.trim() || project?.path || projectId;
  };

  const content = (() => {
    if (load.state === 'loading') return <p className={SETTINGS_HELPER_CLASS}>{t('settings.projects.repository.loading')}</p>;
    if (load.state === 'failed') {
      return (
        <div className="flex flex-wrap items-center gap-3">
          <p className="typography-meta text-[var(--status-error)]">{t('settings.projects.repository.loadFailed')}</p>
          <Button type="button" size="xs" variant="outline" onClick={() => void reload()}>
            {t('settings.projects.setup.retry')}
          </Button>
        </div>
      );
    }
    const { identity, sharedWith } = load.view;
    if (!identity) return <p className={SETTINGS_HELPER_CLASS}>{t('settings.projects.repository.unresolved')}</p>;
    if (identity.kind === 'path') return <p className={SETTINGS_HELPER_CLASS}>{t('settings.projects.repository.local')}</p>;
    return (
      <>
        <SettingsFieldRow label={t('settings.projects.repository.remote')} info={t('settings.projects.repository.remoteInfo', { name: identity.remote.name })}>
          <Value text={identity.remote.url} />
        </SettingsFieldRow>
        {identity.subpath ? (
          <SettingsFieldRow label={t('settings.projects.repository.folder')}>
            <Value text={identity.subpath} />
          </SettingsFieldRow>
        ) : null}
        {identity.upstream ? (
          <SettingsFieldRow label={t('settings.projects.repository.upstream')}>
            <Value text={identity.upstream} />
          </SettingsFieldRow>
        ) : null}
        {sharedWith.length > 0 ? (
          <SettingsFieldRow label={t('settings.projects.repository.sharedWith')} info={t('settings.projects.repository.sharedWithInfo')}>
            <span className="min-w-0 oc-truncate typography-ui-label text-foreground">{sharedWith.map(labelOf).join(', ')}</span>
          </SettingsFieldRow>
        ) : null}
      </>
    );
  })();

  return (
    <SettingsSection
      title={t('settings.projects.repository.title')}
      info={t('settings.projects.repository.info')}
      settingsItem="projects.repository"
      contentClassName="space-y-0"
    >
      {content}
    </SettingsSection>
  );
};
