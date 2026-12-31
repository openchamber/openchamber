import { z } from 'zod';
import { domainSchema, grantSchema, networkSchema, providerIdSchema, secretSourceSchema } from './space-records.js';
import { setupCommandsSchema } from './space-setup.js';
import type * as Requests from '../../../contracts/lib/spaces/journey-requests.js';

export const CREATE_REFUSALS: typeof Requests.CREATE_REFUSALS = {
  placeId: ['place_not_found', 'A space is made on one of the configured places.'],
  projectDirectory: ['project_not_registered', 'A space is made for a project this OpenChamber knows. Add the project first, then create the space.'],
  name: ['invalid_space_name', 'A space needs a name.'],
  start: ['invalid_snapshot_mode', 'A space starts from a clean commit or with the uncommitted changes.'],
  network: ['invalid_network', 'The network of a space is allowlist or open, with a list of domain names for the allowlist.'],
  setupCommands: ['invalid_setup_commands', 'The setup commands are a list of at most 100 commands of at most 4000 characters each.'],
  grants: ['invalid_grant_request', "The model access of a new space is a list of model keys, the host's own logins and providers of your own."],
};
const model = grantSchema.options[0].shape;
const secret = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('typed'), value: z.string().min(1).max(8192) }),
  secretSourceSchema.options[0],
  z.strictObject({ kind: z.literal('stored') }),
]);
export const grantRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('model'), provider: model.provider, upstream: model.upstream.optional(), secret }),
  z.strictObject({ kind: z.literal('domain'), upstream: grantSchema.options[1].shape.upstream }),
  z.strictObject({ kind: z.literal('login'), provider: providerIdSchema }),
  z.strictObject({ kind: z.literal('custom'), provider: providerIdSchema }),
]);
export type GrantRequest = z.infer<typeof grantRequestSchema>;
const [modelRequest, , login, custom] = grantRequestSchema.options;
export const creationGrantsSchema = z.array(z.discriminatedUnion('kind', [modelRequest, login, custom])).max(16);
export const setupRequestSchema = z.strictObject({ commands: setupCommandsSchema });
export const createRequestSchema = z.object({
  placeId: z.string().min(1).optional(),
  projectDirectory: z.string().min(1),
  name: z.string().trim().min(1),
  start: z.enum(['clean', 'uncommitted']).default('uncommitted'),
  network: networkSchema.default({ mode: 'allowlist', domains: [] }),
  setupCommands: setupCommandsSchema.default([]),
  grants: z.lazy(() => creationGrantsSchema).default([]),
});
export const openDomainRequestSchema = z.strictObject({ domain: z.string().trim().toLowerCase().pipe(domainSchema) });
export const applyRequestSchema = z.discriminatedUnion('as', [
  z.object({ as: z.literal('branch'), branch: z.string(), removeAfterwards: z.boolean().default(false) }),
  z.object({ as: z.literal('changes'), removeAfterwards: z.boolean().default(false) }),
]);
