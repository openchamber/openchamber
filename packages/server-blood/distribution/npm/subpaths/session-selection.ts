import type { AgentInfo, ModelInfo } from '@opencode/client';
import { binding } from './native.js';
import { findCatalogModel, isMissingFromCatalog, requireListedDefault, resolveFallbackModel } from './lib/openchamber-sessions/catalog-models.js';
import type { ModelSelection } from './lib/openchamber-sessions/catalog-models.js';
import { mayBeReloading, readCatalogListing } from './lib/openchamber-sessions/catalog-reload.js';
import type { SessionClient } from './lib/openchamber-sessions/opencode-client-contract.js';
import { splitModel } from './lib/openchamber-sessions/requested-model.js';
import { fetchSelectionInputs } from './lib/openchamber-sessions/selection-inputs.js';
import { OpenChamberControlError } from './lib/openchamber-control/error.js';
import { isAutoModel } from './lib/routing/defaults.js';
import { CHATS_SCOPE_PUBLIC_ID, readChatsDefaults } from './lib/scheduled-tasks/chats-scope.js';
import { asNonEmptyString } from './lib/shared/guards.js';
import type { SessionServiceDependencies } from '../contracts/lib/openchamber-sessions/routes.js';

type ReadSettings = SessionServiceDependencies['readSettingsFromDiskMigrated'];
type Settings = Awaited<ReturnType<ReadSettings>>;
type Inputs = Awaited<ReturnType<typeof fetchSelectionInputs<Settings>>>;
type ProjectDefaults = ReturnType<typeof readChatsDefaults>;
export interface Selection {
  model: ModelSelection | null;
  agent: string | null | undefined;
  variant: string | null | undefined;
}
interface SelectionRequest {
  requestedModel: ModelSelection | null;
  requestedAgent: string | null | undefined;
  requestedVariant: string | null | undefined;
}
interface SelectionCheck extends SelectionRequest {
  directory: string;
  requireModelMatch?: boolean;
  retryEmpty?: boolean;
}
export interface SelectionInput extends SelectionRequest {
  client: SessionClient;
  sessionID?: string;
  directory: string;
  projectId: string | undefined;
  reuseSessionSelection?: boolean;
}
interface Options {
  clientFor: (directory?: string) => SessionClient;
  readSettingsFromDiskMigrated: ReadSettings;
  isAutoReady: (() => Promise<boolean>) | null;
}
type Predicate = (model: ModelSelection) => boolean;

const projectDefaults = binding<(settings: Settings, directory: string, projectId: string | undefined) => ProjectDefaults>('sessionRoutes.projectDefaults');
const agentModel = binding<(agents: readonly AgentInfo[], agent: string, models: readonly ModelInfo[]) =>
  { model: ModelSelection; variant: string | undefined } | null>('sessionRoutes.agentModel');
const savedVariant = binding<(settings: Settings, project: ProjectDefaults, agents: Inputs['agents'], agent: string | null | undefined,
  models: readonly ModelInfo[], model: ModelSelection) => string | null | undefined>('sessionRoutes.savedVariant');
const defaultsFrom = binding<(inputs: Inputs, project: ProjectDefaults, autoAvailable: boolean, requireAgent: boolean,
  runnable: Predicate, automatic: Predicate, failure: typeof OpenChamberControlError) =>
  { agent: string | undefined; model: ModelSelection | null; variant: string | undefined }>('sessionRoutes.defaults');
const check = binding<(request: SelectionCheck, inputs: Inputs, failure: typeof OpenChamberControlError) => ModelSelection | null>('sessionRoutes.check');

const defaultsOf = (settings: Settings, directory: string, projectId: string | undefined) =>
  projectId === CHATS_SCOPE_PUBLIC_ID ? readChatsDefaults(settings) : projectDefaults(settings, directory, projectId);

async function previousSelection(client: SessionClient, sessionID: string) {
  try {
    const session = await client.session.get({ sessionID });
    const providerID = asNonEmptyString(session?.model?.providerID);
    const modelID = asNonEmptyString(session?.model?.id);
    return {
      model: providerID && modelID ? { providerID, modelID } : null,
      agent: asNonEmptyString(session?.agent),
      variant: asNonEmptyString(session?.model?.variant),
    };
  } catch {
    return null;
  }
}

export const createSessionSelection = ({ clientFor, readSettingsFromDiskMigrated, isAutoReady }: Options) => {
  const validate = async (request: SelectionCheck) => {
    const { directory, requestedModel: model, requestedAgent, requestedVariant, retryEmpty = false } = request;
    if (!model && !requestedAgent && !requestedVariant) return model;
    const client = clientFor(directory);
    const inputs = await fetchSelectionInputs({ client, readSettingsFromDiskMigrated });
    if (model) {
      const lists = (known: readonly ModelInfo[]) => Boolean(findCatalogModel(known, model.providerID, model.modelID));
      inputs.models = [...await readCatalogListing(client, inputs.models, lists, retryEmpty)];
    }
    return check(request, inputs, OpenChamberControlError);
  };

  const resolveDefaults = async (client: SessionClient, inputs: Inputs, project: ProjectDefaults, wantsModel: boolean, requireAgent: boolean) => {
    const { settings } = inputs;
    const autoAvailable = isAutoModel(splitModel(asNonEmptyString(settings?.lastSelectedModel)))
      && isAutoReady !== null && await isAutoReady().catch(() => false);
    const resolveWith = (models: readonly ModelInfo[]) => {
      const runnable: Predicate = model => !isMissingFromCatalog(models, model) || mayBeReloading(models, model.providerID);
      const chosen = defaultsFrom({ ...inputs, models: [...models] }, project, autoAvailable, requireAgent, runnable, isAutoModel, OpenChamberControlError);
      const hidden = Array.isArray(settings?.hiddenModels) ? settings.hiddenModels : [];
      return { ...chosen, model: chosen.model ?? resolveFallbackModel(models, hidden) };
    };
    if (wantsModel) {
      inputs.models = [...await readCatalogListing(client, inputs.models, known => {
        const { model } = resolveWith(known);
        return !model || !isMissingFromCatalog(known, model);
      })];
    }
    const defaults = resolveWith(inputs.models);
    if (wantsModel && defaults.model) requireListedDefault(inputs.models, defaults.model);
    return defaults;
  };

  const select = async ({
    client, sessionID, directory, projectId, requestedModel, requestedAgent, requestedVariant, reuseSessionSelection = false,
  }: SelectionInput) => {
    let model = requestedModel;
    let agent = requestedAgent;
    let variant = requestedVariant;
    let reused = false;
    let loaded: Inputs | null = null;
    const load = async () => (loaded ??= await fetchSelectionInputs({ client, readSettingsFromDiskMigrated }));
    if (reuseSessionSelection && (!model || !agent)) {
      if (sessionID === undefined) throw new Error('Session selection requires a session id');
      const previous = await previousSelection(client, sessionID);
      if (!model && previous?.model) {
        model = previous.model;
        reused = true;
        variant ??= previous.variant ?? undefined;
      }
      agent ||= previous?.agent ?? agent;
    }
    if (!model || !agent) {
      const inputs = await load();
      if (inputs.notReadyReason) throw new OpenChamberControlError(`Session selection is not ready: ${inputs.notReadyReason}`, 503);
      if (!inputs.agents?.length || inputs.config === null) {
        throw new OpenChamberControlError('Session selection is not ready: agent configuration is unavailable', 503);
      }
      if (agent && !inputs.agents.some(entry => entry?.id === agent)) {
        throw new OpenChamberControlError(`Agent '${agent}' is not available in this directory`, 503);
      }
      const named = !model && agent ? agentModel(inputs.agents, agent, inputs.models) : null;
      if (named) {
        model = named.model;
        variant ??= named.variant;
      }
      if (!model || !agent) {
        const defaults = await resolveDefaults(client, inputs, defaultsOf(inputs.settings, directory, projectId), !model, !agent);
        if (!model) {
          model = defaults.model;
          variant ??= defaults.variant;
        }
        agent ||= defaults.agent;
      }
    }
    if (!model) {
      throw Object.assign(new Error('No model is configured or available for the requested directory'), { statusCode: 400 });
    }
    if (variant == null && !isAutoModel(model) && !reused) {
      try {
        const { settings, agents, models } = await load();
        variant = savedVariant(settings, defaultsOf(settings, directory, projectId), agents, agent, models, model);
      } catch {
        return { model, agent, variant };
      }
    }
    return { model, agent, variant };
  };
  return { validate, select };
};
