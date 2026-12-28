import React from 'react';
import { useI18n } from '@/lib/i18n';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { ACTIVITY_TITLE_KEY } from '../sessionSidebarActivityLabels';
import type { SessionSidebarBlock } from '../sessionSidebarBlocks';
import { buildSidebarBlocks } from './sidebarComputers';

type SidebarBlocksInput = Omit<Parameters<typeof buildSidebarBlocks>[0], 'names' | 'noProjects'> & {
  hubName: string | undefined;
  projectCount: number;
  canAddProjects: boolean;
};

export const useSidebarBlocks = ({
  sections, computers, membership, chatGroups, entriesById, pages, focusPending, hubName, projectCount, canAddProjects,
}: SidebarBlocksInput): readonly SessionSidebarBlock[] => {
  const { t } = useI18n();
  const projectsConfirmed = useProjectsStore((state) => state.hasServerSnapshot && !state.serverSnapshotFailed);
  const noProjects = canAddProjects && projectsConfirmed && projectCount === 0;
  return React.useMemo(() => buildSidebarBlocks({
    sections, computers, membership, chatGroups, entriesById, pages, focusPending, noProjects,
    names: {
      hub: hubName || t('chat.chatInput.machines.thisComputer'),
      machine: t('sessions.sidebar.grouping.machineUnnamed'),
      chats: t(ACTIVITY_TITLE_KEY.chats),
      pinned: t(ACTIVITY_TITLE_KEY.pinned),
      work: t(ACTIVITY_TITLE_KEY.work),
      projects: t(ACTIVITY_TITLE_KEY.timeline),
    },
  }), [chatGroups, computers, entriesById, focusPending, hubName, membership, noProjects, pages, sections, t]);
};
