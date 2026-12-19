import { z } from 'zod';

import { isSafeAssetPath } from './manifest.ts';
import {
  GUEST_OPENCODE_PLUGIN_OPTION_CHOICES_MAX,
  GUEST_OPENCODE_PLUGIN_OPTION_CHOICE_VALUE_MAX,
  GUEST_OPENCODE_PLUGIN_OPTION_DESCRIPTION_MAX,
  GUEST_OPENCODE_PLUGIN_OPTION_ID,
  GUEST_OPENCODE_PLUGIN_OPTION_LABEL_MAX,
  GUEST_OPENCODE_PLUGIN_OPTION_PLACEHOLDER_MAX,
  GUEST_OPENCODE_PLUGIN_OPTION_TYPES,
  GUEST_OPENCODE_PLUGIN_OPTIONS_BYTES_MAX,
  GUEST_OPENCODE_PLUGIN_OPTIONS_MAX,
  GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION,
  isSafePluginOptionKey,
  type GuestOpenCodePluginOptionsSnapshot,
  type GuestOpenCodePluginOptionsUpdate,
  type OpenCodePluginContribution,
  type OpenCodePluginOptionField,
  type OpenCodePluginOptionsObject,
  type OpenCodePluginOptionsResult,
} from './opencode-plugin.ts';

const isStringDefault = (value: string | number | boolean): value is string => String(value) === value;
const isNumberDefault = (value: string | number | boolean): value is number => Number.isFinite(value);
const isBooleanDefault = (value: string | number | boolean): value is boolean => value === true || value === false;

const SUBSTITUTION_MESSAGE = 'cannot contain {file:…} or {env:…}, which OpenCode replaces when it loads the config.';
const isLiteralOptionText = (value: string) => !GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION.test(value);

const optionChoiceSchema = z.object({
  value: z.string().trim().min(1).max(GUEST_OPENCODE_PLUGIN_OPTION_CHOICE_VALUE_MAX).refine(isLiteralOptionText, { message: `choice value ${SUBSTITUTION_MESSAGE}` }),
  label: z.string().trim().min(1).max(GUEST_OPENCODE_PLUGIN_OPTION_LABEL_MAX),
}).strict();

export const openCodePluginOptionFieldSchema: z.ZodType<OpenCodePluginOptionField> = z.object({
  id: z.string().trim().regex(GUEST_OPENCODE_PLUGIN_OPTION_ID).refine(isSafePluginOptionKey, {
    message: 'option id is reserved.',
  }),
  label: z.string().trim().min(1).max(GUEST_OPENCODE_PLUGIN_OPTION_LABEL_MAX),
  type: z.enum(GUEST_OPENCODE_PLUGIN_OPTION_TYPES),
  description: z.string().trim().min(1).max(GUEST_OPENCODE_PLUGIN_OPTION_DESCRIPTION_MAX).optional(),
  placeholder: z.string().trim().min(1).max(GUEST_OPENCODE_PLUGIN_OPTION_PLACEHOLDER_MAX).optional(),
  default: z.union([z.string().max(4_096), z.number().finite(), z.boolean()]).optional(),
  secret: z.literal(true).optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  step: z.number().finite().positive().optional(),
  choices: z.array(optionChoiceSchema).min(1).max(GUEST_OPENCODE_PLUGIN_OPTION_CHOICES_MAX).optional(),
}).strict().superRefine((field, ctx) => {
  if (field.secret === true) {
    if (field.type !== 'string') {
      ctx.addIssue({ code: 'custom', path: ['secret'], message: 'secret is only allowed on string options.' });
    }
    if (field.default !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['default'], message: 'secret options cannot declare a default value.' });
    }
  }
  if (field.placeholder !== undefined && field.type !== 'string' && field.type !== 'number') {
    ctx.addIssue({ code: 'custom', path: ['placeholder'], message: 'placeholder is only allowed on string and number options.' });
  }
  if (field.type !== 'number') {
    if (field.min !== undefined) ctx.addIssue({ code: 'custom', path: ['min'], message: 'min is only allowed on number options.' });
    if (field.max !== undefined) ctx.addIssue({ code: 'custom', path: ['max'], message: 'max is only allowed on number options.' });
    if (field.step !== undefined) ctx.addIssue({ code: 'custom', path: ['step'], message: 'step is only allowed on number options.' });
  } else if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
    ctx.addIssue({ code: 'custom', path: ['min'], message: 'min cannot be greater than max.' });
  }
  if (field.type === 'select') {
    if (!field.choices || field.choices.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['choices'], message: 'select options need at least one choice.' });
    } else if (new Set(field.choices.map((choice) => choice.value)).size !== field.choices.length) {
      ctx.addIssue({ code: 'custom', path: ['choices'], message: 'select choice values must be unique.' });
    }
  } else if (field.choices !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['choices'], message: 'choices is only allowed on select options.' });
  }
  if (field.default !== undefined) {
    if (field.type === 'string' && !isStringDefault(field.default)) {
      ctx.addIssue({ code: 'custom', path: ['default'], message: 'default must be a string for string options.' });
    } else if (isStringDefault(field.default) && !isLiteralOptionText(field.default)) {
      ctx.addIssue({ code: 'custom', path: ['default'], message: `default ${SUBSTITUTION_MESSAGE}` });
    }
    if (field.type === 'boolean' && !isBooleanDefault(field.default)) {
      ctx.addIssue({ code: 'custom', path: ['default'], message: 'default must be a boolean for boolean options.' });
    }
    if (field.type === 'number') {
      if (!isNumberDefault(field.default)) {
        ctx.addIssue({ code: 'custom', path: ['default'], message: 'default must be a number for number options.' });
      } else {
        if (field.min !== undefined && field.default < field.min) {
          ctx.addIssue({ code: 'custom', path: ['default'], message: 'default cannot be less than min.' });
        }
        if (field.max !== undefined && field.default > field.max) {
          ctx.addIssue({ code: 'custom', path: ['default'], message: 'default cannot be greater than max.' });
        }
      }
    }
    if (field.type === 'select') {
      if (!isStringDefault(field.default) || !field.choices?.some((choice) => choice.value === field.default)) {
        ctx.addIssue({ code: 'custom', path: ['default'], message: 'default must match one of the select choices.' });
      }
    }
  }
});

export const openCodePluginContributionObjectSchema = z.object({
  entry: z.string().trim().refine(isSafeAssetPath, {
    message: 'entry must be a relative folder path inside the package.',
  }),
  options: z.array(openCodePluginOptionFieldSchema)
    .max(GUEST_OPENCODE_PLUGIN_OPTIONS_MAX)
    .refine((fields) => new Set(fields.map((field) => field.id)).size === fields.length, {
      message: 'option ids must be unique.',
    })
    .optional(),
}).strict();

export const openCodePluginContributionSchema: z.ZodType<OpenCodePluginContribution> = z.union([
  z.string().trim().refine(isSafeAssetPath),
  openCodePluginContributionObjectSchema,
]);

export const openCodePluginOptionsObjectSchema: z.ZodType<OpenCodePluginOptionsObject> = z.record(
  z.string().refine(isSafePluginOptionKey, { message: 'option key is invalid.' }),
  z.union([z.string(), z.number().finite(), z.boolean()]),
).refine((options) => Object.keys(options).length <= GUEST_OPENCODE_PLUGIN_OPTIONS_MAX, {
  message: `Plugin options hold at most ${GUEST_OPENCODE_PLUGIN_OPTIONS_MAX} fields.`,
}).refine((options) => new TextEncoder().encode(JSON.stringify(options)).byteLength <= GUEST_OPENCODE_PLUGIN_OPTIONS_BYTES_MAX, {
  message: 'Plugin options exceed 64 KiB.',
});

export const openCodePluginOptionsSetPayloadSchema: z.ZodType<GuestOpenCodePluginOptionsUpdate> = z.object({
  options: openCodePluginOptionsObjectSchema.optional(),
  unset: z.array(z.string().refine(isSafePluginOptionKey, { message: 'option key is invalid.' }))
    .max(GUEST_OPENCODE_PLUGIN_OPTIONS_MAX)
    .optional(),
  replace: z.boolean().optional(),
}).strict();

export const openCodePluginOptionsSnapshotSchema: z.ZodType<GuestOpenCodePluginOptionsSnapshot> = z.object({
  options: openCodePluginOptionsObjectSchema,
  secretsSet: z.array(z.string().refine(isSafePluginOptionKey)).max(GUEST_OPENCODE_PLUGIN_OPTIONS_MAX),
  applied: z.boolean().optional(),
}).strict();

export const openCodePluginOptionsResultSchema: z.ZodType<OpenCodePluginOptionsResult> = z.object({
  kind: z.literal('opencode-plugin-options'),
  options: openCodePluginOptionsObjectSchema,
  secretsSet: z.array(z.string().refine(isSafePluginOptionKey)).max(GUEST_OPENCODE_PLUGIN_OPTIONS_MAX),
  applied: z.boolean().optional(),
}).strict();

export type ManifestIssue = {
  path: ReadonlyArray<PropertyKey>;
  code: string;
  message: string;
  errors?: ReadonlyArray<ReadonlyArray<ManifestIssue>>;
};

export const openCodePluginIssueMessage = (issue: ManifestIssue, fieldPath: (path: ReadonlyArray<PropertyKey>) => string): string => {
  const [stringBranch, objectBranch] = issue.code === 'invalid_union' ? (issue.errors ?? []).map((branch) => branch[0]) : [];
  if (stringBranch?.code === 'invalid_type' && objectBranch) return `${fieldPath([...issue.path, ...objectBranch.path])}: ${objectBranch.message}`;
  const field = fieldPath(issue.path);
  if (issue.code === 'custom' || field.startsWith('contributes.opencodePlugin.')) return `${field}: ${issue.message}`;
  return `contributes.opencodePlugin is a plugin folder inside the package, or { entry: "<plugin folder>", options?: [up to ${GUEST_OPENCODE_PLUGIN_OPTIONS_MAX} option fields] }.`;
};
