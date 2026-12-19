import * as React from 'react';
import { isAgentMissingForDirectory } from '@/components/chat/agentAvailability';
import { useCatalogLoadFailure } from '@/hooks/useCatalogLoadFailure';
import { useDirectoryDefaultSelection } from '@/hooks/useDirectoryDefaultSelection';
import { listModelVariantIds } from '@/lib/modelVariants';
import { findCatalogModel } from '@/lib/opencode/model';
import { isAutoModel } from '@/lib/routing/autoModel';
import {
  selectCatalogLoadedForDirectory,
  selectIsModelMissingFromCatalog,
  selectProvidersForDirectory,
  useConfigStore,
} from '@/stores/useConfigStore';
import { applyDirectoryDefaults, needsDirectoryDefaults, type DirectoryOffers, type ScheduledTaskDraft } from './scheduledTaskEditorDraft';

const readDirectoryOffers = (directory: string): DirectoryOffers => {
  const state = useConfigStore.getState();
  const modelsLoaded = selectCatalogLoadedForDirectory(state, 'models', directory);
  const agentsLoaded = selectCatalogLoadedForDirectory(state, 'agents', directory);
  const answer = (loaded: boolean, missing: boolean) => {
    if (!loaded) return 'unknown';
    return missing ? 'missing' : 'offered';
  };
  return {
    model: (providerID, modelID) => answer(modelsLoaded, isAutoModel(providerID, modelID)
      || selectIsModelMissingFromCatalog(state, directory, providerID, modelID)),
    variant: (providerID, modelID, variant) => {
      const provider = selectProvidersForDirectory(state, directory).find((entry) => entry.id === providerID);
      const model = findCatalogModel(provider?.models, modelID);
      return answer(modelsLoaded, !modelID || (model !== undefined && !listModelVariantIds(model.variants).includes(variant)));
    },
    agent: (name) => answer(agentsLoaded, isAgentMissingForDirectory(state, directory, name)),
  };
};

export function useScheduledTaskCatalog({ directory, draft, setDraft }: {
  directory: string | undefined;
  draft: ScheduledTaskDraft;
  setDraft: React.Dispatch<React.SetStateAction<ScheduledTaskDraft>>;
}) {
  const resolveDefaults = useConfigStore((state) => state.resolveDirectoryDefaultSelection);
  const resolveToPin = React.useCallback((target: string) => resolveDefaults(target, { toPin: true }), [resolveDefaults]);
  const { choices, awaitsCatalog } = draft;
  const checkReady = useConfigStore((state) => (
    ((choices.model !== 'carried' && choices.variant !== 'carried') || selectCatalogLoadedForDirectory(state, 'models', directory))
    && (choices.agent !== 'carried' || selectCatalogLoadedForDirectory(state, 'agents', directory))
  ));
  const defaultsPending = useDirectoryDefaultSelection(
    needsDirectoryDefaults(draft) && (!awaitsCatalog || checkReady) ? directory : undefined,
    resolveToPin,
    (defaults) => {
      if (directory) setDraft((prev) => applyDirectoryDefaults(prev, defaults, readDirectoryOffers(directory)));
    },
  );
  return { defaultsPending, ...useCatalogLoadFailure(draft.execution.useDefaults ? undefined : directory) };
}
