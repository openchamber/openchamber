import React from 'react';
import { useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { machineProjectOfPlace } from '@/lib/locations/useMachineSessionEvidence';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { quickMessagesForProject, type QuickMessage } from '@/lib/quickMessages';
import { useSpaceProjectDirectory } from '@/lib/spaces/spaces-store';
import { cn } from '@/lib/utils';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useReplySends } from '../replySends';
import { QuickMessageLine } from './QuickMessageLine';

const useProjectIdOf = (sessionId: string | null, directory: string | null): string | null => {
  const worktrees = useSessionUIStore((state) => state.availableWorktreesByProject);
  const spaceProject = useSpaceProjectDirectory(directory);
  const machine = useNodeMark(nodeIdOfLocation(directory));
  const machineProject = useGlobalSessionsStore((state) => machineProjectOfPlace(machine, sessionId, directory, state));
  const anchor = spaceProject ?? machineProject?.hubProjectDirectory ?? null;
  return useProjectsStore((state) => resolveProjectForSessionDirectory(state.projects, worktrees, directory, anchor)?.id ?? null);
};

const OVER_TRANSCRIPT_CLASS = "relative before:absolute before:inset-x-0 before:-top-1.5 before:-bottom-4 before:-z-10 before:bg-background before:content-['']";

const openQuickMessageSettings = () => useUIStore.getState().openSettingsAt('quick-messages');

export const ComposerQuickMessages: React.FC<{
  sessionId: string | null;
  directory: string | null;
  draftProjectId?: string | null;
  blocked: boolean;
  touch: boolean;
  onSend: (text: string) => Promise<void>;
}> = React.memo(({ sessionId, directory, draftProjectId, blocked, touch, onSend }) => {
  const { t } = useI18n();
  const saved = useUIStore((state) => state.quickMessages);
  const sessionProjectId = useProjectIdOf(sessionId, draftProjectId === undefined ? directory : null);
  const projectId = draftProjectId === undefined ? sessionProjectId : draftProjectId;
  const messages = React.useMemo(() => quickMessagesForProject(saved, projectId), [projectId, saved]);
  const offline = useChatActionUnavailable();
  const sending = useReplySends((state) => sessionId !== null && state.sessionIds.has(sessionId));
  if (messages.length === 0) return null;
  return (
    <QuickMessageLine
      className={cn('mt-1.5', draftProjectId === undefined && OVER_TRANSCRIPT_CLASS)}
      messages={messages}
      disabled={offline || sending || blocked}
      touch={touch}
      onPick={(message: QuickMessage) => { void onSend(message.text); }}
      onManage={openQuickMessageSettings}
      manageLabel={t('chat.quickMessages.manage')}
    />
  );
});

ComposerQuickMessages.displayName = 'ComposerQuickMessages';
