import { z } from 'zod';
import { binding } from '../../native.js';
import { getProviderAuth, readLaunchEnvironment } from './auth.js';
import { providerDiscoveryOwner } from './provider-discovery-owner.js';
import { discoverProviderModels, type DiscoverProviderModelsOptions } from './model-discovery.js';
import { projectProviderEndpoint } from './project-provider-endpoint.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import type * as API from '../../../contracts/lib/opencode/machine-provider-discovery.js';

const literal = z.string().refine(value => !/^\s*\{(?:env|file):/i.test(value));
export const machineDiscoveryRequest = z.strictObject({
  baseURL: z.url({ protocol: /^https?$/ }), providerID: z.string().optional(),
  apiKey: literal.optional(), headers: z.record(z.string(), literal).optional(),
  tls: z.null().optional(), enrich: z.boolean().optional(), metadataProviderID: z.string().optional(),
});
const services = { providerDiscoveryOwner, readLaunchEnvironment, projectProviderEndpoint, getProviderAuth, isEnterpriseMode, discoverProviderModels };
const discover = binding<(...args: [...Parameters<typeof API.discoverMachineProviderModels>, typeof services, DiscoverProviderModelsOptions]) => ReturnType<typeof API.discoverMachineProviderModels>>('models.discover');
export const discoverMachineProviderModels: typeof API.discoverMachineProviderModels = (body, directory) => discover(body, directory, services, {});
