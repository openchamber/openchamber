import React from 'react';

import { shownEffortLabel } from '@/components/chat/mobileControlsUtils';
import { HeaderPlaceMark } from '@/components/session/spaces/HeaderPlaceMark';
import { useSessionPlace } from '@/components/session/useSessionPlace';
import { agentLabelById } from '@/lib/agentLabel';
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import { useI18n } from '@/lib/i18n';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { modelVariantNames } from '@/lib/modelVariants';
import { findCatalogModel } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSession } from '@/sync/sync-context';

export const SideChatSessionLine: React.FC<{ sessionId: string; directory: string | null }> = ({ sessionId, directory }) => {
  const { t } = useI18n();
  const live = useSession(sessionId);
  const listed = useGlobalSessionsStore((state) => state.entityById.get(sessionId));
  const session = live ?? listed;
  const providers = useConfigStore((state) => state.providers);
  const agents = useConfigStore((state) => selectConfigAgentsForDirectory(state, session?.directory ?? directory));
  const chatContext = isChatDirectoryPath(normalizePath(session?.directory ?? null));
  const { openDirectory, projectLabel, branchLabel } = useSessionPlace({
    sessionId,
    session,
    fallbackDirectory: directory ?? '',
    chatContext,
    activeProjectFallback: false,
  });

  const agent = session?.agent ? agentLabelById(agents, session.agent, t) : null;
  const provider = providers.find((entry) => entry.id === session?.model?.providerID);
  const modelId = session?.model?.id;
  const modelName = modelId ? getProviderModelDisplayName(provider, modelId) || null : null;
  const hasLevels = Boolean(modelId) && modelVariantNames(findCatalogModel(provider?.models, modelId ?? '')).length > 0;
  const effort = modelName && hasLevels ? shownEffortLabel(session?.model?.variant) : null;
  const tail = [agent, modelName].filter(Boolean);
  if (!projectLabel && !branchLabel && tail.length === 0) return null;

  return (
    <div className="flex h-7 shrink-0 items-center gap-1.5 px-3 typography-micro text-muted-foreground select-none">
      {projectLabel ? <span dir="auto" className="max-w-full shrink-0 truncate">{projectLabel}</span> : null}
      <span className="flex min-w-0 shrink items-center gap-1.5 empty:hidden">
        <HeaderPlaceMark directory={openDirectory || null} branch={branchLabel} draft={false} />
      </span>
      {tail.length > 0 ? (
        <span dir="auto" className="min-w-0 grow truncate">
          {tail.map((part, index) => (
            <React.Fragment key={index}>
              {index > 0 || projectLabel || branchLabel ? <span className="whitespace-pre">{index > 0 ? ' · ' : '· '}</span> : null}
              {part}
            </React.Fragment>
          ))}
          {effort ? <span className="whitespace-pre opacity-60">{' / '}{effort}</span> : null}
        </span>
      ) : null}
    </div>
  );
};
