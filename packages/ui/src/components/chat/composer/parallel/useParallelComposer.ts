import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useLatestRef } from '@/hooks/useLatestRef';
import { isAutoModel } from '@/lib/routing/autoModel';
import { useConfigStore } from '@/stores/useConfigStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { saveAttachmentsHeldForSend } from '../input/saveAttachmentsHeldForSend';
import { attachmentFilePart, directAttachmentInputs } from '@/sync/model-attachment-paths';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { attachmentsCitedIn } from '@/lib/attachmentIdentity';
import { useMultiRunStore } from '@/stores/useMultiRunStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionGoalArmStore } from '@/stores/useSessionGoalArmStore';
import { useUIStore } from '@/stores/useUIStore';
import type { CreateMultiRunParams } from '@/types/multirun';
import type { ParallelRunPlan } from '@/stores/ui/types';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { parallelRunPlaceOf } from '@/lib/spaces/parallel-run-place';
import { stoppedSpaceOfTarget } from '@/lib/spaces/space-model-access';
import { activeSpaceTarget } from '@/lib/spaces/space-model-offer';
import { runSpaceAction } from '@/lib/spaces/space-repair';
import { refuseSpaceModel, stoppedSpaceText } from '../input/refuseSpaceModel';
import type { ComposerText } from '../state/composerText';

export type ParallelModel = {
  providerID: string;
  modelID: string;
  variant?: string;
  displayName?: string;
  count: number;
};

export type ParallelVariant = {
  id: string;
  text: string;
  models: ParallelModel[];
};

export type ParallelFuseJudge = { providerID: string; modelID: string; variant?: string; displayName?: string };

export type ParallelComposerState = {
  variants: ParallelVariant[];
  active: number;
  isolate: boolean;
  baseBranch: string;
  setupCommands: string[] | null;
  fuse: ParallelFuseJudge | null;
  plan: ParallelRunPlan | null;
};

export type ParallelComposerModelInput = Omit<ParallelModel, 'count'>;

const variantId = (index: number): string => String.fromCharCode(65 + index);

const runTitleFrom = (text: string): string => {
  const line = text.split('\n').map((entry) => entry.trim()).find(Boolean) ?? '';
  return line.replace(/^[#>*\-\s]+/, '').slice(0, 80).trim();
};

const countParallelRuns = (state: ParallelComposerState): number => (
  state.variants.reduce((total, variant) => total + variant.models.reduce((sum, model) => sum + model.count, 0), 0)
);

export function useParallelComposer(input: {
  enabled: boolean;
  draftOpen: boolean;
  draftProjectId: string | null;
  text: ComposerText;
  setMessage: (text: string, options?: { otherDraft?: boolean }) => void;
}) {
  const { t } = useI18n();
  const { enabled, draftOpen, draftProjectId, text: composerText, setMessage } = input;
  const [state, setState] = React.useState<ParallelComposerState | null>(null);
  const [isLaunching, setIsLaunching] = React.useState(false);
  const liveState = useLatestRef(state);

  const enter = React.useCallback((text = '', isolate = false, plan: ParallelRunPlan | null = null) => {
    const config = useConfigStore.getState();
    const providerID = config.currentProviderId;
    const modelID = config.currentModelId;
    const displayName = config.providers.find((provider) => provider.id === providerID)?.models.find((model) => model.id === modelID)?.name;
    const seed: ParallelModel[] = providerID && modelID && !isAutoModel(providerID, modelID)
      ? [{ providerID, modelID, displayName: displayName || undefined, variant: config.currentVariant || undefined, count: 1 }]
      : [];
    if (text) setMessage(text);
    setState({ variants: [{ id: 'A', text: '', models: seed }], active: 0, isolate, baseBranch: '', setupCommands: null, fuse: null, plan });
  }, [setMessage]);

  const exit = React.useCallback(() => setState(null), []);

  React.useEffect(() => {
    if (!enabled || !draftOpen) setState(null);
  }, [draftOpen, enabled]);

  const update = React.useCallback((recipe: (current: ParallelComposerState) => ParallelComposerState) => {
    setState((current) => (current ? recipe(current) : current));
  }, []);

  const updateActiveModels = React.useCallback((recipe: (models: ParallelModel[]) => ParallelModel[]) => {
    update((current) => ({
      ...current,
      variants: current.variants.map((variant, index) => (index === current.active ? { ...variant, models: recipe(variant.models) } : variant)),
    }));
  }, [update]);

  const addModel = React.useCallback((model: ParallelComposerModelInput) => {
    if (isAutoModel(model.providerID, model.modelID)) return;
    updateActiveModels((models) => {
      const existing = models.findIndex((entry) => entry.providerID === model.providerID && entry.modelID === model.modelID && entry.variant === model.variant);
      if (existing >= 0) return models.map((entry, index) => (index === existing ? { ...entry, count: entry.count + 1 } : entry));
      return [...models, { ...model, count: 1 }];
    });
  }, [updateActiveModels]);

  const setModelVariant = React.useCallback((index: number, variant: string | undefined) => {
    updateActiveModels((models) => {
      const target = models[index];
      if (!target) return models;
      const twin = models.findIndex((entry, i) => i !== index && entry.providerID === target.providerID && entry.modelID === target.modelID && entry.variant === variant);
      if (twin < 0) return models.map((entry, i) => (i === index ? { ...entry, variant } : entry));
      return models.flatMap((entry, i) => (i === index ? [] : i === twin ? [{ ...entry, count: entry.count + target.count }] : [entry]));
    });
  }, [updateActiveModels]);

  const incrementModel = React.useCallback((index: number) => {
    updateActiveModels((models) => models.map((entry, i) => (i === index ? { ...entry, count: entry.count + 1 } : entry)));
  }, [updateActiveModels]);

  const decrementModel = React.useCallback((index: number) => {
    updateActiveModels((models) => models.flatMap((entry, i) => {
      if (i !== index) return [entry];
      return entry.count > 1 ? [{ ...entry, count: entry.count - 1 }] : [];
    }));
  }, [updateActiveModels]);

  const addVariant = React.useCallback(() => {
    if (!state) return;
    update((current) => {
      const variants = current.variants.map((variant, index) => (index === current.active ? { ...variant, text: composerText.get() } : variant));
      const source = variants[current.active];
      const next: ParallelVariant = { id: variantId(variants.length), text: source.text, models: source.models.map((model) => ({ ...model })) };
      return { ...current, variants: [...variants, next], active: variants.length };
    });
    setMessage(composerText.get(), { otherDraft: true });
  }, [composerText, setMessage, state, update]);

  const switchVariant = React.useCallback((target: number) => {
    const current = state;
    if (!current || target === current.active || !current.variants[target]) return;
    const variants = current.variants.map((variant, index) => (index === current.active ? { ...variant, text: composerText.get() } : variant));
    setState({ ...current, variants, active: target });
    setMessage(variants[target].text, { otherDraft: true });
  }, [composerText, setMessage, state]);

  const removeVariant = React.useCallback((target: number) => {
    const current = state;
    if (!current || current.variants.length <= 1) return;
    const withText = current.variants.map((variant, index) => (index === current.active ? { ...variant, text: composerText.get() } : variant));
    const variants = withText.filter((_, index) => index !== target).map((variant, index) => ({ ...variant, id: variantId(index) }));
    const active = Math.min(target <= current.active && current.active > 0 ? current.active - 1 : current.active, variants.length - 1);
    setState({ ...current, variants, active });
    setMessage(variants[active].text, { otherDraft: target === current.active });
  }, [composerText, setMessage, state]);

  const setIsolate = React.useCallback((isolate: boolean) => update((current) => ({ ...current, isolate })), [update]);
  const setBaseBranch = React.useCallback((baseBranch: string) => update((current) => ({ ...current, baseBranch })), [update]);
  const setSetupCommands = React.useCallback((setupCommands: string[]) => update((current) => ({ ...current, setupCommands })), [update]);
  const setFuse = React.useCallback((fuse: ParallelFuseJudge | null) => update((current) => ({ ...current, fuse })), [update]);

  const launch = React.useCallback(async (inputMode: 'normal' | 'shell', modeSignal: AbortSignal, draft = useSessionUIStore.getState().newSessionDraft) => {
    const current = state;
    if (!current || isLaunching) return;
    const variants = current.variants.map((variant, index) => (index === current.active ? { ...variant, text: composerText.get() } : variant));
    const ready = variants.filter((variant) => variant.text.trim() && variant.models.length > 0);
    if (ready.length !== variants.length) {
      toast.error(t('chat.parallel.toast.incomplete'));
      return;
    }
    const target = activeSpaceTarget();
    const place = parallelRunPlaceOf(target);
    if (place.kind === 'preparing') {
      toast.info(t('spaces.draft.preparing'));
      return;
    }
    const stopped = stoppedSpaceOfTarget(target);
    if (stopped) {
      toast.error(stoppedSpaceText(t, stopped.reason), stopped.start
        ? { action: { label: t('spaces.actions.start'), onClick: () => { void runSpaceAction(stopped.spaceId, 'start'); } } }
        : undefined);
      return;
    }
    const providerIds = variants.flatMap((variant) => variant.models.map((model) => model.providerID)).concat(current.fuse?.providerID ?? []);
    if (providerIds.some((providerId) => refuseSpaceModel(t, target, providerId))) return;
    const spaceDirectory = place.kind === 'space' ? place.directory : undefined;
    const projects = useProjectsStore.getState();
    const projectId = draftProjectId ?? projects.activeProjectId;
    if (!projectId || !projects.projects.some((project) => project.id === projectId)) {
      toast.error(t('multirun.launcher.project.empty'));
      return;
    }
    if (projectId !== projects.activeProjectId) projects.setActiveProjectIdOnly(projectId);

    const title = runTitleFrom(variants[0].text) || t('chat.parallel.defaultTitle');
    const prompts = variants.map((variant) => variant.text).join('\n');
    const citedFiles = () => inputMode === 'shell' ? [] : attachmentsCitedIn(prompts, useInputStore.getState().attachedFiles);
    const projectPath = spaceDirectory ?? useProjectsStore.getState().projects.find((project) => project.id === projectId)?.path;
    setIsLaunching(true);
    const draftKey = useInputStore.getState().attachmentDraftKey;
    const isLaunchRuntime = captureRuntimeInstance();
    const { getModelMetadata } = useConfigStore.getState();
    const inputs = variants.flatMap(({ models }) => models.flatMap(({ providerID, modelID }) =>
      directAttachmentInputs(getModelMetadata(providerID, modelID))));
    const parallelCurrent = () => {
      const live = activeSpaceTarget();
      const now = useSessionUIStore.getState().newSessionDraft;
      const projects = useProjectsStore.getState();
      return isLaunchRuntime() && !modeSignal.aborted && useInputStore.getState().attachmentDraftKey === draftKey
        && now.open === draft.open && now.draftId === draft.draftId && now.target === draft.target
        && now.workDraftId === draft.workDraftId && now.selectedProjectId === draft.selectedProjectId
        && (!now.open || (now.target === 'project' && (now.selectedProjectId ?? projectId) === projectId))
        && live.directory === target.directory && live.requestId === target.requestId && projects.activeProjectId === projectId
        && projects.projects.some(project => project.id === projectId && (spaceDirectory ?? project.path) === projectPath);
    };
    const held = await saveAttachmentsHeldForSend(null, projectPath, citedFiles(), t, inputs, inputMode, composerText, { modeSignal, parallelCurrent, draft });
    if (held === 'stopped' || !parallelCurrent()) {
      setIsLaunching(false);
      return;
    }
    const attachments = citedFiles();
    const config = useConfigStore.getState();
    const ui = useUIStore.getState();
    const params: CreateMultiRunParams = {
      name: title,
      title,
      groups: variants.map((variant) => ({
        prompt: variant.text.trim(),
        models: variant.models.flatMap((model) => Array.from({ length: model.count }, () => ({
          providerID: model.providerID,
          modelID: model.modelID,
          variant: model.variant,
          displayName: model.displayName,
        }))),
      })),
      agent: config.currentAgentName || undefined,
      spaceDirectory,
      isolateRuns: current.isolate && !spaceDirectory,
      worktreeBaseBranch: current.isolate && !spaceDirectory ? current.baseBranch || undefined : undefined,
      files: attachments.length > 0
        ? attachments.map(attachmentFilePart)
        : undefined,
      setupCommands: current.isolate && !spaceDirectory ? current.setupCommands?.filter((command) => command.trim()) : undefined,
      autoFusion: current.fuse
        ? { providerID: current.fuse.providerID, modelID: current.fuse.modelID, variant: current.fuse.variant, agent: config.currentAgentName || undefined }
        : undefined,
      goal: useSessionGoalArmStore.getState().armed
        ? { tokenBudget: ui.sessionGoalDefaultBudgetEnabled ? ui.sessionGoalDefaultBudget : null }
        : undefined,
    };

    try {
      const result = await useMultiRunStore.getState().createMultiRun(params);
      if (!isLaunchRuntime()) return;
      if (!result) {
        toast.error(useMultiRunStore.getState().error ?? t('chat.parallel.toast.failed'));
        return;
      }
      if (result.failedCount > 0) toast.error(t('multirun.launcher.toast.partialFailure', { failed: result.failedCount }));
      if (current.plan && result.firstSessionId) void useProjectContextStore.getState().linkPlanSession(current.plan.projectRef, current.plan.planId, result.firstSessionId);
      useInputStore.getState().removeSubmittedFiles(draftKey, attachments);
      if (modeSignal.aborted || useInputStore.getState().attachmentDraftKey !== draftKey || liveState.current !== current) return;
      if (composerText.get() !== variants[current.active].text) return;
      setMessage('');
      setState(null);
      if (params.goal) useSessionGoalArmStore.getState().setArmed(false);
      useUIStore.getState().setRunOverviewKey(result.groupKey);
    } finally {
      setIsLaunching(false);
    }
  }, [composerText, draftProjectId, isLaunching, liveState, setMessage, state, t]);

  return {
    state,
    canEnter: enabled && draftOpen,
    isActive: state !== null,
    isLaunching,
    runCount: state ? countParallelRuns(state) : 0,
    enter,
    exit,
    addModel,
    setModelVariant,
    incrementModel,
    decrementModel,
    addVariant,
    switchVariant,
    removeVariant,
    setIsolate,
    setBaseBranch,
    setSetupCommands,
    setFuse,
    launch,
  };
}

export type ParallelComposer = ReturnType<typeof useParallelComposer>;
