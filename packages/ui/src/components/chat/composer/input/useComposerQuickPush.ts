import React from 'react';

import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { runGitQuickPush } from '@maduoduo/ui/git/quick-push/controller';
import { getQuickPushAPI } from '@maduoduo/ui/git/quick-push/api';
import {
  canShowQuickPush,
  resolveQuickPushSessionKey,
  startQuickPushFromDraft,
  type DraftQuickPushSelection,
} from '@maduoduo/ui/git/quick-push/entry';
import { useConfigStore } from '@/stores/useConfigStore';
import { useGitQuickPushStore, isQuickPushCardPinned } from '@maduoduo/ui/stores/useGitQuickPushStore';
import { useSessionActivity } from '@/hooks/useSessionActivity';
import { useIsGitRepo } from '@/stores/useGitStore';
import { materializeOpenDraftSession } from '@/sync/session-ui-store';
import { useInputStore } from '@/sync/input-store';
import type { useComposerSessionScope } from './useComposerSessionScope';

type Dependencies = {
  sessionScope: Pick<
    ReturnType<typeof useComposerSessionScope>,
    'currentSessionId' | 'newSessionDraftOpen' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'isBtwActive'
  >;
};

const resolveDraftSelection = (): DraftQuickPushSelection | null => {
  const config = useConfigStore.getState();
  if (config.currentProviderId && config.currentModelId) {
    return {
      providerID: config.currentProviderId,
      modelID: config.currentModelId,
      agent: config.currentAgentName,
      variant: config.currentVariant,
    };
  }

  const defaults = config.settingsDefaultModel?.split('/') ?? [];
  const defaultProviderID = defaults[0] ?? '';
  const defaultModelID = defaults.slice(1).join('/');
  if (defaultProviderID && defaultModelID) {
    const provider = config.providers.find((candidate) => candidate.id === defaultProviderID);
    const model = provider?.models.find((candidate) => candidate.modelID === defaultModelID || candidate.id === defaultModelID);
    if (provider && model) {
      return {
        providerID: provider.id,
        modelID: defaultModelID,
        agent: config.currentAgentName,
        variant: config.currentVariant,
      };
    }
  }

  const fallback = config.providers.find((provider) => provider.models.length > 0);
  if (!fallback) return null;
  return {
    providerID: fallback.id,
    modelID: fallback.models[0].modelID || fallback.models[0].id,
    agent: config.currentAgentName,
    variant: config.currentVariant,
  };
};

export function useComposerQuickPush({ sessionScope }: Dependencies) {
  const { t } = useI18n();
  const {
    currentSessionId, newSessionDraftOpen, currentSessionDirectoryForSync, currentDirectory, isBtwActive,
  } = sessionScope;

  const sessionKey = resolveQuickPushSessionKey(currentSessionId, newSessionDraftOpen);
  const directory = currentSessionDirectoryForSync ?? currentDirectory ?? null;
  const isGitRepo = useIsGitRepo(directory);
  const apiAvailable = getQuickPushAPI() !== null;

  const task = useGitQuickPushStore((state) => (sessionKey ? state.tasks[sessionKey] : undefined));
  const { phase: sessionPhase } = useSessionActivity(
    currentSessionId,
    currentSessionDirectoryForSync ?? currentDirectory ?? undefined,
  );
  const sessionRunning = sessionPhase !== 'idle';
  const [draftStarting, setDraftStarting] = React.useState(false);
  const draftStartingRef = React.useRef(false);

  const show = Boolean(
    apiAvailable
    && !isBtwActive
    && canShowQuickPush(sessionKey, directory, isGitRepo),
  );

  const busy = draftStarting || Boolean(task && ['checking', 'committing', 'syncing', 'pushing', 'reconciling'].includes(task.stage));

  const locked = draftStarting || Boolean(
    directory
    && task
    && isQuickPushCardPinned(task.stage)
    && task.directory === directory,
  );

  const startRealSession = React.useCallback(async (targetDirectory: string) => {
    if (draftStartingRef.current) return;
    const selection = resolveDraftSelection();
    if (!selection) {
      toast.error(t('chat.chatInput.toast.noModelSelected'));
      return;
    }
    draftStartingRef.current = true;
    setDraftStarting(true);
    try {
      const result = await startQuickPushFromDraft({
        directory: targetDirectory,
        selection,
        materialize: async (draftSelection) => {
          const created = await materializeOpenDraftSession(draftSelection);
          if (created?.syntheticParts?.length) {
            useInputStore.getState().setPendingSyntheticParts(created.syntheticParts, created.sessionId);
          }
          return created;
        },
        run: (createdDirectory, createdSessionId) => runGitQuickPush({
          directory: createdDirectory,
          sessionId: createdSessionId,
        }),
      });
      if (result.status === 'failed') toast.error(result.error.message);
    } finally {
      draftStartingRef.current = false;
      setDraftStarting(false);
    }
  }, [t]);

  const onClick = React.useCallback(() => {
    if (!sessionKey || !directory) return;
    if (sessionRunning) return;
    if (sessionKey === 'draft') {
      void startRealSession(directory);
      return;
    }
    void runGitQuickPush({ directory, sessionId: sessionKey });
  }, [directory, sessionKey, sessionRunning, startRealSession]);

  return {
    show,
    busy,
    disabled: sessionRunning,
    locked,
    onClick,
    sessionKey,
    directory,
  };
}
