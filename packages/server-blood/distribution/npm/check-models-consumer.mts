import { createModelSearch, modelPreferences } from '@openchamber/web/server/lib/openchamber-control/model-search.js';
import { findCatalogModel, requireListedDefault, resolveFallbackModel, type ModelSelection } from '@openchamber/web/server/lib/openchamber-sessions/catalog-models.js';
import { registerMachineCatalogView } from '@openchamber/web/server/lib/opencode/machine-catalog-view.js';
import { registerMachineConfigView } from '@openchamber/web/server/lib/opencode/machine-config-view.js';
import { registerMachineOAuth } from '@openchamber/web/server/lib/opencode/machine-oauth.js';
import { machineModelFields, patchMachineModelFields, projectMachineModelFields } from '@openchamber/web/server/lib/opencode/machine-model-fields.js';
import { machineProviderCreate, createMachineProvider, RolledBackProviderCreation } from '@openchamber/web/server/lib/opencode/machine-provider-create.js';
import { machineDiscoveryRequest, discoverMachineProviderModels } from '@openchamber/web/server/lib/opencode/machine-provider-discovery.js';
import { endpointEdit, changeMachineProviderEndpoint, machineProviderConfigPaths } from '@openchamber/web/server/lib/opencode/machine-provider-endpoint.js';
import { machineProviderLabels, providerLabelEdit } from '@openchamber/web/server/lib/opencode/machine-provider-labels.js';
import { removeMachineProvider } from '@openchamber/web/server/lib/opencode/machine-provider-removal.js';
import { registeredProviderProjects, registerMachineProviderSetup } from '@openchamber/web/server/lib/opencode/machine-provider-setup.js';
import { providerDiscoveryOwner } from '@openchamber/web/server/lib/opencode/provider-discovery-owner.js';
import { videoModelUpdateSchema, readVideoModel, writeVideoModel } from '@openchamber/web/server/lib/opencode/video-model-config.js';
import { getVideoModel, setVideoModel, setExperimentalFlag, setCompactionSettings, getWebSearchSource } from '@openchamber/web/server/lib/opencode/websearch-config.js';
import { discoverProviderModels } from '@openchamber/web/server/lib/opencode/model-discovery.js';
import { MODEL_REQUEST_HOOKS } from '@openchamber/web/server/lib/opencode/model-request-hooks.js';
import { toModelModalities } from '@openchamber/web/server/lib/opencode/model-modalities.js';
import { toClientModelsMetadata } from '@openchamber/web/server/lib/opencode/models-metadata.js';

export async function exercise(
  runtime: Parameters<typeof createModelSearch>[0],
  search: Parameters<ReturnType<typeof createModelSearch>>[0],
  client: Parameters<typeof createMachineProvider>[1],
  [app, reader, call, local]: Parameters<typeof registerMachineOAuth>,
  [, policy, resolve, clientFor, projects]: Parameters<typeof registerMachineProviderSetup>,
  raw: unknown,
) {
  const model: ModelSelection = { providerID: 'lab', modelID: 'chat' };
  requireListedDefault([], model);
  findCatalogModel([], model.providerID, model.modelID)?.id.trim();
  resolveFallbackModel([], [])?.modelID.trim();
  modelPreferences({ favoriteModels: [model] }).favoriteModels[0]?.providerID.trim();
  (await createModelSearch(runtime)(search, '/here')).models[0]?.variants.join(',');
  registerMachineCatalogView(app, call);
  registerMachineConfigView(app, call);
  registerMachineOAuth(app, reader, call, local);
  registerMachineProviderSetup(app, policy, resolve, clientFor, projects);
  patchMachineModelFields({}, machineModelFields.parse(raw));
  projectMachineModelFields({}).cacheWrite?.toFixed();
  const input = machineProviderCreate.parse(raw);
  if (!await createMachineProvider(input, client, null)) throw new RolledBackProviderCreation();
  const body = machineDiscoveryRequest.parse(raw);
  (await discoverMachineProviderModels(body, null)).models[0]?.id.trim();
  (await discoverProviderModels(body)).models[0]?.id.trim();
  const folders = registeredProviderProjects.parse(raw);
  const result: 'changed' | 'conflict' | 'disconnected' | 'forbidden' | 'interrupted' | 'saved' = await changeMachineProviderEndpoint(endpointEdit.parse(raw), null, client, folders);
  const view = machineProviderLabels('lab', null, providerLabelEdit.parse(raw));
  view?.metadata?.chat?.variants?.join(',');
  await removeMachineProvider('lab', null, () => false, () => machineProviderConfigPaths(client, folders, null));
  providerDiscoveryOwner('lab', null).env.join(',');
  writeVideoModel({}, videoModelUpdateSchema.parse(raw).model);
  setVideoModel(readVideoModel({}).model);
  getVideoModel().model?.trim();
  getWebSearchSource(null).projectPath?.trim();
  return { result, MODEL_REQUEST_HOOKS, modalities: toModelModalities(['text']), metadata: toClientModelsMetadata({}), setExperimentalFlag, setCompactionSettings };
}
