import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Locale, useI18n } from '@/lib/i18n';
import { buildWalkthroughView } from '@/lib/walkthrough/model';
import type { WalkthroughTarget } from '@/lib/walkthrough/types';
import { useCallableModelProviders } from '@/hooks/useCallableModelProviders';
import { useConfigStore } from '@/stores/useConfigStore';
import { useGitStore } from '@/stores/useGitStore';
import { type WalkthroughEntry, useWalkthroughStore } from '@/stores/useWalkthroughStore';
import { withFullyOutdated } from './fullyOutdatedView';
import { useWalkthroughStageProgress } from './useWalkthroughStageProgress';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const MODE_KEY = 'openchamber.walkthrough.mode';

interface WalkthroughReviewOptions {
  directory: string;
  target: WalkthroughTarget;
  visible: boolean;
  needsSourceSelection: boolean;
  revision: string;
}

export const useWalkthroughReview = ({ directory, target, visible, needsSourceSelection, revision }: WalkthroughReviewOptions) => {
  const { locale, locales } = useI18n();
  const [preferStory, setPreferStory] = useState(() => getSafeStorage().getItem(MODE_KEY) !== 'code');
  const selectStory = (story: boolean) => {
    setPreferStory(story);
    getSafeStorage().setItem(MODE_KEY, story ? 'story' : 'code');
  };
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const entry: WalkthroughEntry = useWalkthroughStore((state) => state.getEntry(directory, target));
  const load = useWalkthroughStore((state) => state.load);
  const generate = useWalkthroughStore((state) => state.generate);
  const cancelGeneration = useWalkthroughStore((state) => state.cancel);
  const selectModelInStore = useWalkthroughStore((state) => state.selectModel);
  const selectedModel = useWalkthroughStore((state) => state.getSelectedModel(directory, target));
  const selectLanguageInStore = useWalkthroughStore((state) => state.selectLanguage);
  const selectedLanguage = useWalkthroughStore((state) => state.getSelectedLanguage(directory, target));
  const composerProviderId = useConfigStore((state) => state.currentProviderId) || undefined;
  const composerModelId = useConfigStore((state) => state.currentModelId) || undefined;

  const generatedLanguage = entry.result?.language;
  const activeLanguage: Locale = (
    selectedLanguage && locales.includes(selectedLanguage as Locale)
      ? (selectedLanguage as Locale)
      : generatedLanguage && locales.includes(generatedLanguage as Locale)
        ? (generatedLanguage as Locale)
        : locale
  );

  const lastPrRead = useRef<string | null>(null);
  useEffect(() => {
    if (!visible || needsSourceSelection) return;
    if (target.source.kind === 'pr') {
      const key = JSON.stringify([runtimeKey, directory, target, activeLanguage, selectedModel, composerProviderId, composerModelId, revision]);
      if (lastPrRead.current === key) return;
      lastPrRead.current = key;
    }
    void load(directory, target, { language: activeLanguage, providerID: composerProviderId, modelID: composerModelId });
  }, [activeLanguage, composerProviderId, composerModelId, needsSourceSelection, directory, load, target, selectedModel, revision, visible, runtimeKey]);

  const readinessReason = entry.readiness && !entry.readiness.ready ? entry.readiness.reason : undefined;
  const builtView = useMemo(() => needsSourceSelection ? null : buildWalkthroughView(entry.result), [needsSourceSelection, entry.result]);
  const view = useMemo(() => withFullyOutdated(builtView, readinessReason), [builtView, readinessReason]);

  const [activeStopId, setActiveStopId] = useState<string | null>(null);
  const [scrollToStopId, setScrollToStopId] = useState<string | null>(null);
  const [visitedStopIds, setVisitedStopIds] = useState<ReadonlySet<string>>(() => new Set());

  const generatedAt = entry.result?.generatedAt;
  const lastGeneratedAt = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (lastGeneratedAt.current === generatedAt) return;
    lastGeneratedAt.current = generatedAt;
    setVisitedStopIds(new Set());
    setActiveStopId(view?.stops[0]?.stop.id ?? null);
  }, [generatedAt, view]);

  const handleActiveStopChange = useCallback((stopId: string) => {
    setActiveStopId(stopId);
    setVisitedStopIds((visited) => {
      if (visited.has(stopId)) return visited;
      const next = new Set(visited);
      next.add(stopId);
      return next;
    });
  }, []);

  const handleSelectStop = useCallback(
    (stopId: string) => {
      handleActiveStopChange(stopId);
      setScrollToStopId(stopId);
    },
    [handleActiveStopChange]
  );

  const step = useCallback(
    (delta: number) => {
      if (!view || view.stops.length === 0) return;
      const currentIndex = view.stops.findIndex((stop) => stop.stop.id === activeStopId);
      const nextIndex = Math.min(view.stops.length - 1, Math.max(0, (currentIndex < 0 ? 0 : currentIndex) + delta));
      handleSelectStop(view.stops[nextIndex].stop.id);
    },
    [activeStopId, handleSelectStop, view]
  );

  const clearScrollRequest = useCallback(() => setScrollToStopId(null), []);
  const activeStopPosition = view?.stops.find((stopView) => stopView.stop.id === activeStopId)?.position ?? 1;

  const modelsMetadata = useConfigStore((state) => state.modelsMetadata);
  const modelProviders = useCallableModelProviders();

  const providerIsAuthenticated = (providerId: string | undefined) => {
    if (!providerId) return false;
    if (modelProviders === undefined) return false;
    return modelProviders.includes(providerId);
  };
  const readinessModelRef = entry.readiness?.model
    && entry.readiness.model.hasLogin !== false
    && providerIsAuthenticated(entry.readiness.model.providerID)
    ? `${entry.readiness.model.providerID}/${entry.readiness.model.modelID}`
    : undefined;
  const resultModelRef = entry.result?.model
    && providerIsAuthenticated(entry.result.model.providerID)
    ? `${entry.result.model.providerID}/${entry.result.model.modelID}`
    : undefined;
  const selectedModelUsable = selectedModel
    && providerIsAuthenticated(selectedModel.split('/')[0])
    ? selectedModel
    : undefined;
  const activeModel = selectedModelUsable ?? resultModelRef ?? readinessModelRef;
  const [activeProviderId, ...activeModelParts] = (activeModel ?? '').split('/');
  const activeModelId = activeModelParts.join('/');

  const isStructuredOutputCapable = useCallback(
    (providerId: string, modelId: string) =>
      modelsMetadata.get(`${providerId}/${modelId}`)?.structured_output !== false,
    [modelsMetadata]
  );

  const isGenerating = entry.status === 'generating';

  const shownModel = entry.result?.model
    ? `${entry.result.model.providerID}/${entry.result.model.modelID}`
    : undefined;
  const shownLanguage = entry.result?.language;
  const shownLocale = shownLanguage && locales.includes(shownLanguage as Locale)
    ? (shownLanguage as Locale)
    : undefined;
  const settled = entry.status === 'ready' && Boolean(view);
  const languageMissing = settled && Boolean(shownLocale) && shownLocale !== activeLanguage;
  const modelMissing = settled && Boolean(shownModel) && Boolean(activeModel) && shownModel !== activeModel;

  const stageProgress = useWalkthroughStageProgress(entry.stage, isGenerating);

  const startedFromEmptyRef = useRef(false);
  const previousStatusRef = useRef(entry.status);
  useEffect(() => {
    if (previousStatusRef.current !== 'generating' && entry.status === 'generating') {
      startedFromEmptyRef.current = !view;
    }
    previousStatusRef.current = entry.status;
  }, [entry.status, view]);

  const showStages = startedFromEmptyRef.current
    && (isGenerating || stageProgress.holding);
  const blockedReason = entry.error?.code === 'context-too-small'
    || entry.error?.code === 'structured-output-unsupported'
    || entry.error?.code === 'no-model'
    || entry.error?.code === 'trust-required'
    || entry.error?.code === 'empty-diff'
    || entry.error?.code === 'only-generated'
    || entry.error?.code === 'output-exhausted'
    || entry.error?.code === 'server-unsupported'
    ? entry.error.code
    : entry.readiness && !entry.readiness.ready && !view
      && entry.readiness.reason !== 'no-provider-login'
      ? entry.readiness.reason
      : undefined;

  const blockedBy = blockedReason && blockedReason === entry.error?.code ? entry.error : entry.readiness;
  const blocked = blockedReason
    ? {
      reason: blockedReason,
      model: entry.error?.model ?? entry.readiness?.model,
      directory: blockedBy?.directory,
      requiredChars: blockedBy?.requiredChars,
      availableChars: blockedBy?.availableChars,
    }
    : undefined;

  const errorMessage = entry.error && !blockedReason && entry.error.code !== 'no-provider-login'
    ? entry.error.message
    : undefined;

  const generateDisabled = needsSourceSelection || !activeModel || Boolean(entry.readiness && !entry.readiness.ready);

  const regenerateBlocked = view && !blocked && entry.status === 'ready' && entry.readiness && !entry.readiness.ready
    && entry.readiness.reason && entry.readiness.reason !== 'no-provider-login'
    ? {
      reason: entry.readiness.reason,
      model: entry.readiness.model,
      directory: entry.readiness.directory,
      requiredChars: entry.readiness.requiredChars,
      availableChars: entry.readiness.availableChars,
    }
    : undefined;

  const handleGenerate = useCallback(
    (force: boolean) => {
      if (generateDisabled) return;
      void generate(directory, target, { force, language: activeLanguage, providerID: composerProviderId, modelID: composerModelId });
    },
    [activeLanguage, composerProviderId, composerModelId, directory, generate, generateDisabled, target]
  );

  const cancel = useCallback(() => cancelGeneration(directory, target), [cancelGeneration, directory, target]);
  const retry = useCallback(() => {
    void load(directory, target, { language: activeLanguage, providerID: composerProviderId, modelID: composerModelId });
  }, [activeLanguage, composerModelId, composerProviderId, directory, load, target]);
  const switchToSavedModel = useCallback(() => {
    selectModelInStore(directory, target, null);
    retry();
  }, [directory, retry, selectModelInStore, target]);
  const selectLanguage = useCallback(
    (language: string) => selectLanguageInStore(directory, target, language),
    [directory, selectLanguageInStore, target]
  );
  const selectModel = useCallback(
    (providerId: string, modelId: string) => {
      selectModelInStore(directory, target, providerId && modelId ? `${providerId}/${modelId}` : null);
    },
    [directory, selectModelInStore, target]
  );

  return {
    entry,
    view,
    isGenerating,
    showStages,
    stageProgress,
    blocked,
    regenerateBlocked,
    errorMessage,
    languageMissing,
    modelMissing,
    shownLocale,
    activeLanguage,
    selectLanguage,
    activeModelId,
    activeProviderId,
    hasActiveModel: Boolean(activeModel),
    story: preferStory && Boolean(view?.walkthrough.story),
    selectStory,
    questions: activeModel && entry.result ? {
      model: { providerID: activeProviderId, modelID: activeModelId },
      source: entry.result.source,
    } : undefined,
    modelProviders,
    isStructuredOutputCapable,
    selectModel,
    generateDisabled,
    handleGenerate,
    cancel,
    retry,
    switchToSavedModel,
    activeStopId,
    activeStopPosition,
    visitedStopIds,
    scrollToStopId,
    clearScrollRequest,
    handleActiveStopChange,
    handleSelectStop,
    step,
  };
};

export type WalkthroughReview = ReturnType<typeof useWalkthroughReview>;
