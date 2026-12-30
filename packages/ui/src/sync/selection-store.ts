
import { create } from "zustand"
import { persist, type StorageValue } from "zustand/middleware"
import { z } from "zod"
import { createDeferredSafeJSONStorage } from "@/stores/utils/safeStorage"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { isAutoModel } from "@/lib/routing/autoModel"

type ModelSelection = { providerId: string; modelId: string }
type LastUsedProvider = { providerID: string; modelID: string }
type VariantSelections = Map<string, Map<string, Map<string, string | null>>>
const variantEntriesSchema = z.array(z.tuple([
  z.string(), z.array(z.tuple([
    z.string(), z.array(z.tuple([z.string(), z.string().nullable()])),
  ])),
]))
const modelSelectionSchema = z.object({ providerId: z.string(), modelId: z.string() })
const draftSelectionSchema = z.object({
  providerId: z.string(),
  modelId: z.string(),
  modelPicked: z.boolean(),
  agent: z.string().optional(),
  agentPicked: z.boolean(),
  variant: z.string().nullable().optional(),
  inheritedVariant: z.string().nullable().optional(),
})
type DraftSelection = z.infer<typeof draftSelectionSchema>
const persistedSelectionSchema = z.object({
  draftSelections: z.array(z.tuple([z.string(), draftSelectionSchema])).optional().catch(undefined),
  sessionModelSelections: z.array(z.tuple([z.string(), modelSelectionSchema])).optional().catch(undefined),
  sessionPickedModels: z.array(z.tuple([z.string(), modelSelectionSchema])).optional().catch(undefined),
  sessionAgentSelections: z.array(z.tuple([z.string(), z.string()])).optional().catch(undefined),
  sessionPickedAgents: z.array(z.tuple([z.string(), z.string()])).optional().catch(undefined),
  sessionFollowedAgents: z.array(z.tuple([z.string(), z.string()])).optional().catch(undefined),
  sessionFollowedModels: z.array(z.tuple([z.string(), z.string()])).optional().catch(undefined),
  sessionAgentModelSelections: z.array(z.tuple([
    z.string(), z.array(z.tuple([z.string(), modelSelectionSchema])),
  ])).optional().catch(undefined),
  agentModelVariantSelections: variantEntriesSchema.optional().catch(undefined),
  lastUsedProvider: z.object({ providerID: z.string(), modelID: z.string() }).nullable().optional().catch(undefined),
})

const storedSelectionEnvelopeSchema = z.object({
  state: z.object({
    sessionPickedModels: z.array(z.tuple([z.string(), modelSelectionSchema])).optional().catch(undefined),
  }).optional(),
})

type PersistedSelectionState = {
  draftSelections: [string, DraftSelection][]
  sessionModelSelections: [string, ModelSelection][]
  sessionPickedModels: [string, ModelSelection][]
  sessionAgentSelections: [string, string][]
  sessionPickedAgents: [string, string][]
  sessionFollowedAgents: [string, string][]
  sessionFollowedModels: [string, string][]
  sessionAgentModelSelections: [string, [string, ModelSelection][]][]
  agentModelVariantSelections: [string, [string, [string, string | null][]][]][]
  lastUsedProvider: LastUsedProvider | null
}

type SelectionState = {
  draftSelections: Map<string, DraftSelection>
  sessionModelSelections: Map<string, ModelSelection>
  sessionPickedModels: Map<string, ModelSelection>
  sessionAgentSelections: Map<string, string>
  sessionPickedAgents: Map<string, string>
  sessionFollowedAgents: Map<string, string>
  sessionFollowedModels: Map<string, string>
  sessionQueuedModels: Map<string, string>
  sessionFollowedAgentRevisions: Map<string, number>
  sessionFollowedModelRevisions: Map<string, number>
  sessionAgentModelSelections: Map<string, Map<string, ModelSelection>>
  agentModelVariantSelections: VariantSelections
  lastUsedProvider: LastUsedProvider | null

  saveDraftSelection: (workDraftId: string, selection: DraftSelection | null) => void
  getDraftSelection: (workDraftId: string) => DraftSelection | null
  saveSessionModelSelection: (sessionId: string, providerId: string, modelId: string) => void
  getSessionModelSelection: (sessionId: string) => { providerId: string; modelId: string } | null
  pickSessionModel: (sessionId: string, providerId: string, modelId: string) => void
  getSessionModelPick: (sessionId: string) => ModelSelection | null
  captureSessionModelPickSettlement: (sessionId: string, providerId: string, modelId: string, runtimeKey?: string) => () => void
  saveSessionAgentSelection: (sessionId: string, agentName: string) => void
  getSessionAgentSelection: (sessionId: string) => string | null
  pickSessionAgent: (sessionId: string, agent: string) => void
  getSessionAgentPick: (sessionId: string) => string | null
  settleSessionAgentPick: (sessionId: string, agent: string) => void
  followSessionAgent: (sessionId: string, agent: string) => boolean
  isSessionModelSwitched: (sessionId: string, model: string) => boolean
  markSessionModelFollowed: (sessionId: string, model: string) => void
  markSessionModelQueued: (sessionId: string, model: string) => void
  captureSessionSelectionSentSettlement: (sessionId: string, providerId: string, modelId: string, agent?: string, variant?: string | null, keep?: { model: boolean; agent: boolean }) => () => void
  saveAgentModelForSession: (sessionId: string, agentName: string, providerId: string, modelId: string) => void
  getAgentModelForSession: (sessionId: string, agentName: string) => { providerId: string; modelId: string } | null
  clearSessionSelections: (sessionId: string) => void
  saveAgentModelVariantForSession: (sessionId: string, agentName: string, providerId: string, modelId: string, variant: string | null | undefined) => void
  getAgentModelVariantForSession: (sessionId: string, agentName: string, providerId: string, modelId: string) => string | null | undefined
}

const MAX_PERSISTED_SESSIONS = 150
let followedRevision = 0
const variantSessionKey = (sessionId: string) => JSON.stringify([getRuntimeKey(), sessionId])
let flushedPickedModels = new Map<string, ModelSelection>()
const clearedPickedModelKeys = new Set<string>()

const readStoredPickedModels = (stored: string | null): Map<string, ModelSelection> | null => {
  if (!stored) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch {
    return null
  }
  const envelope = storedSelectionEnvelopeSchema.safeParse(parsed)
  if (!envelope.success || !envelope.data.state?.sessionPickedModels) return null
  return new Map(envelope.data.state.sessionPickedModels)
}

const mergePickedModelsWithStored = (
  pending: StorageValue<PersistedSelectionState>,
  stored: string | null,
): StorageValue<PersistedSelectionState> => {
  const ours = new Map(pending.state.sessionPickedModels)
  const previous = flushedPickedModels
  flushedPickedModels = ours
  const cleared = [...clearedPickedModelKeys]
  clearedPickedModelKeys.clear()
  const storedPicks = readStoredPickedModels(stored)
  if (!storedPicks) return pending
  const merged = new Map(storedPicks)
  for (const key of cleared) {
    if (!ours.has(key)) merged.delete(key)
  }
  for (const key of new Set([...previous.keys(), ...ours.keys()])) {
    const current = ours.get(key)
    if (current === previous.get(key)) continue
    merged.delete(key)
    if (current) merged.set(key, current)
  }
  return {
    ...pending,
    state: {
      ...pending.state,
      sessionPickedModels: Array.from(merged.entries()).slice(-MAX_PERSISTED_SESSIONS),
    },
  }
}

export const useSelectionStore = create<SelectionState>()(
  persist<SelectionState, [], [], PersistedSelectionState>(
    (set, get) => ({
      draftSelections: new Map(),
      sessionModelSelections: new Map(),
      sessionPickedModels: new Map(),
      sessionAgentSelections: new Map(),
      sessionPickedAgents: new Map(),
      sessionFollowedAgents: new Map(),
      sessionFollowedModels: new Map(),
      sessionQueuedModels: new Map(),
      sessionFollowedAgentRevisions: new Map(),
      sessionFollowedModelRevisions: new Map(),
      sessionAgentModelSelections: new Map(),
      agentModelVariantSelections: new Map(),
      lastUsedProvider: null,

      saveDraftSelection: (workDraftId, selection) => set((state) => {
        const key = variantSessionKey(workDraftId)
        if (!selection && !state.draftSelections.has(key)) return state
        const draftSelections = new Map(state.draftSelections)
        draftSelections.delete(key)
        if (selection) draftSelections.set(key, selection)
        return { draftSelections }
      }),

      getDraftSelection: (workDraftId) => get().draftSelections.get(variantSessionKey(workDraftId)) ?? null,

      saveSessionModelSelection: (sessionId, providerId, modelId) =>
        set((s) => {
          const map = new Map(s.sessionModelSelections)
          map.delete(sessionId)
          map.set(sessionId, { providerId, modelId })
          return { sessionModelSelections: map, lastUsedProvider: { providerID: providerId, modelID: modelId } }
        }),

      getSessionModelSelection: (sessionId) => get().sessionModelSelections.get(sessionId) ?? null,

      pickSessionModel: (sessionId, providerId, modelId) => set((state) => {
        const sessionPickedModels = new Map(state.sessionPickedModels)
        const key = variantSessionKey(sessionId)
        clearedPickedModelKeys.delete(key)
        sessionPickedModels.delete(key)
        sessionPickedModels.set(key, { providerId, modelId })
        return { sessionPickedModels }
      }),

      getSessionModelPick: (sessionId) => get().sessionPickedModels.get(variantSessionKey(sessionId)) ?? null,

      captureSessionModelPickSettlement: (sessionId, providerId, modelId, runtimeKey = getRuntimeKey()) => {
        const key = JSON.stringify([runtimeKey, sessionId])
        const pick = get().sessionPickedModels.get(key)
        return () => set((state) => {
          if (!pick || pick.providerId !== providerId || pick.modelId !== modelId
            || state.sessionPickedModels.get(key) !== pick) return state
          const sessionPickedModels = new Map(state.sessionPickedModels)
          sessionPickedModels.delete(key)
          clearedPickedModelKeys.add(key)
          return { sessionPickedModels }
        })
      },

      saveSessionAgentSelection: (sessionId, agentName) =>
        set((s) => {
          if (s.sessionAgentSelections.get(sessionId) === agentName) return s
          const picked = s.sessionPickedAgents.get(sessionId)
          if (picked !== undefined && picked !== agentName) return s
          const map = new Map(s.sessionAgentSelections)
          map.delete(sessionId)
          map.set(sessionId, agentName)
          return { sessionAgentSelections: map }
        }),

      getSessionAgentSelection: (sessionId) => get().sessionAgentSelections.get(sessionId) ?? null,

      pickSessionAgent: (sessionId, agent) =>
        set((s) => {
          const unsent = s.sessionFollowedAgents.get(sessionId) === agent ? undefined : agent
          if (s.sessionPickedAgents.get(sessionId) === unsent && s.sessionAgentSelections.get(sessionId) === agent) return s
          const picked = new Map(s.sessionPickedAgents)
          picked.delete(sessionId)
          if (unsent) picked.set(sessionId, unsent)
          const selections = new Map(s.sessionAgentSelections)
          selections.delete(sessionId)
          selections.set(sessionId, agent)
          return { sessionPickedAgents: picked, sessionAgentSelections: selections }
        }),

      getSessionAgentPick: (sessionId) => get().sessionPickedAgents.get(sessionId) ?? null,

      settleSessionAgentPick: (sessionId, agent) =>
        set((s) => {
          if (s.sessionPickedAgents.get(sessionId) !== agent) return s
          const picked = new Map(s.sessionPickedAgents)
          picked.delete(sessionId)
          return { sessionPickedAgents: picked }
        }),

      followSessionAgent: (sessionId, agent) => {
        const state = get()
        if (state.sessionFollowedAgents.get(sessionId) === agent) return false
        const pick = state.sessionPickedAgents.get(sessionId)
        const unsentPick = pick !== undefined && pick !== agent
        set((s) => {
          const followed = new Map(s.sessionFollowedAgents)
          followed.delete(sessionId)
          followed.set(sessionId, agent)
          const revisions = new Map(s.sessionFollowedAgentRevisions)
          revisions.set(sessionId, ++followedRevision)
          if (unsentPick) return { sessionFollowedAgents: followed, sessionFollowedAgentRevisions: revisions }
          const selections = new Map(s.sessionAgentSelections)
          selections.delete(sessionId)
          selections.set(sessionId, agent)
          const picked = new Map(s.sessionPickedAgents)
          picked.delete(sessionId)
          return { sessionFollowedAgents: followed, sessionFollowedAgentRevisions: revisions, sessionAgentSelections: selections, sessionPickedAgents: picked }
        })
        return !unsentPick
      },

      isSessionModelSwitched: (sessionId, model) => {
        const followed = get().sessionFollowedModels.get(sessionId)
        return followed !== undefined && followed !== model && get().sessionQueuedModels.get(sessionId) !== model
      },

      markSessionModelFollowed: (sessionId, model) => set((s) => {
        if (s.sessionFollowedModels.get(sessionId) === model) return s
        const followed = new Map(s.sessionFollowedModels)
        followed.delete(sessionId)
        followed.set(sessionId, model)
        const revisions = new Map(s.sessionFollowedModelRevisions)
        revisions.set(sessionId, ++followedRevision)
        if (s.sessionQueuedModels.get(sessionId) !== model) return { sessionFollowedModels: followed, sessionFollowedModelRevisions: revisions }
        const queued = new Map(s.sessionQueuedModels)
        queued.delete(sessionId)
        return { sessionFollowedModels: followed, sessionFollowedModelRevisions: revisions, sessionQueuedModels: queued }
      }),

      markSessionModelQueued: (sessionId, model) => set((s) => ({
        sessionQueuedModels: new Map(s.sessionQueuedModels).set(sessionId, model),
      })),

      captureSessionSelectionSentSettlement: (sessionId, providerId, modelId, agent, variant, keep) => {
        const modelRevision = get().sessionFollowedModelRevisions.get(sessionId)
        const agentRevision = get().sessionFollowedAgentRevisions.get(sessionId)
        return () => {
          if (!keep?.model && !isAutoModel(providerId, modelId) && get().sessionFollowedModelRevisions.get(sessionId) === modelRevision) {
            get().markSessionModelFollowed(sessionId, `${providerId}/${modelId}#${variant ?? ''}`)
          }
          if (agent && !keep?.agent && get().sessionFollowedAgentRevisions.get(sessionId) === agentRevision) {
            get().followSessionAgent(sessionId, agent)
          }
        }
      },

      saveAgentModelForSession: (sessionId, agentName, providerId, modelId) =>
        set((s) => {
          const existing = s.sessionAgentModelSelections.get(sessionId)?.get(agentName)
          if (existing?.providerId === providerId && existing?.modelId === modelId) return s
          const outer = new Map(s.sessionAgentModelSelections)
          const inner = new Map(outer.get(sessionId) ?? new Map())

          outer.delete(sessionId)
          inner.set(agentName, { providerId, modelId })
          outer.set(sessionId, inner)

          return { sessionAgentModelSelections: outer }
        }),

      getAgentModelForSession: (sessionId, agentName) =>
        get().sessionAgentModelSelections.get(sessionId)?.get(agentName) ?? null,

      clearSessionSelections: (sessionId) => set((state) => {
        const variantKey = variantSessionKey(sessionId)
        const hadVariant = state.agentModelVariantSelections.has(variantKey)
        if (!hadVariant && !state.sessionModelSelections.has(sessionId)
          && !state.sessionPickedModels.has(variantKey)
          && !state.sessionAgentSelections.has(sessionId)
          && !state.sessionPickedAgents.has(sessionId)
          && !state.sessionFollowedAgents.has(sessionId)
          && !state.sessionFollowedModels.has(sessionId)
          && !state.sessionQueuedModels.has(sessionId)
          && !state.sessionAgentModelSelections.has(sessionId)) return state
        const sessionModelSelections = new Map(state.sessionModelSelections)
        const sessionPickedModels = new Map(state.sessionPickedModels)
        const sessionAgentSelections = new Map(state.sessionAgentSelections)
        const sessionPickedAgents = new Map(state.sessionPickedAgents)
        const sessionFollowedAgents = new Map(state.sessionFollowedAgents)
        const sessionFollowedModels = new Map(state.sessionFollowedModels)
        const sessionQueuedModels = new Map(state.sessionQueuedModels)
        const sessionFollowedAgentRevisions = new Map(state.sessionFollowedAgentRevisions)
        const sessionFollowedModelRevisions = new Map(state.sessionFollowedModelRevisions)
        const sessionAgentModelSelections = new Map(state.sessionAgentModelSelections)
        const agentModelVariantSelections = new Map(state.agentModelVariantSelections)
        sessionModelSelections.delete(sessionId)
        sessionPickedModels.delete(variantKey)
        clearedPickedModelKeys.add(variantKey)
        sessionAgentSelections.delete(sessionId)
        sessionPickedAgents.delete(sessionId)
        sessionFollowedAgents.delete(sessionId)
        sessionFollowedModels.delete(sessionId)
        sessionQueuedModels.delete(sessionId)
        sessionFollowedAgentRevisions.delete(sessionId)
        sessionFollowedModelRevisions.delete(sessionId)
        sessionAgentModelSelections.delete(sessionId)
        agentModelVariantSelections.delete(variantKey)
        return { sessionModelSelections, sessionPickedModels, sessionAgentSelections, sessionPickedAgents, sessionFollowedAgents, sessionFollowedModels, sessionQueuedModels, sessionFollowedAgentRevisions, sessionFollowedModelRevisions, sessionAgentModelSelections, agentModelVariantSelections }
      }),

      saveAgentModelVariantForSession: (sessionId, agentName, providerId, modelId, variant) => set((state) => {
        const key = `${providerId}/${modelId}`
        const sessionKey = variantSessionKey(sessionId)
        if (state.agentModelVariantSelections.get(sessionKey)?.get(agentName)?.get(key) === variant) return state
        const selections = new Map(state.agentModelVariantSelections)
        const agentMap = new Map(selections.get(sessionKey))
        const modelMap = new Map(agentMap.get(agentName))
        if (variant === undefined) {
          modelMap.delete(key)
        } else {
          modelMap.set(key, variant)
        }
        if (modelMap.size) agentMap.set(agentName, modelMap)
        else agentMap.delete(agentName)
        selections.delete(sessionKey)
        if (agentMap.size) selections.set(sessionKey, agentMap)
        return { agentModelVariantSelections: selections }
      }),

      getAgentModelVariantForSession: (sessionId, agentName, providerId, modelId) => {
        const key = `${providerId}/${modelId}`
        return get().agentModelVariantSelections.get(variantSessionKey(sessionId))?.get(agentName)?.get(key)
      },
    }),
    {
      name: "selection-store",
      version: 1,
      storage: createDeferredSafeJSONStorage<PersistedSelectionState>({ mergeWithStored: mergePickedModelsWithStored }),
      partialize: (state): PersistedSelectionState => {
        const models = Array.from(state.sessionModelSelections.entries()).slice(-MAX_PERSISTED_SESSIONS)
        const pickedModels = Array.from(state.sessionPickedModels.entries()).slice(-MAX_PERSISTED_SESSIONS)
        const agents = Array.from(state.sessionAgentSelections.entries()).slice(-MAX_PERSISTED_SESSIONS)
        const pickedAgents = Array.from(state.sessionPickedAgents.entries()).slice(-MAX_PERSISTED_SESSIONS)
        const followedAgents = Array.from(state.sessionFollowedAgents.entries()).slice(-MAX_PERSISTED_SESSIONS)
        const followedModels = Array.from(state.sessionFollowedModels.entries()).slice(-MAX_PERSISTED_SESSIONS)
        const agentModels: [string, [string, ModelSelection][]][] = Array.from(state.sessionAgentModelSelections.entries())
          .slice(-MAX_PERSISTED_SESSIONS)
          .map(([sessionId, agentMap]) => [sessionId, Array.from(agentMap.entries())])

        return {
          draftSelections: Array.from(state.draftSelections).slice(-MAX_PERSISTED_SESSIONS),
          sessionModelSelections: models,
          sessionPickedModels: pickedModels,
          sessionAgentSelections: agents,
          sessionPickedAgents: pickedAgents,
          sessionFollowedAgents: followedAgents,
          sessionFollowedModels: followedModels,
          sessionAgentModelSelections: agentModels,
          agentModelVariantSelections: Array.from(state.agentModelVariantSelections)
            .slice(-MAX_PERSISTED_SESSIONS)
            .map(([sessionId, agents]): [string, [string, [string, string | null][]][]] => [
              sessionId,
              Array.from(agents, ([agent, models]): [string, [string, string | null][]] => [agent, Array.from(models)]),
            ]),
          lastUsedProvider: state.lastUsedProvider,
        }
      },
      merge: (persistedState, currentState) => {
        const parsed = persistedSelectionSchema.safeParse(persistedState)
        if (!parsed.success) return currentState
        const persisted = parsed.data
        const agentModelSelections = persisted.sessionAgentModelSelections
          ? new Map<string, Map<string, ModelSelection>>()
          : currentState.sessionAgentModelSelections
        const agentModelVariantSelections: VariantSelections = persisted.agentModelVariantSelections
          ? new Map(persisted.agentModelVariantSelections.map(([sessionId, agents]) => [sessionId,
            new Map(agents.map(([agent, models]) => [agent, new Map(models)])),
          ]))
          : currentState.agentModelVariantSelections
        if (Array.isArray(persisted?.sessionAgentModelSelections)) {
          persisted.sessionAgentModelSelections.forEach(([sessionId, agentArray]) => {
            agentModelSelections.set(sessionId, new Map(agentArray))
          })
        }

        const sessionPickedModels = persisted.sessionPickedModels
          ? new Map(persisted.sessionPickedModels)
          : currentState.sessionPickedModels
        flushedPickedModels = new Map(sessionPickedModels)
        clearedPickedModelKeys.clear()

        return {
          ...currentState,
          draftSelections: persisted.draftSelections ? new Map(persisted.draftSelections) : currentState.draftSelections,
          lastUsedProvider: persisted?.lastUsedProvider ?? currentState.lastUsedProvider,
          sessionModelSelections: persisted.sessionModelSelections ? new Map(persisted.sessionModelSelections) : currentState.sessionModelSelections,
          sessionPickedModels,
          sessionAgentSelections: persisted.sessionAgentSelections ? new Map(persisted.sessionAgentSelections) : currentState.sessionAgentSelections,
          sessionPickedAgents: persisted.sessionPickedAgents ? new Map(persisted.sessionPickedAgents) : currentState.sessionPickedAgents,
          sessionFollowedAgents: persisted.sessionFollowedAgents ? new Map(persisted.sessionFollowedAgents) : currentState.sessionFollowedAgents,
          sessionFollowedModels: persisted.sessionFollowedModels ? new Map(persisted.sessionFollowedModels) : currentState.sessionFollowedModels,
          sessionAgentModelSelections: agentModelSelections,
          agentModelVariantSelections,
        }
      },
      migrate: (persistedState): PersistedSelectionState => {
        const parsed = persistedSelectionSchema.safeParse(persistedState)
        const data = parsed.success ? parsed.data : {}
        return {
          draftSelections: data.draftSelections ?? [],
          sessionModelSelections: data.sessionModelSelections ?? [],
          sessionPickedModels: data.sessionPickedModels ?? [],
          sessionAgentSelections: data.sessionAgentSelections ?? [],
          sessionPickedAgents: data.sessionPickedAgents ?? [],
          sessionFollowedAgents: data.sessionFollowedAgents ?? [],
          sessionFollowedModels: data.sessionFollowedModels ?? [],
          sessionAgentModelSelections: data.sessionAgentModelSelections ?? [],
          agentModelVariantSelections: data.agentModelVariantSelections ?? [],
          lastUsedProvider: data.lastUsedProvider ?? null,
        }
      }
    }
  )
)
