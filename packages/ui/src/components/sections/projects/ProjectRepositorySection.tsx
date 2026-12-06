import React from 'react';
import { SettingsSection, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { createProjectIdFromPath } from '@/lib/projectId';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useI18n } from '@/lib/i18n';
import type { ProjectRef } from '@/lib/openchamberConfig';
import { useProjectIdentity } from '@/hooks/useProjectIdentity';

export const ProjectRepositorySection: React.FC<{ projectRef: ProjectRef }> = ({ projectRef }) => {
  const { t } = useI18n();
  const projects = useProjectsStore((state) => state.projects);
  const { load } = useProjectIdentity(projectRef.path);

  if (load.state !== 'ready' || load.view.identity?.kind !== 'git' || load.view.sharedWith.length === 0) return null;

  const labelOf = (projectId: string) => {
    const project = projects.find((entry) => entry.id === projectId || createProjectIdFromPath(entry.path) === projectId);
    return project?.label?.trim() || project?.path || projectId;
  };

  return (
    <SettingsSection title={t('settings.projects.repository.sharedTitle')} contentClassName="space-y-0">
      <p className={SETTINGS_HELPER_CLASS}>{t('settings.projects.repository.shared', { projects: load.view.sharedWith.map(labelOf).join(', ') })}</p>
    </SettingsSection>
  );
};
