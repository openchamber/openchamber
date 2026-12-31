import { shownEffortLabel } from '@/components/chat/mobileControlsUtils';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { modelVariantNames } from '@/lib/modelVariants';
import { findCatalogModel, type Message, type Session } from '@/lib/opencode/model';
import type { ProviderWithModelList } from '@/stores/config/types';

export type SessionIdentityFallback = {
  agent?: string;
  providerID?: string;
  modelID?: string;
  variant?: string;
};

type ResolvedSessionIdentity = {
  agent: string | undefined;
  modelName: string | undefined;
  effort: string | null;
  providerID: string | undefined;
};

export const readLastAssistantIdentity = (
  messages: readonly Message[] | undefined,
): SessionIdentityFallback | null => {
  if (!messages || messages.length === 0) return null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== 'assistant') continue;
    const providerID = message.providerID && message.modelID ? message.providerID : undefined;
    const modelID = providerID ? message.modelID : undefined;
    if (message.agent || modelID) {
      return {
        agent: message.agent || undefined,
        providerID,
        modelID,
        variant: modelID ? message.variant || undefined : undefined,
      };
    }
  }
  return null;
};

export const resolveSessionIdentity = ({
  session,
  providers,
  fallback,
  showUncatalogedEffort = false,
}: {
  session: Pick<Session, 'agent' | 'model'> | null | undefined;
  providers: readonly ProviderWithModelList[];
  fallback?: SessionIdentityFallback | null;
  showUncatalogedEffort?: boolean;
}): ResolvedSessionIdentity => {
  const agent = session?.agent || fallback?.agent;
  const providerId = session?.model?.providerID || fallback?.providerID;
  const modelId = session?.model?.id || fallback?.modelID;
  const provider = providerId ? providers.find((entry) => entry.id === providerId) : undefined;
  const modelName = getProviderModelDisplayName(provider, modelId) || undefined;
  const rawVariant = session?.model?.id ? session.model.variant : fallback?.variant;
  const catalogModel = modelId ? findCatalogModel(provider?.models, modelId) : undefined;
  const hasLevels = modelVariantNames(catalogModel).length > 0;
  const trimmedVariant = rawVariant?.trim();
  const explicitVariant = trimmedVariant && trimmedVariant.toLowerCase() !== 'default' ? trimmedVariant : undefined;
  const effort = modelName && (hasLevels || (showUncatalogedEffort && !catalogModel && Boolean(explicitVariant)))
    ? shownEffortLabel(rawVariant)
    : null;
  return { agent, modelName, effort, providerID: modelName ? providerId : undefined };
};

export const selectRecordedAgent = (session: Session | undefined): string | undefined => session?.agent?.trim() || undefined;
