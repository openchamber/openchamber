import { computed, effect, signal, untracked } from "nsh";

import { sameFields, type Baseline, type FormState } from "@/components/sections/agents/agentFormBaseline";
import type { PermissionModel } from "@/components/sections/agents/agentPermissionModel";
import { formatModelSelection, parseModelIdentifier, parseModelSelection } from "@/lib/modelIdentifier";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import type { AgentConfig, AgentMutationResult, AgentRequest, AgentRequestBody, AgentScope } from "@/stores/useAgentsStore";

import { t } from "../lib/i18n";
import { AUTOSAVE_SAVED, AUTOSAVE_UNCHANGED, autosaveFailed, useAutosave, type AutosaveResult } from "../ported/components/sections/shared/SettingsAutosave";
import { useHook } from "../state/hooks/use-hook";
import type { PermissionsSaveHandle } from "./agent-permissions-editor";
import {
  defaultConfiguredAgentColor,
  EMPTY_AGENTS,
  EMPTY_PROVIDERS,
  getVariantOptionsForModel,
  type AgentsPageProps,
  type FormFields,
  type Mode,
  type StoredAt,
} from "./agents-page-model";
import { toast } from "./toast";

export function createAgentForm(props: AgentsPageProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const dir = () => props.settingsDirectory ?? null;
  const storedAgentColor = (stored: string | null | undefined): string =>
    (props.configuredAgentColor ?? defaultConfiguredAgentColor)(stored)?.toLowerCase() ?? "";

  const selectedAgentName = () => props.selectedAgentName ?? null;
  const selectedAgent = () => (selectedAgentName() ? props.selectedAgent ?? null : null);
  const isNewAgent = computed(() => Boolean(props.agentDraft && props.agentDraft.name === selectedAgentName() && !selectedAgent()));
  const runtimeDescription = () => (isNewAgent() ? "" : selectedAgent()?.description?.trim() ?? "");
  const runtimeSystem = () => (isNewAgent() ? "" : (selectedAgent()?.system ?? "").trim());

  const draftName = signal("");
  const draftScope = signal<AgentScope>("user");
  const description = signal("");
  const mode = signal<Mode>("subagent");
  const model = signal("");
  const variant = signal("");
  const editingCustomVariant = signal(false);
  const steps = signal<number | undefined>(undefined);
  const temperature = signal<number | undefined>(undefined);
  const topP = signal<number | undefined>(undefined);
  const system = signal("");
  const color = signal("");
  const isCreating = signal(false);
  const storedAt = signal<StoredAt | null>(null);

  const baselines = new Map<string, Baseline>();
  const selectionKey = computed(() => JSON.stringify([selectedAgentName(), dir(), isNewAgent()]));
  const permissionsSaves = new Map<string, PermissionsSaveHandle>();
  const leftPermissionsSaves = new Map<string, PermissionsSaveHandle[]>();
  const permissionsRevision = signal(0);
  let hydratedSelectionNow: string | null = null;
  const hydratedSelection = signal<string | null>(null);
  const failedSelection = signal<string | null>(null);
  const readAttempt = signal(0);
  const formReady = () => isNewAgent() || hydratedSelection() === selectionKey();

  const currentFields = (): FormFields => ({
    description: description(),
    mode: mode(),
    model: model(),
    variant: variant(),
    steps: steps(),
    temperature: temperature(),
    topP: topP(),
    system: system(),
    color: color(),
  });

  const variantOptions = computed(() => getVariantOptionsForModel(props.providers ?? EMPTY_PROVIDERS, model()));
  const showCustomVariant = () => Boolean(
    editingCustomVariant() || (model() && variantOptions().length === 0) || (variant() && !variantOptions().includes(variant())),
  );

  const registerPermissionsSave = (key: string) => (handle: PermissionsSaveHandle, mounted: boolean) => {
    const left = leftPermissionsSaves.get(key) ?? [];
    if (mounted) {
      permissionsSaves.set(key, handle);
      leftPermissionsSaves.set(key, left.filter((entry) => entry !== handle));
      return;
    }
    if (permissionsSaves.get(key) !== handle) return;
    permissionsSaves.delete(key);
    if (handle.change) leftPermissionsSaves.set(key, [...left, handle]);
  };

  const takeKeptPermissionsChange = (key: string) => (): PermissionModel | null => {
    const kept = leftPermissionsSaves.get(key) ?? [];
    leftPermissionsSaves.delete(key);
    return [...kept].reverse().find((handle) => handle.change !== null)?.change ?? null;
  };

  effect(() => {
    const draft = props.agentDraft;
    if (!isNewAgent() || !draft) return;
    untracked(() => {
      hydratedSelectionNow = null;
      hydratedSelection.set(null);
      const parsedModel = parseModelSelection(draft.model);
      const form: FormState = {
        draftName: draft.name || "",
        draftScope: draft.scope || "user",
        description: draft.description || "",
        mode: draft.mode || "subagent",
        model: parsedModel ? `${parsedModel.providerID}/${parsedModel.modelID}` : "",
        variant: parsedModel?.variant || "",
        steps: draft.steps ?? undefined,
        temperature: draft.temperature ?? undefined,
        topP: draft.top_p ?? undefined,
        system: draft.system || "",
        color: "",
      };
      storedAt.set(null);
      draftName.set(form.draftName);
      draftScope.set(form.draftScope);
      description.set(form.description);
      mode.set(form.mode);
      model.set(form.model);
      variant.set(form.variant);
      steps.set(form.steps);
      temperature.set(form.temperature);
      topP.set(form.topP);
      system.set(form.system);
      color.set(form.color);
      baselines.set(selectionKey(), { form, entity: {} });
    });
  });

  effect(() => {
    const name = selectedAgentName();
    const isNew = isNewAgent();
    const agent = selectedAgent();
    const directory = dir();
    const key = selectionKey();
    readAttempt();
    if (isNew || !name) return;
    let cancelled = false;
    const fetchEntity = props.fetchAgentEntity;
    void (async () => {
      const envelope = fetchEntity ? await fetchEntity(name, directory) : null;
      if (cancelled || untracked(selectionKey) !== key) return;
      if (!envelope) {
        if (hydratedSelectionNow !== key) failedSelection.set(key);
        return;
      }
      failedSelection.set(null);
      const entity = envelope.config;
      const parsedModel = parseModelSelection(entity.model);
      const body = entity.request?.body;
      const next: FormState = {
        draftName: "",
        draftScope: "user",
        description: entity.description || "",
        mode: entity.mode || agent?.mode || "subagent",
        model: parsedModel ? `${parsedModel.providerID}/${parsedModel.modelID}` : "",
        variant: parsedModel?.variant || "",
        steps: entity.steps ?? undefined,
        temperature: body?.temperature,
        topP: body?.top_p,
        system: entity.system || "",
        color: storedAgentColor(entity.color),
      };
      const saved = baselines.get(key)?.form;
      const current = untracked(currentFields);
      const dirty = saved !== undefined && !sameFields(current, saved);
      storedAt.set({ legacy: envelope.legacy === true, path: envelope.path, source: envelope.source });
      if (hydratedSelectionNow === key && dirty && saved) {
        baselines.set(key, { form: saved, entity });
        return;
      }
      hydratedSelectionNow = key;
      description.set(next.description);
      mode.set(next.mode);
      model.set(next.model);
      variant.set(next.variant);
      steps.set(next.steps);
      temperature.set(next.temperature);
      topP.set(next.topP);
      system.set(next.system);
      color.set(next.color);
      baselines.set(key, { form: next, entity });
      hydratedSelection.set(key);
    })();
    return () => {
      cancelled = true;
    };
  });

  const buildConfig = (agentName: string, baseline: Baseline | undefined, fields: FormFields, created: { draft: AgentsPageProps["agentDraft"]; scope: AgentScope } | null): AgentConfig => {
    const parsedModel = parseModelIdentifier(fields.model.trim());
    const joinedModel = parsedModel
      ? formatModelSelection({ providerID: parsedModel.providerId, modelID: parsedModel.modelId, variant: fields.variant.trim() || undefined })
      : null;

    const storedRequest = baseline?.entity.request;
    const body: AgentRequestBody = { ...storedRequest?.body };
    if (fields.temperature === undefined) delete body.temperature;
    else body.temperature = fields.temperature;
    if (fields.topP === undefined) delete body.top_p;
    else body.top_p = fields.topP;

    const headers = storedRequest?.headers;
    const request: AgentRequest = {};
    if (headers && Object.keys(headers).length > 0) request.headers = headers;
    if (Object.keys(body).length > 0) request.body = body;

    const draft = created?.draft;
    const trimmedDescription = fields.description.trim();
    const trimmedSystem = fields.system.trim();
    const config: AgentConfig = {
      name: agentName,
      mode: fields.mode,
      model: joinedModel,
      steps: fields.steps ?? null,
      system: trimmedSystem || (created ? undefined : null),
      request: Object.keys(request).length > 0 ? request : null,
    };
    if (trimmedDescription) config.description = trimmedDescription;
    if (fields.color !== (baseline?.form.color ?? "")) config.color = fields.color || null;
    if (created?.scope) config.scope = created.scope;
    if (draft?.hidden !== undefined) config.hidden = draft.hidden;
    if (draft?.permissions?.length) config.permissions = draft.permissions;
    return config;
  };

  const prepareSave = () => {
    const key = selectionKey();
    const agentName = selectedAgentName()?.trim();
    const isNew = isNewAgent();
    const hydrated = hydratedSelection();
    const fields = currentFields();
    const directory = dir();
    return async (): Promise<AutosaveResult> => {
      const baseline = baselines.get(key);
      const saved = baseline?.form;
      if (isNew || !agentName) return AUTOSAVE_UNCHANGED;

      const left = leftPermissionsSaves.get(key) ?? [];
      leftPermissionsSaves.delete(key);
      let permissionsResult = AUTOSAVE_UNCHANGED;
      for (const handle of left) {
        const result = await handle.save();
        if (permissionsResult.ok && (!result.ok || result.changed)) permissionsResult = result;
      }
      const mounted = permissionsSaves.get(key);
      const mountedResult = mounted ? await mounted.save() : AUTOSAVE_UNCHANGED;
      if (mounted && permissionsResult.ok && permissionsResult.changed && mountedResult.ok && !mountedResult.changed) {
        permissionsRevision.set(untracked(permissionsRevision) + 1);
      }
      if (permissionsResult.ok && (!mountedResult.ok || mountedResult.changed)) permissionsResult = mountedResult;
      if (!saved || hydrated !== key) return permissionsResult;
      if (sameFields(fields, saved)) return permissionsResult;
      if (!permissionsResult.ok) return permissionsResult;

      const config = buildConfig(agentName, baseline, fields, null);
      const update = props.updateAgent;
      const result: AgentMutationResult = update ? await update(agentName, config, directory) : { ok: false };
      if (!result.ok) return autosaveFailed(t("settings.agents.page.toast.updateFailed"));
      const current = baselines.get(key);
      const onScreen = untracked(selectionKey) === key;
      if (!current || (onScreen && !sameFields(untracked(currentFields), fields))) return AUTOSAVE_SAVED;

      baselines.set(key, {
        entity: {
          ...current.entity,
          model: config.model,
          system: config.system ?? undefined,
          steps: config.steps,
          request: config.request ?? undefined,
        },
        form: { ...saved, ...fields },
      });
      return AUTOSAVE_SAVED;
    };
  };

  const autosave = useHook(() => useAutosave(prepareSave(), selectionKey()));
  const requestSave = () => autosave().requestSave();

  const handleCreate = async () => {
    const agentName = draftName().trim().replace(/\s+/g, "-");
    if (!agentName) {
      toast.error(t("settings.agents.sidebar.toast.agentNameRequired"));
      return;
    }
    if ((props.agents ?? EMPTY_AGENTS).some((agent) => agent.name === agentName)) {
      toast.error(t("settings.agents.sidebar.toast.agentExists"));
      return;
    }

    isCreating.set(true);
    const draft = props.agentDraft;
    const selectedName = selectedAgentName();
    const runtimeActive = captureRuntimeInstance();
    const draftActive = () => runtimeActive() && props.agentDraft === draft;
    try {
      const create = props.createAgent;
      const result = create ? await create(buildConfig(agentName, baselines.get(selectionKey()), currentFields(), { draft, scope: draftScope() }), dir()) : { ok: false };
      if (!draftActive()) return;
      if (result.ok) {
        props.setAgentDraft?.(null);
        if ((props.selectedAgentName ?? null) === selectedName) props.setSelectedAgent?.(agentName);
        toast.success(t("settings.agents.page.toast.created"));
      } else {
        toast.error(t("settings.agents.page.toast.createFailed"));
      }
    } catch (error) {
      if (!runtimeActive()) return;
      const message = error instanceof Error && error.message ? error.message : t("settings.agents.page.toast.saveUnexpectedError");
      toast.error(message);
    } finally {
      isCreating.set(false);
    }
  };

  const handleCancelCreate = () => {
    props.setAgentDraft?.(null);
    props.setSelectedAgent?.(null);
  };

  return {
    id, formReady, selectionKey, permissionsRevision, selectedAgentName, isNewAgent, storedAt, failedSelection, readAttempt, draftName,
    requestSave, draftScope, dir, description, runtimeDescription, mode, color, model, variant, showCustomVariant,
    editingCustomVariant, temperature, topP, steps, system, runtimeSystem, selectedAgent, registerPermissionsSave,
    takeKeptPermissionsChange, handleCreate, isCreating, handleCancelCreate,
  };
}

export type AgentForm = ReturnType<typeof createAgentForm>;
