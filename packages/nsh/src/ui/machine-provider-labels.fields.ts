import { z } from "zod";

export const modelFields = z.object({
  type: z.enum(["chat", "image"]).optional(), tools: z.boolean().optional(),
  input: z.array(z.string()).optional(), output: z.array(z.string()).optional(),
  inputPrice: z.number().nullish(), outputPrice: z.number().nullish(), cacheRead: z.number().nullish(), cacheWrite: z.number().nullish(),
  variants: z.array(z.string()).optional(),
});

export type Fields = z.infer<typeof modelFields>;

export const changedModelFields = (row: Fields, before: Fields | undefined) => Object.fromEntries(
  modelFields.keyof().options.filter((key) => row[key] !== undefined && JSON.stringify(row[key]) !== JSON.stringify(before?.[key]))
    .map((key) => [key, row[key]]),
);

export const machineProviderLabelsSchema = z.object({
  name: z.string(), models: z.array(z.object({ id: z.string(), name: z.string(), removable: z.boolean().optional(), enabled: z.boolean().default(true) })),
  limits: z.record(z.string(), z.object({ context: z.number().optional(), output: z.number().optional() })).optional(),
  metadata: z.record(z.string(), modelFields).optional(),
  path: z.string().optional(), writable: z.boolean().optional(), supportsHeader: z.boolean().optional(), supportsEndpoint: z.boolean().optional(), version: z.string(),
});

export type MachineProviderLabelsDraft = z.infer<typeof machineProviderLabelsSchema>;
