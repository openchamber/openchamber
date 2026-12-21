import { z } from 'zod';
import { GUEST_SETTING_VALUE_MAX } from './contract.ts';
import { PANEL_ID, type OpenChamberContributes } from './manifest.ts';

export const integrationSettingSchema = z.object({
  id: z.string().trim().regex(PANEL_ID),
  label: z.string().trim().min(1),
  secret: z.literal(true).optional(),
});

const settingLabel = z.string().trim().min(1).max(120);
const settingBase = {
  id: z.string().regex(PANEL_ID).max(64).refine((id) => id !== 'constructor' && id !== 'prototype'),
  label: settingLabel,
  description: z.string().trim().min(1).max(500).optional(),
};
const settingField = z.discriminatedUnion('type', [
  z.object({ ...settingBase, type: z.literal('text'), secret: z.literal(true).optional(), default: z.string().max(GUEST_SETTING_VALUE_MAX).optional() }).strict(),
  z.object({ ...settingBase, type: z.literal('boolean'), default: z.boolean().optional() }).strict(),
  z.object({
    ...settingBase, type: z.literal('select'),
    options: z.array(z.object({ value: settingLabel, label: settingLabel }).strict()).min(1).max(50),
    default: settingLabel.optional(),
  }).strict(),
]).refine((field) => {
  if (field.type === 'text') return !field.secret || field.default === undefined;
  if (field.type !== 'select') return true;
  const values = new Set(field.options.map((option) => option.value));
  return values.size === field.options.length && (field.default === undefined || values.has(field.default));
}, { message: 'Secrets cannot have defaults. Select values must be unique and include the default.' });

export const guestSettingsSectionsSchema = z.array(z.object({
  title: settingLabel, fields: z.array(settingField).min(1).max(32),
}).strict()).min(1).max(8).refine((sections) => {
  const ids = sections.flatMap((section) => section.fields.map((field) => field.id));
  return ids.length <= 64 && ids.length === new Set(ids).size;
}, { message: 'Declare at most 64 fields with unique ids across sections.' });

export const checkSettingIds = (contributes: Pick<OpenChamberContributes, 'settings' | 'integration'>, ctx: z.RefinementCtx) => {
  const integrationIds = new Set(contributes.integration?.settings?.map((field) => field.id));
  if (contributes.settings?.some((section) => section.fields.some((field) => integrationIds.has(field.id)))) {
    ctx.addIssue({ code: 'custom', path: ['settings'], message: 'Field ids must differ from integration.settings ids.' });
  }
};
