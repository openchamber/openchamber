import { z } from 'zod';
import type { HarnessInstanceConfig } from '@/lib/harness/types';
import { fromSchema, type SettingsParser } from './parsers';

const thinkingOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  isDefault: z.boolean().optional(),
});

const modelSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  aliases: z.array(z.string()).optional(),
  isSelectable: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  contextWindowMaxTokens: z.number().optional(),
  maxOutputTokens: z.number().optional(),
  inputModalities: z.array(z.string()).optional(),
  thinkingOptions: z.array(thinkingOptionSchema).optional(),
  defaultThinkingOptionId: z.string().optional(),
  metadata: z.record(z.string(), z.json()).optional(),
});

const harnessInstanceConfigSchema = z.looseObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  kind: z.string().min(1),
  label: z.string().optional(),
  description: z.string().optional(),
  command: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  options: z.record(z.string(), z.json()).optional(),
  models: z.array(modelSchema).optional(),
  additionalModels: z.array(modelSchema).optional(),
  disallowedTools: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
  order: z.number().optional(),
  instanceSettings: z.record(z.string(), z.json()).optional(),
});

export const parseHarnessInstances: SettingsParser<HarnessInstanceConfig[]> = fromSchema(z.array(harnessInstanceConfigSchema));
