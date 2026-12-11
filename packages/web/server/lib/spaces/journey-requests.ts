
import { z } from 'zod';

import { domainSchema, grantSchema, networkSchema, providerIdSchema, secretSourceSchema } from './space-records.js';
import { setupCommandsSchema } from './space-setup.js';

export const createRequestSchema = z.object({
  placeId: z.string().min(1).optional(),
  projectDirectory: z.string().min(1),
  name: z.string().trim().min(1),
  start: z.enum(['clean', 'uncommitted']).default('uncommitted'),
  network: networkSchema.default({ mode: 'allowlist', domains: [] }),
  setupCommands: setupCommandsSchema.default([]),
  grants: z.lazy(() => creationGrantsSchema).default([]),
});

type CreationRefusal = [string, string];
interface CreationRefusals {
  [field: string]: CreationRefusal | undefined;
  [field: symbol]: CreationRefusal | undefined;
  placeId: CreationRefusal;
  projectDirectory: CreationRefusal;
  name: CreationRefusal;
  start: CreationRefusal;
  network: CreationRefusal;
  setupCommands: CreationRefusal;
  grants: CreationRefusal;
}
export const CREATE_REFUSALS: CreationRefusals = {
  placeId: ['place_not_found', 'A space is made on one of the configured places.'],
  projectDirectory: ['project_not_registered', 'A space is made for a project this OpenChamber knows. Add the project first, then create the space.'],
  name: ['invalid_space_name', 'A space needs a name.'],
  start: ['invalid_snapshot_mode', 'A space starts from a clean commit or with the uncommitted changes.'],
  network: ['invalid_network', 'The network of a space is allowlist or open, with a list of domain names for the allowlist.'],
  setupCommands: ['invalid_setup_commands', 'The setup commands are a list of at most 100 commands of at most 4000 characters each.'],
  grants: ['invalid_grant_request', 'The model access of a new space is a list of model keys, the host\'s own logins and providers of your own.'],
};
export const setupRequestSchema = z.object({ commands: setupCommandsSchema }).strict();
const MAX_SECRET_LENGTH = 8192;
export const grantRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('model'),
    provider: grantSchema.options[0]['shape'].provider,
    upstream: grantSchema.options[0]['shape'].upstream.optional(),
    secret: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('typed'), value: z.string().min(1).max(MAX_SECRET_LENGTH) }).strict(),
      secretSourceSchema.options[0],
      z.object({ kind: z.literal('stored') }).strict(),
    ]),
  }).strict(),
  z.object({ kind: z.literal('domain'), upstream: grantSchema.options[1]['shape'].upstream }).strict(),
  z.object({ kind: z.literal('login'), provider: providerIdSchema }).strict(),
  z.object({ kind: z.literal('custom'), provider: providerIdSchema }).strict(),
]);
const MAX_CREATION_GRANTS = 16;
export type GrantRequest = z.infer<typeof grantRequestSchema>;
export const creationGrantsSchema = z.array(z.discriminatedUnion('kind', [
  grantRequestSchema.options[0],
  grantRequestSchema.options[2],
  grantRequestSchema.options[3],
])).max(MAX_CREATION_GRANTS);

export const openDomainRequestSchema = z.object({
  domain: z.string().trim().toLowerCase().pipe(domainSchema),
}).strict();

export const applyRequestSchema = z.discriminatedUnion('as', [
  z.object({ as: z.literal('branch'), branch: z.string(), removeAfterwards: z.boolean().default(false) }),
  z.object({ as: z.literal('changes'), removeAfterwards: z.boolean().default(false) }),
]);
