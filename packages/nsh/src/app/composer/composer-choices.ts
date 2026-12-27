import { cleanup, effect, signal, untracked } from "nsh";
import { Data } from "openchamber-native";
import type { Choices } from "openchamber-native";

import { shouldPreserveManualModelOverride } from "@/lib/messages/userModelChoice";
import { listModelVariantIds } from "@/lib/modelVariants";
import { opencodeClient } from "@/lib/opencode/client";
import { isAutoModel } from "@/lib/routing/autoModel";
import { fromDirectoryKey, toConfigDirectoryKey } from "@/stores/config/directories";
import { getProjectDefaultsForConfigDirectory } from "@/stores/config/projectDefaults";
import { isStaleAutoSelection, selectIsModelMissingFromCatalog, useConfigStore } from "@/stores/useConfigStore";
import { useContextStore } from "@/stores/contextStore";
import { selectAutoReady, useRoutingStore } from "@/stores/useRoutingStore";
import { useSelectionStore } from "@/sync/selection-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { select } from "../../state/bind";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { shallow } from "../../state/zustand-shallow";
import type { ModelControlsProps, ModelControlsReadiness } from "../../ui/model-controls";
import { isSessionBeingCreated } from "./first-sends";
import { commitEffort, followModelEffort, variantsOf } from "./model-effort";
import { splitModel } from "./send-parts";

/** What a prompt goes out with; `null` keeps the session's own. */
export type ComposerPicks = { agent: string | null; model: string | null; variant: string | null };

/** What the server's session record names: its agent, and its model (`provider/model`) and effort. */
export type SessionRecordChoice = { agent: string | null; model: string | null; variant: string | null };

const EMPTY: Choices = { agents: [], models: [] };
const LOADING: ModelControlsReadiness = { isReady: false, isLoaded: false, isUnavailable: false };
const READY: ModelControlsReadiness = { isReady: true, isLoaded: true, isUnavailable: false };
const UNAVAILABLE: ModelControlsReadiness = { isReady: false, isLoaded: true, isUnavailable: true };

export type StorePicks = { agent: string | null; model: string | null; variant: string | null };

const UNKNOWN_MODEL_WAIT_MS = 10_000;

type Config = ReturnType<typeof useConfigStore.getState>;
const SESSION_DEFAULTS: StorePicks = { agent: null, model: null, variant: null };

/** The model, effort and agent the config store holds, as React's ModelControls shows them. */
export function storePicks(state = useConfigStore.getState()): StorePicks {
  const selection = state.currentVariantSelection;
  const variant = selection.override === null ? undefined : selection.override ?? state.currentVariant;
  return {
    agent: state.currentAgentName ?? null,
    model: state.currentProviderId && state.currentModelId ? `${state.currentProviderId}/${state.currentModelId}` : null,
    variant: variant ?? null,
  };
}

/** While the list loads, the store can still hold the chat shown before; a chat's own unsent pick is saved with the chat. */
function savedPicks(sessionId: string): StorePicks {
  const selections = useSelectionStore.getState();
  const model = selections.getSessionModelPick(sessionId) ?? selections.getSessionModelSelection(sessionId);
  if (!model) return storePicks();
  const agent = selections.getSessionAgentSelection(sessionId);
  const variant = agent ? selections.getAgentModelVariantForSession(sessionId, agent, model.providerId, model.modelId) : null;
  return { agent, model: `${model.providerId}/${model.modelId}`, variant: variant ?? null };
}

function scopedWorktreePicks(directory: string): StorePicks {
  const config = useConfigStore.getState();
  const picks = storePicks(config);
  if (config.activeDirectoryKey !== directory || !config.providersLoaded || picks.model === null) return SESSION_DEFAULTS;
  if (config.agentsLoaded) return picks;
  const variants = listModelVariantIds(config.getCurrentModel()?.variants);
  return { ...picks, agent: null, variant: picks.variant && variants.includes(picks.variant) ? picks.variant : null };
}

export async function hydrateDraftDefaults(directory: string, ownsTarget: () => boolean): Promise<boolean> {
  const isReady = () => {
    const config = useConfigStore.getState();
    return ownsTarget() && config.activeDirectoryKey === directory &&
      config.providersLoaded && config.agentsLoaded && config.settingsDefaultsLoaded;
  };
  if (!isReady()) return false;
  const sameRuntime = captureRuntimeInstance();
  const config = await opencodeClient.getConfig(directory).catch(() => undefined);
  if (!config || !sameRuntime() || !isReady()) return false;
  useConfigStore.getState().applyOpenCodeConfigDefaults(directory, "nshComposerDraft", config);
  return true;
}

export function explicitDraftPicks(): ComposerPicks {
  const config = useConfigStore.getState();
  const shown = storePicks(config);
  const manualModel = config.selectionSource === "manual" || config.currentVariantSelection.override !== undefined;
  return {
    agent: config.agentSelectionSource === "manual" ? shown.agent : null,
    model: manualModel ? shown.model : null,
    variant: manualModel ? shown.variant : null,
  };
}

/** A deferred send can use the target's picks while it still owns that composer. Otherwise the
 *  session keeps the defaults OpenCode resolves at creation in the new directory. */
export async function pendingWorktreePicks(directory: string, ownsTarget: () => boolean): Promise<StorePicks> {
  if (!ownsTarget()) return SESSION_DEFAULTS;
  const config = useConfigStore.getState();
  const active = config.activeDirectoryKey === directory;
  await Promise.all([
    active && config.providersLoaded ? undefined : config.loadProviders({ directory }),
    active && config.agentsLoaded ? undefined : config.loadAgents({ directory }),
  ]);
  const loaded = useConfigStore.getState();
  if (ownsTarget() && loaded.activeDirectoryKey === directory && loaded.agentsLoaded &&
      !await hydrateDraftDefaults(directory, ownsTarget)) {
    return ownsTarget() && useConfigStore.getState().activeDirectoryKey === directory ? explicitDraftPicks() : SESSION_DEFAULTS;
  }
  return ownsTarget() ? scopedWorktreePicks(directory) : SESSION_DEFAULTS;
}

/**
 * The composer's agent, model and effort for one directory and scope (a session, or the new-session
 * draft, whose scope starts with `draft:`).
 *
 * The config store is the only source, as in React's main composer (the app boots it as React's
 * does): `ModelControls` gets no selection and reads the store's current model, effort and agent,
 * which the store resolves itself once providers and agents load (its default agent and model
 * rules), and shows the loading label until then, as React's does; a prompt goes out with them. A session's prompt sends them only when a model, effort or
 * agent was picked for it since its last send (returning to the original model counts as a pick);
 * otherwise it sends none and the session keeps its own model, as React's submit keeps the server's
 * model (keepSessionModel) without an unsent pick. The draft always sends the shown selection.
 *
 * `Data.choices(directory)` only fills the `@` agent completions until the store has its agents.
 */
// Picks made outside a footer's own controls (a shortcut cycling the model or the effort) still go
// out with the next prompt: each composer counts them as its own for the session they name.
const outsidePickListeners = new Set<(sessionId: string) => void>();

/** A model or effort pick for `sessionId` made outside the composer footer. */
export function markOutsideComposerPick(sessionId: string | null): void {
  if (sessionId) for (const listener of outsidePickListeners) listener(sessionId);
}

export function createComposerChoices(
  directory: () => string,
  scope: () => string,
  sessionRecord: () => SessionRecordChoice | null,
  latestReply: () => SessionRecordChoice | null,
  completedWorktree: () => string | null,
) {
  const choices = signal<Choices>(EMPTY);
  const readiness = signal<ModelControlsReadiness>(LOADING);
  let loadedFor: string | null = null;
  let seq = 0;
  const storeReady = select(useConfigStore, (state) => state.providersLoaded && state.agentsLoaded);
  const modelMissing = select(useConfigStore, (state) => selectIsModelMissingFromCatalog(state, undefined, state.currentProviderId, state.currentModelId));
  const storeAgents = select(useConfigStore, (state) => state.agents);
  const contextHydrated = select(useContextStore, (state) => state.hasHydrated);
  const storeProviders = select(useConfigStore, (state) => state.providers);
  followModelEffort(() => {
    const current = scope();
    return current && !current.startsWith("draft:") ? current : null;
  });

  effect(() => {
    const dir = directory();
    if (dir === loadedFor) return;
    loadedFor = dir;
    const mine = ++seq;
    readiness.set(LOADING);
    void Data.choices(dir || null)
      .then((next) => {
        if (mine !== seq) return;
        choices.set(next);
        readiness.set(READY);
      })
      .catch(() => {
        if (mine === seq) readiness.set(UNAVAILABLE);
      });
  });

  // Loaded, the store is ModelControls' own state, as in React's main composer, and a pick is
  // recorded for the shown session as React's ModelControls records it (tryApplyModelSelection,
  // commitVariantSelectionForModel, pickSessionModel), so switching agents restores each agent's
  // model in this session.
  // Picks per session: a revision per pick, and the revision its last successful send carried.
  const pickRevisions = new Map<string, number>();
  const sentRevisions = new Map<string, number>();
  const markPick = (sessionId: string | null) => {
    if (sessionId) pickRevisions.set(sessionId, (pickRevisions.get(sessionId) ?? 0) + 1);
  };
  outsidePickListeners.add(markPick);
  cleanup(() => outsidePickListeners.delete(markPick));
  const settlements = new Map<string, () => void>();
  const hasUnsentPick = (sessionId: string) => (pickRevisions.get(sessionId) ?? 0) > (sentRevisions.get(sessionId) ?? 0);

  const controls = (currentSessionId: () => string | null) => ({
    // React's useModelMissingFromCatalog: the warning mark and the "isn't available anymore" notice.
    get modelUnavailable() { return modelMissing() ? "missing" : null; },
    onSelectAgent: (agentName) => {
      const sessionId = currentSessionId();
      markPick(sessionId);
      const config = useConfigStore.getState();
      if (sessionId && isSeeded(sessionId)) config.setModel(config.currentModelId);
      config.setAgent(agentName, sessionId && isModelUnknown() ? { keepModel: true } : { pick: true });
      if (sessionId) {
        const selections = useSelectionStore.getState();
        selections.saveSessionAgentSelection(sessionId, agentName);
        selections.pickSessionAgent(sessionId, agentName);
      }
    },
    onSelectModel: (providerId, modelId, options) => {
      const sessionId = currentSessionId();
      markPick(sessionId);
      const config = useConfigStore.getState();
      const agentName = options.agentName ?? config.currentAgentName;
      const selections = useSelectionStore.getState();
      if (config.currentProviderId !== providerId || config.currentModelId !== modelId) {
        config.setProvider(providerId);
        config.setModel(modelId);
        if (sessionId) {
          selections.saveSessionModelSelection(sessionId, providerId, modelId);
          if (agentName) selections.saveAgentModelForSession(sessionId, agentName, providerId, modelId);
        }
      } else if (!sessionId && config.selectionSource === "auto") {
        config.setModel(modelId);
      }
      if (options.applyVariant) commitEffort(sessionId, providerId, modelId, options.variant ?? null, agentName);
      if (sessionId) selections.pickSessionModel(sessionId, providerId, modelId);
    },
    onSelectVariant: (variant) => {
      const sessionId = currentSessionId();
      markPick(sessionId);
      const { currentProviderId: providerId, currentModelId: modelId } = useConfigStore.getState();
      if (!providerId || !modelId) return;
      commitEffort(sessionId, providerId, modelId, variant ?? null);
      if (sessionId) useSelectionStore.getState().pickSessionModel(sessionId, providerId, modelId);
    },
  } satisfies Pick<ModelControlsProps, "modelUnavailable" | "onSelectAgent" | "onSelectModel" | "onSelectVariant">);

  const applyModel = (sessionId: string, providerId: string, modelId: string, agentName?: string | null): boolean => {
    const config = useConfigStore.getState();
    const known = isAutoModel(providerId, modelId)
      ? selectAutoReady(useRoutingStore.getState())
      : config.providers.some((provider) => provider.id === providerId && provider.models.some((model) => model.id === modelId));
    if (!known) return false;
    if (config.currentProviderId === providerId && config.currentModelId === modelId) {
      if (isSeeded(sessionId)) config.setModel(modelId);
      return true;
    }
    config.setProvider(providerId);
    config.setModel(modelId);
    const selections = useSelectionStore.getState();
    selections.saveSessionModelSelection(sessionId, providerId, modelId);
    if (agentName) selections.saveAgentModelForSession(sessionId, agentName, providerId, modelId);
    return true;
  };
  const showAgent = (agentName: string, keepModel = true) => {
    const config = useConfigStore.getState();
    if (config.currentAgentName !== agentName && config.agents.some((item) => item.name === agentName)) config.setAgent(agentName, { keepModel });
  };

  const autoReady = select(useRoutingStore, selectAutoReady);
  const chatSelection = select(useSelectionStore, (state) => {
    const current = scope();
    return {
      saved: state.getSessionModelSelection(current), pick: state.getSessionModelPick(current), agent: state.getSessionAgentPick(current),
      savedAgent: state.getSessionAgentSelection(current), followed: state.sessionFollowedModels.get(current),
    };
  }, shallow);
  const isMainChat = select(useSessionUIStore, (state) => state.currentSessionId === scope());
  type ExpectedChoice = StorePicks | "unknown" | "default";
  const expectedChoice = (): ExpectedChoice => {
    const current = scope();
    if (!current || current.startsWith("draft:")) return "default";
    const { saved, pick, agent: pickedAgent, savedAgent: agentBefore, followed } = chatSelection();
    const record = sessionRecord();
    const reply = latestReply();
    const agent = pickedAgent ?? record?.agent?.trim() ?? agentBefore;
    if (saved && isAutoModel(saved.providerId, saved.modelId)) return autoReady() ? { ...savedPicks(current), agent } : "unknown";
    if (pick && untracked(() => hasUnsentPick(current))) return { ...savedPicks(current), agent };
    const savedChoice = saved ? { ...savedPicks(current), agent } : null;
    if (record === null) return savedChoice && isSessionBeingCreated(current) ? savedChoice : "unknown";
    const variant = record.variant?.trim() || null;
    const switched = record.model !== null && followed !== undefined && followed !== `${record.model}#${variant ?? ""}`;
    if (pick && !switched) return { ...savedPicks(current), agent };
    if (record.model) return { agent, model: record.model, variant };
    if (savedChoice) return reply?.model && reply.model !== savedChoice.model ? "unknown" : savedChoice;
    return reply?.model ? { ...reply, agent: agent ?? reply.agent } : "default";
  };

  const shownSelection = select(useConfigStore, (state) => {
    const { model, agent } = storePicks(state);
    return { model, agent, defaults: state.settingsDefaultsLoaded, directory: state.activeDirectoryKey };
  }, shallow);
  let expectedFor: string | null = null;
  let seededFor: string | null = null;
  let gapFor: string | null = null;
  const clearModel = () => useConfigStore.setState({
    currentProviderId: "", currentModelId: "", currentVariant: undefined, currentVariantSelection: { override: undefined, inherited: undefined }, selectionSource: "auto",
  });
  const applyConfiguredDefault = (config: Config) => {
    if (!config.settingsDefaultsLoaded || config.selectionSource !== "auto" || config.agentSelectionSource !== "auto"
      || config.currentVariantSelection.override !== undefined) return;
    const defaults = getProjectDefaultsForConfigDirectory(fromDirectoryKey(config.activeDirectoryKey));
    const model = splitModel(defaults.projectDefaultModel ?? config.settingsDefaultModel ?? null);
    if (!model || (isAutoModel(model.providerID, model.modelID) && !untracked(autoReady))) return;
    config.applyDefaultModelAgentSelection(defaults);
  };
  let filling = false;
  const fillWithDefault = () => {
    if (filling) return;
    filling = true;
    const { currentAgentName, agentSelectionSource } = useConfigStore.getState();
    useConfigStore.getState().applyDefaultModelAgentSelection();
    if (currentAgentName) useConfigStore.setState({ currentAgentName, agentSelectionSource });
    filling = false;
  };
  const waitedTooLong = signal<string | null>(null);
  effect(() => {
    const current = scope();
    if (!current || current.startsWith("draft:") || storeReady()) return;
    const timer = setTimeout(() => waitedTooLong.set(current), UNKNOWN_MODEL_WAIT_MS);
    return () => {
      clearTimeout(timer);
      waitedTooLong.set(null);
    };
  });
  effect(() => {
    const current = scope();
    const shown = shownSelection();
    const choice = expectedChoice();
    const gaveUp = waitedTooLong() === current;
    const expected = choice === "unknown" && (gaveUp || storeReady()) ? "default" : choice;
    const isDraft = current.startsWith("draft:");
    const moved = expectedFor !== current;
    if (!current || (!isDraft && !isMainChat())) return;
    if (storeReady()) {
      if (!isDraft && gapFor === current && shown.model === null) untracked(fillWithDefault);
      return;
    }
    expectedFor = current;
    gapFor = current;
    untracked(() => {
      const config = useConfigStore.getState();
      if (isDraft) {
        if (shown.model === null) applyConfiguredDefault(config);
        return;
      }
      if (!moved && hasUnsentPick(current) && config.selectionSource === "manual") return;
      if (expected === "default") {
        if (moved && shown.model !== null) clearModel();
        else if (shown.model === null && gaveUp) fillWithDefault();
        else if (shown.model === null) applyConfiguredDefault(config);
        return;
      }
      if (expected === "unknown") {
        if (shown.model !== null) clearModel();
        return;
      }
      const slash = expected.model?.indexOf("/") ?? -1;
      if (!expected.model || slash <= 0) return;
      const providerId = expected.model.slice(0, slash);
      const modelId = expected.model.slice(slash + 1);
      const listed = !config.providersLoaded || isAutoModel(providerId, modelId)
        || config.providers.some((provider) => provider.id === providerId && provider.models.some((model) => model.id === modelId));
      if (!listed) return;
      const agent = expected.agent && (!config.agentsLoaded || config.agents.some((item) => item.name === expected.agent)) ? expected.agent : shown.agent;
      if (shown.model === expected.model && shown.agent === agent) return;
      seededFor = current;
      useConfigStore.setState({
        currentProviderId: providerId, currentModelId: modelId, currentAgentName: agent ?? undefined, currentVariant: expected.variant ?? undefined,
        currentVariantSelection: { override: undefined, inherited: expected.variant ?? undefined }, selectionSource: "auto",
      });
    });
  });
  const isModelUnknown = () => untracked(() => !storeReady() && isMainChat() && expectedChoice() === "unknown");
  const isSeeded = (sessionId: string) => seededFor === sessionId && useConfigStore.getState().selectionSource === "auto";

  // When the composer's session changes, its own recorded selection comes back into the footer, as
  let restoredFor: string | null = null;
  effect(() => {
    const current = scope();
    const choice = sessionRecord()?.model ?? latestReply()?.model;
    storeProviders();
    storeAgents();
    autoReady();
    if (!storeReady() || current === restoredFor) return;
    if (!current || current.startsWith("draft:")) {
      restoredFor = current;
      return;
    }
    untracked(() => {
      const selections = useSelectionStore.getState();
      const agentName = selections.getSessionAgentSelection(current);
      const saved = (agentName ? selections.getAgentModelForSession(current, agentName) : null) ?? selections.getSessionModelSelection(current);
      if (agentName) showAgent(agentName, saved !== null);
      if (saved && !isStaleAutoSelection(saved.providerId, saved.modelId)) {
        if (applyModel(current, saved.providerId, saved.modelId, agentName)) restoredFor = current;
        return;
      }
      if (agentName) {
        restoredFor = current;
        return;
      }
      if (choice || sessionRecord() === null) return;
      restoredFor = current;
      const config = useConfigStore.getState();
      if (config.agents.some((item) => item.name === config.currentAgentName)) return;
      const fallback = config.agents.find((item) => item.name === "build") ?? config.agents.find((item) => item.mode === "primary") ?? config.agents[0];
      if (!fallback) return;
      selections.saveSessionAgentSelection(current, fallback.name);
      config.setAgent(fallback.name);
      if (fallback.model?.providerID && fallback.model.id) applyModel(current, fallback.model.providerID, fallback.model.id, fallback.name);
    });
  });

  const savedAgent = select(useSelectionStore, (state) => state.getSessionAgentSelection(scope()));
  effect(() => {
    const agentName = savedAgent();
    storeAgents();
    if (!storeReady() || !agentName || scope().startsWith("draft:")) return;
    untracked(() => showAgent(agentName, isAutoModel(useConfigStore.getState().currentProviderId, useConfigStore.getState().currentModelId)));
  });

  // The session record's agent and model come into the footer as React's ModelControls follows
  // them (selectSessionRecordAgent, extractSessionRecordModelChoice, readSessionRecordModel): the
  // agent once per record change, the model unless a manual pick of this session outranks it.
  effect(() => {
    const current = scope();
    const agentName = sessionRecord()?.agent?.trim();
    if (!contextHydrated() || !current || current.startsWith("draft:") || !agentName) return;
    untracked(() => {
      if (!useSelectionStore.getState().followSessionAgent(current, agentName)) return;
      const config = useConfigStore.getState();
      if (config.currentAgentName !== agentName) config.setAgent(agentName, { keepModel: true });
    });
  });
  let followedChoice: string | null = null;
  effect(() => {
    const current = scope();
    const record = sessionRecord();
    const reply = latestReply();
    storeProviders();
    autoReady();
    if (!storeReady()) return;
    if (!current || current.startsWith("draft:")) {
      followedChoice = null;
      return;
    }
    const fromRecord = Boolean(record?.model);
    const candidate = fromRecord
      ? { agent: null, model: record?.model ?? null, variant: record?.variant?.trim() || null }
      : reply && { ...reply, agent: record?.agent?.trim() ? null : reply.agent };
    const slash = candidate?.model?.indexOf("/") ?? -1;
    if (!candidate?.model || slash <= 0) return;
    const providerId = candidate.model.slice(0, slash);
    const modelId = candidate.model.slice(slash + 1);
    const key = [current, fromRecord ? "record" : "reply", candidate.agent ?? record?.agent ?? "", providerId, modelId, candidate.variant ?? ""].join("|");
    if (followedChoice === key) return;
    untracked(() => {
      const config = useConfigStore.getState();
      const model = config.providers.find((provider) => provider.id === providerId)?.models.find((item) => item.id === modelId);
      if (!model) return;
      followedChoice = key;
      const selections = useSelectionStore.getState();
      const recordKey = fromRecord ? `${providerId}/${modelId}#${candidate.variant ?? ""}` : null;
      const switched = recordKey !== null && selections.isSessionModelSwitched(current, recordKey);
      const pick = selections.getSessionModelPick(current);
      const follow = () => {
        if (!recordKey) return;
        if (switched && pick) selections.captureSessionModelPickSettlement(current, pick.providerId, pick.modelId)();
        selections.markSessionModelFollowed(current, recordKey);
      };
      const saved = selections.getSessionModelSelection(current);
      if (saved && isStaleAutoSelection(saved.providerId, saved.modelId)) {
        config.dropStaleAutoSelection();
      } else if (saved && isAutoModel(saved.providerId, saved.modelId)) {
        if (!applyModel(current, saved.providerId, saved.modelId, candidate.agent ?? config.currentAgentName)) {
          followedChoice = null;
          return;
        }
        follow();
        return;
      }
      const outranksSaved = recordKey !== null && (switched || !pick);
      if (!outranksSaved && shouldPreserveManualModelOverride({
        selectionSource: config.selectionSource,
        savedSessionModel: saved,
        sessionModelPick: pick,
        candidate: { providerID: providerId, modelID: modelId },
      })) {
        if (saved && applyModel(current, saved.providerId, saved.modelId, candidate.agent ?? config.currentAgentName)) {
          const agentName = useConfigStore.getState().currentAgentName;
          const picked = agentName ? selections.getAgentModelVariantForSession(current, agentName, saved.providerId, saved.modelId) : undefined;
          commitEffort(current, saved.providerId, saved.modelId, picked === null || (picked && variantsOf(saved.providerId, saved.modelId).includes(picked)) ? picked : undefined, agentName);
        }
        follow();
        return;
      }
      const agentName = candidate.agent || config.currentAgentName || null;
      if (candidate.agent && config.currentAgentName !== candidate.agent) config.setAgent(candidate.agent);
      const after = useConfigStore.getState();
      if (after.currentProviderId !== providerId || after.currentModelId !== modelId) {
        after.setProvider(providerId);
        after.setModel(modelId);
      } else if (isSeeded(current)) after.setModel(modelId);
      const historical = candidate.variant && listModelVariantIds(model.variants).includes(candidate.variant) ? candidate.variant : undefined;
      const savedVariant = agentName ? selections.getAgentModelVariantForSession(current, agentName, providerId, modelId) : undefined;
      const variant = outranksSaved && historical ? historical : savedVariant !== undefined ? savedVariant : historical;
      commitEffort(current, providerId, modelId, variant, agentName);
      if (candidate.agent) selections.saveSessionAgentSelection(current, candidate.agent);
      selections.saveSessionModelSelection(current, providerId, modelId);
      if (agentName) selections.saveAgentModelForSession(current, agentName, providerId, modelId);
      follow();
      restoredFor = current;
    });
  });

  effect(() => {
    const current = scope();
    const own = sessionRecord()?.model ?? latestReply()?.model;
    if (!storeReady() || !modelMissing() || !own || current.startsWith("draft:") || !isMainChat()) return;
    if (shownSelection().model !== own || chatSelection().pick) return;
    untracked(() => {
      followedChoice = null;
      fillWithDefault();
    });
  });

  const catalogDirectory = select(useConfigStore, (state) => (
    state.providersLoaded && state.agentsLoaded && state.settingsDefaultsLoaded ? state.activeDirectoryKey : null
  ));
  let defaulted: { key: string; failures: number; due: boolean } | null = null;
  const defaultsRetry = signal(0);
  let defaultsTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(defaultsTimer));
  effect(() => {
    const current = scope();
    const catalog = catalogDirectory();
    defaultsRetry();
    const hasOwnModel = () => {
      if (sessionRecord()?.model ?? latestReply()?.model) return true;
      const selections = useSelectionStore.getState();
      return Boolean(selections.getSessionModelSelection(current) ?? selections.getSessionModelPick(current)) || hasUnsentPick(current);
    };
    if (!catalog || catalog !== toConfigDirectoryKey(directory()) || !current || current.startsWith("draft:")) return;
    if (sessionRecord() === null || hasOwnModel()) return;
    const key = `${current}|${catalog}`;
    if (defaulted?.key !== key) {
      clearTimeout(defaultsTimer);
      defaulted = { key, failures: 0, due: true };
    }
    const run = defaulted;
    if (!run.due) return;
    run.due = false;
    const owns = () => untracked(() => scope() === current && !hasOwnModel());
    void hydrateDraftDefaults(catalog, owns).then((applied) => {
      if (!owns()) return;
      if (applied) {
        const agentName = useSelectionStore.getState().getSessionAgentSelection(current) ?? untracked(sessionRecord)?.agent?.trim();
        const config = useConfigStore.getState();
        if (agentName) showAgent(agentName, isAutoModel(config.currentProviderId, config.currentModelId));
      } else if (defaulted === run && run.failures < 3) {
        run.failures += 1;
        defaultsTimer = setTimeout(() => {
          run.due = true;
          defaultsRetry.update((count) => count + 1);
        }, 2_000);
      }
    });
  });

  /** What a prompt to `sessionId` (`null`: the draft's start) goes out with, and the pick revision it carries. */
  const picks = (sessionId: string | null): ComposerPicks & { revision: number } => {
    const revision = sessionId ? pickRevisions.get(sessionId) ?? 0 : 0;
    if (!sessionId) return { ...storePicks(), revision };
    if (!hasUnsentPick(sessionId)) return { agent: null, model: null, variant: null, revision };
    if (isModelUnknown() && !useSelectionStore.getState().getSessionModelPick(sessionId)) {
      const selection = useSelectionStore.getState();
      const saved = selection.getSessionAgentSelection(sessionId);
      const chosen = selection.getSessionAgentPick(sessionId) ?? (saved === useConfigStore.getState().currentAgentName ? saved : null);
      return { agent: chosen, model: null, variant: null, revision };
    }
    // Exactly what the footer resolved: the store holds the shown session's selection (restored on
    // the switch above, then resolved by the store's own rules on an agent or model pick), and a
    // prompt only ever goes to the shown session.
    const shown = storeReady() || (expectedFor === sessionId && storePicks().model !== null) ? storePicks() : savedPicks(sessionId);
    const slash = shown.model?.indexOf("/") ?? -1;
    if (shown.model && slash > 0) {
      settlements.set(`${sessionId}\n${revision}`, useSelectionStore.getState().captureSessionSelectionSentSettlement(
        sessionId, shown.model.slice(0, slash), shown.model.slice(slash + 1), shown.agent ?? undefined, shown.variant,
      ));
    }
    return { ...shown, revision };
  };

  /** A prompt carrying `revision` reached the server: picks up to it are sent, and the session
   *  record's follow counts the sent selection as followed, as React's send settles it. */
  const sent = (sessionId: string, revision: number) => {
    sentRevisions.set(sessionId, Math.max(sentRevisions.get(sessionId) ?? 0, revision));
    const key = `${sessionId}\n${revision}`;
    settlements.get(key)?.();
    settlements.delete(key);
  };

  /** The agents `@` completes: the store's once loaded, the stopgap's before. */
  const agents = (): { name: string; description?: string }[] => storeReady()
    ? storeAgents().filter((item) => !item.hidden).map((item) => ({ name: item.name, description: item.description ?? undefined }))
    : choices().agents.map((item) => ({ name: item.name, description: item.description ?? undefined }));

  const modelPicked = select(useConfigStore, (state) => storePicks(state).model !== null);
  const providersLoaded = select(useConfigStore, (state) => state.providersLoaded);
  const catalogLoaded = select(useConfigStore, (state) => state.providersLoaded && state.agentsLoaded);
  const activeCatalogDirectory = select(useConfigStore, (state) => state.activeDirectoryKey);
  const agentsLoaded = select(useConfigStore, (state) => state.agentsLoaded);
  const failedWorktreeAgents = signal<string | null>(null);
  effect(() => {
    const target = completedWorktree();
    failedWorktreeAgents.set(null);
    if (!target || activeCatalogDirectory() !== target || agentsLoaded()) return;
    const sameRuntime = captureRuntimeInstance();
    let current = true;
    // Join activation's agent load if it is still running. A failed load leaves agentsLoaded false.
    void Promise.resolve()
      .then(() => current && sameRuntime() ? useConfigStore.getState().loadAgents({ directory: target }) : true)
      .catch(() => false)
      .then((loaded) => {
        if (!loaded && current && sameRuntime()) failedWorktreeAgents.set(target);
      });
    return () => { current = false; };
  });
  const worktreeCatalog = (target: string) => {
    if (activeCatalogDirectory() !== target || !providersLoaded() || !modelPicked()) return "waiting";
    if (agentsLoaded()) return "ready";
    return failedWorktreeAgents() === target ? "model-only" : "waiting";
  };
  const worktreePicks = (target: string) => worktreeCatalog(target) === "waiting" ? SESSION_DEFAULTS : scopedWorktreePicks(target);

  return { choices, readiness, controls, shown: () => storePicks(), picks, sent, agents, modelPicked, catalogLoaded, worktreeCatalog, worktreePicks };
}

export type ComposerChoices = ReturnType<typeof createComposerChoices>;
