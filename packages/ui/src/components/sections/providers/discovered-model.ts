import { z } from 'zod';
import { storedCapabilitiesSchema } from './stored-provider-entry';

const discoveredAmount = z.number().finite().nonnegative();
const discoveredPriceSchema = z.object({
  input: discoveredAmount,
  output: discoveredAmount,
  cache: z.object({ read: discoveredAmount.optional(), write: discoveredAmount.optional() }).optional(),
});

const discoveredLimitSchema = z.object({ context: z.number().optional(), output: z.number().optional() });
const discoveredModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  limit: discoveredLimitSchema.optional(),
  capabilities: storedCapabilitiesSchema.optional(),
  cost: discoveredPriceSchema.optional().catch(undefined),
  metadata: z.object({
    providerID: z.string(),
    modelID: z.string(),
    name: z.string().optional(),
    limit: discoveredLimitSchema.optional(),
    capabilities: storedCapabilitiesSchema.optional(),
  }).optional(),
});

export const modelDiscoveryResponseSchema = z.object({ models: z.array(discoveredModelSchema) });
export const modelDiscoveryErrorSchema = z.object({ error: z.string() });

export type DiscoveredModel = z.infer<typeof discoveredModelSchema>;
