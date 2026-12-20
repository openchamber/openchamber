import { z, type ZodType } from 'zod';

import type { ProjectEntry } from '@/lib/api/types';
import { isCustomProviderIcon, type CustomProviderIcon } from '@/lib/customProviderIcons';
import { customProviderLogoSchema, type CustomProviderLogo } from '@/lib/customProviderLogos';
import { createProjectIdFromPath } from '@/lib/projectId';
import { normalizePath } from '@/lib/pathNormalization';
import type { NotificationInboxFilter } from '@/lib/notificationInboxFilter';

export type SettingsParser<T> = (value: unknown, raw: SettingsRawDocument) => T | undefined;

export type SettingsRawDocument = Readonly<Record<string, unknown>>;

export type ModelRef = { providerID: string; modelID: string };

export type NotificationTemplates = {
  completion: { title: string; message: string };
  error: { title: string; message: string };
  question: { title: string; message: string };
  subtask: { title: string; message: string };
  workDone: { title: string; message: string };
  waitingOnYou: { title: string; message: string };
};

export type UsageModelGroups = Record<string, {
  customGroups?: Array<{ id: string; label: string; models: string[]; order: number }>;
  modelAssignments?: Record<string, string>;
  renamedGroups?: Record<string, string>;
}>;

export type ManagedRemoteTunnelPreset = { id: string; name: string; hostname: string };

export type SkillCatalogConfig = {
  id: string;
  label: string;
  source: string;
  subpath?: string;
  gitIdentityId?: string;
};

export const fromSchema = <T>(schema: ZodType<T>): SettingsParser<T> => (value) => {
  const result = schema.safeParse(value);
  return result.success ? result.data : undefined;
};

const finiteNumber = z.number().refine(Number.isFinite);
const trimmed = z.string().transform((value) => value.trim());
const nonEmptyTrimmed = trimmed.pipe(z.string().min(1));
const looseObject = z.record(z.string(), z.unknown());

export const parseBoolean = fromSchema(z.boolean());

export const parseNonEmptyString = fromSchema(z.string().min(1));

export const parseTrimmedString = fromSchema(trimmed);

export const parseNonEmptyTrimmedString = fromSchema(nonEmptyTrimmed);

export const parseTextUpTo = (maxLength: number): SettingsParser<string> => fromSchema(z.string().max(maxLength));

export const parseTrimmedStringUpTo = (maxLength: number): SettingsParser<string> => fromSchema(
  trimmed.transform((value) => value.slice(0, maxLength)),
);

export const parseOneOf = <const T extends readonly [string, ...string[]]>(options: T): SettingsParser<T[number]> => fromSchema(
  trimmed.pipe(z.enum(options)),
);

export const parseFiniteNumber = fromSchema(finiteNumber);

export const parseIntegerInRange = (min: number, max: number): SettingsParser<number> => fromSchema(
  finiteNumber.transform((value) => Math.max(min, Math.min(max, Math.round(value)))),
);

export const parseIntegerAtLeast = (min: number): SettingsParser<number> => fromSchema(
  finiteNumber.transform((value) => Math.max(min, Math.round(value))),
);

export const parsePositiveInteger = fromSchema(finiteNumber.positive().transform(Math.floor));

export const parsePositiveNumber = fromSchema(finiteNumber.positive());

export const parseNullableFiniteNumber = fromSchema(z.union([z.null(), finiteNumber]));

export const parseNullableTrimmedPath = fromSchema(
  z.union([z.null(), trimmed.transform((value) => (value.length > 0 ? value : null))]),
);

export const parseNullableTrimmedString = fromSchema(z.union([z.null(), trimmed]));

const stringEntries = z.array(z.unknown()).transform((entries) => entries.filter((entry) => z.string().min(1).safeParse(entry).success));

export const parseStringSet = fromSchema(stringEntries.transform((entries) => Array.from(new Set(entries.map(String)))));

export const parseStringList = fromSchema(stringEntries.transform((entries) => entries.map(String)));

const stringListRecord = looseObject.transform((record) => {
  const result: Record<string, string[]> = {};
  for (const [key, entries] of Object.entries(record)) {
    const parsed = z.array(z.unknown()).safeParse(entries);
    if (parsed.success) {
      result[key] = parsed.data.filter((entry) => z.string().safeParse(entry).success).map(String);
    }
  }
  return result;
});

export const parseStringRecordOfStringLists = fromSchema(
  stringListRecord.pipe(z.record(z.string(), z.array(z.string())).refine((record) => Object.keys(record).length > 0)),
);

export const parseCustomProviderIcons: SettingsParser<Record<string, CustomProviderIcon>> = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result: Record<string, CustomProviderIcon> = {};
  for (const [providerID, icon] of Object.entries(value)) {
    const normalizedProviderID = providerID.trim();
    if (normalizedProviderID && isCustomProviderIcon(icon)) result[normalizedProviderID] = icon;
  }
  return result;
};

export const parseCustomProviderLogos = fromSchema(looseObject.transform((record) => {
  const result: Record<string, CustomProviderLogo> = {};
  for (const [providerID, logo] of Object.entries(record)) {
    const normalizedProviderID = providerID.trim();
    const parsed = customProviderLogoSchema.safeParse(logo);
    if (normalizedProviderID && parsed.success) result[normalizedProviderID] = parsed.data;
  }
  return result;
}));

const modelRefSchema = z.object({
  providerID: nonEmptyTrimmed,
  modelID: nonEmptyTrimmed,
});

export const parseModelRefs = (limit: number): SettingsParser<ModelRef[]> => fromSchema(
  z.array(z.unknown()).transform((entries) => {
    const result: ModelRef[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      const parsed = modelRefSchema.safeParse(entry);
      if (!parsed.success) continue;
      const key = `${parsed.data.providerID}/${parsed.data.modelID}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(parsed.data);
      if (result.length >= limit) break;
    }
    return result;
  }),
);

export const parseRecentEfforts = fromSchema(
  looseObject.transform((record) => {
    const result: Record<string, string[]> = {};
    for (const [key, variants] of Object.entries(record)) {
      if (!key) continue;
      const parsed = stringEntries.safeParse(variants);
      if (!parsed.success) continue;
      const unique = Array.from(new Set(parsed.data.map(String)));
      if (unique.length > 0) result[key] = unique.slice(0, 5);
    }
    return Object.keys(result).length > 0 || Object.keys(record).length === 0 ? result : null;
  }).pipe(z.record(z.string(), z.array(z.string()))),
);

export const parseLastUsedEfforts = fromSchema(
  looseObject.transform((record) => {
    const result: Record<string, string | null> = {};
    for (const [key, effort] of Object.entries(record)) {
      const normalizedKey = key.trim();
      if (!normalizedKey) continue;
      if (effort === null) {
        result[normalizedKey] = null;
        continue;
      }
      const parsed = nonEmptyTrimmed.safeParse(effort);
      if (parsed.success) result[normalizedKey] = parsed.data;
    }
    return Object.keys(result).length > 0 || Object.keys(record).length === 0 ? result : null;
  }).pipe(z.record(z.string(), z.string().nullable())),
);

export const parseShortcutOverrides = fromSchema(
  looseObject.transform((record) => {
    const result: Record<string, string> = {};
    for (const [key, combo] of Object.entries(record)) {
      const normalizedKey = key.trim();
      const normalizedCombo = nonEmptyTrimmed.safeParse(combo);
      if (!normalizedKey || !normalizedCombo.success) continue;
      result[normalizedKey] = normalizedCombo.data;
    }
    return result;
  }),
);

const DEFAULT_NOTIFICATION_TEMPLATES: NotificationTemplates = {
  completion: { title: 'Task Complete', message: 'Your task has finished.' },
  error: { title: 'Error Occurred', message: 'An error occurred while processing your task.' },
  question: { title: 'Input Needed', message: 'Please provide input to continue.' },
  subtask: { title: 'Subtask Complete', message: 'A subtask has finished.' },
  workDone: { title: '', message: '' },
  waitingOnYou: { title: '', message: '' },
};

const notificationTemplateSchema = z.object({
  title: z.string().catch(''),
  message: z.string().catch(''),
});

export const parseNotificationTemplates = fromSchema(
  looseObject.transform((record) => {
    const read = (key: keyof NotificationTemplates) => {
      const parsed = notificationTemplateSchema.safeParse(record[key]);
      return parsed.success ? parsed.data : undefined;
    };
    const completion = read('completion');
    const error = read('error');
    const question = read('question');
    const subtask = read('subtask');
    const workDone = read('workDone');
    const waitingOnYou = read('waitingOnYou');
    if (!completion && !error && !question && !subtask && !workDone && !waitingOnYou) return undefined;
    return {
      completion: completion ?? DEFAULT_NOTIFICATION_TEMPLATES.completion,
      error: error ?? DEFAULT_NOTIFICATION_TEMPLATES.error,
      question: question ?? DEFAULT_NOTIFICATION_TEMPLATES.question,
      subtask: subtask ?? DEFAULT_NOTIFICATION_TEMPLATES.subtask,
      workDone: workDone ?? DEFAULT_NOTIFICATION_TEMPLATES.workDone,
      waitingOnYou: waitingOnYou ?? DEFAULT_NOTIFICATION_TEMPLATES.waitingOnYou,
    };
  }).pipe(z.custom<NotificationTemplates>((value) => value !== undefined)),
);

export const parseNotificationInboxFilterSetting = fromSchema(
  looseObject.transform((record) => {
    const readBoolean = (key: keyof NotificationInboxFilter): boolean | undefined => {
      const parsed = z.boolean().safeParse(record[key]);
      return parsed.success ? parsed.data : undefined;
    };
    const sessionFinished = readBoolean('sessionFinished');
    const sessionError = readBoolean('sessionError');
    const sessionSubtask = readBoolean('sessionSubtask');
    const permissionQuestion = readBoolean('permissionQuestion');
    const appErrorWarning = readBoolean('appErrorWarning');
    const info = readBoolean('info');
    const success = readBoolean('success');
    if (
      sessionFinished === undefined && sessionError === undefined && sessionSubtask === undefined
      && permissionQuestion === undefined && appErrorWarning === undefined && info === undefined && success === undefined
    ) return undefined;
    return {
      sessionFinished: sessionFinished ?? true,
      sessionError: sessionError ?? true,
      sessionSubtask: sessionSubtask ?? false,
      permissionQuestion: permissionQuestion ?? true,
      appErrorWarning: appErrorWarning ?? true,
      info: info ?? false,
      success: success ?? false,
    };
  }).pipe(z.custom<NotificationInboxFilter>((value) => value !== undefined)),
);

const stringMap = looseObject.transform((record) => Object.fromEntries(
  Object.entries(record).flatMap(([key, value]) => {
    const parsed = z.string().safeParse(value);
    return parsed.success ? [[key, parsed.data] as const] : [];
  }),
));

const customGroupSchema = z.object({
  id: z.unknown().transform((value) => String(value ?? '')),
  label: z.unknown().transform((value) => String(value ?? '')),
  models: z.array(z.unknown()).transform((models) => models.filter((model) => z.string().safeParse(model).success).map(String)).catch([]),
  order: z.number().catch(0),
});

export const parseUsageModelGroups = fromSchema(
  looseObject.transform((record) => {
    const result: UsageModelGroups = {};
    for (const [providerId, config] of Object.entries(record)) {
      const parsedConfig = looseObject.safeParse(config);
      if (!parsedConfig.success) continue;
      const providerConfig: UsageModelGroups[string] = {};
      const customGroups = z.array(z.unknown()).safeParse(parsedConfig.data.customGroups);
      if (customGroups.success) {
        providerConfig.customGroups = customGroups.data.flatMap((group) => {
          const parsed = customGroupSchema.safeParse(group);
          return parsed.success ? [parsed.data] : [];
        });
      }
      const modelAssignments = stringMap.safeParse(parsedConfig.data.modelAssignments);
      if (modelAssignments.success) providerConfig.modelAssignments = modelAssignments.data;
      const renamedGroups = stringMap.safeParse(parsedConfig.data.renamedGroups);
      if (renamedGroups.success) providerConfig.renamedGroups = renamedGroups.data;
      if (Object.keys(providerConfig).length > 0) result[providerId] = providerConfig;
    }
    return result;
  }).refine((record) => Object.keys(record).length > 0),
);

const managedRemoteTunnelPresetSchema = z.object({
  id: nonEmptyTrimmed,
  name: nonEmptyTrimmed,
  hostname: nonEmptyTrimmed.transform((value) => value.toLowerCase()),
});

export const parseManagedRemoteTunnelPresets = fromSchema(
  z.array(z.unknown()).transform((entries) => {
    const result: ManagedRemoteTunnelPreset[] = [];
    const seenIds = new Set<string>();
    const seenHostnames = new Set<string>();
    for (const entry of entries) {
      const parsed = managedRemoteTunnelPresetSchema.safeParse(entry);
      if (!parsed.success) continue;
      if (seenIds.has(parsed.data.id) || seenHostnames.has(parsed.data.hostname)) continue;
      seenIds.add(parsed.data.id);
      seenHostnames.add(parsed.data.hostname);
      result.push(parsed.data);
    }
    return result;
  }),
);

export const parseManagedRemoteTunnelPresetTokens = fromSchema(
  looseObject.transform((record) => {
    const result: Record<string, string> = {};
    for (const [key, token] of Object.entries(record)) {
      const id = key.trim();
      const parsedToken = nonEmptyTrimmed.safeParse(token);
      if (!id || !parsedToken.success) continue;
      result[id] = parsedToken.data;
    }
    return result;
  }).refine((record) => Object.keys(record).length > 0),
);

const skillCatalogSchema = z.object({
  id: nonEmptyTrimmed,
  label: nonEmptyTrimmed,
  source: nonEmptyTrimmed,
  subpath: z.string().optional().catch(undefined),
  gitIdentityId: trimmed.optional().catch(undefined),
});

export const parseSkillCatalogs = fromSchema(
  z.array(z.unknown()).transform((entries) => {
    const result: SkillCatalogConfig[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      const parsed = skillCatalogSchema.safeParse(entry);
      if (!parsed.success || seen.has(parsed.data.id)) continue;
      seen.add(parsed.data.id);
      const catalog: SkillCatalogConfig = { id: parsed.data.id, label: parsed.data.label, source: parsed.data.source };
      if (parsed.data.subpath) catalog.subpath = parsed.data.subpath;
      if (parsed.data.gitIdentityId) catalog.gitIdentityId = parsed.data.gitIdentityId;
      result.push(catalog);
    }
    return result;
  }),
);

const HEX_COLOR_PATTERN = /^#(?:[\da-fA-F]{3}|[\da-fA-F]{6})$/;

const nonNegativeFinite = finiteNumber.nonnegative();

const projectEntrySchema = z.object({
  path: nonEmptyTrimmed,
  membershipVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional().catch(undefined),
  label: nonEmptyTrimmed.optional().catch(undefined),
  labelSource: z.enum(['auto', 'manual']).optional().catch(undefined),
  icon: nonEmptyTrimmed.optional().catch(undefined),
  iconImage: z.union([
    z.null(),
    z.object({
      mime: nonEmptyTrimmed,
      updatedAt: nonNegativeFinite.transform(Math.round).pipe(z.number().positive()),
      source: z.enum(['custom', 'auto']),
    }),
  ]).optional().catch(undefined),
  color: nonEmptyTrimmed.optional().catch(undefined),
  iconBackground: z.union([
    z.null(),
    trimmed.pipe(z.string().regex(HEX_COLOR_PATTERN)).transform((value) => value.toLowerCase()),
  ]).optional().catch(undefined),
  addedAt: nonNegativeFinite.optional().catch(undefined),
  lastOpenedAt: nonNegativeFinite.optional().catch(undefined),
  sidebarCollapsed: z.boolean().optional().catch(undefined),
  // external: #3552 Per-project model defaults must stay in this schema; omitting them stripped them from every settings response, so the store replaced the project list and reset the rename form mid-typing.
  defaultModel: nonEmptyTrimmed.optional().catch(undefined),
  defaultAgent: nonEmptyTrimmed.optional().catch(undefined),
  defaultVariant: nonEmptyTrimmed.optional().catch(undefined),
});

export const parseProjects = fromSchema(
  z.array(z.unknown()).transform((entries) => {
    const result: ProjectEntry[] = [];
    const seenIds = new Set<string>();
    const seenPaths = new Set<string>();
    for (const entry of entries) {
      const parsed = projectEntrySchema.safeParse(entry);
      if (!parsed.success) continue;
      const normalizedPath = normalizePath(parsed.data.path);
      if (!normalizedPath) continue;
      const id = createProjectIdFromPath(normalizedPath);
      if (!id || seenIds.has(id) || seenPaths.has(normalizedPath)) continue;
      seenIds.add(id);
      seenPaths.add(normalizedPath);

      const project: ProjectEntry = { id, path: normalizedPath };
      if (parsed.data.membershipVersion !== undefined) project.membershipVersion = parsed.data.membershipVersion;
      if (parsed.data.label) project.label = parsed.data.label;
      if (parsed.data.label && parsed.data.labelSource) project.labelSource = parsed.data.labelSource;
      if (parsed.data.icon) project.icon = parsed.data.icon;
      if (parsed.data.iconImage !== undefined) project.iconImage = parsed.data.iconImage;
      if (parsed.data.color) project.color = parsed.data.color;
      if (parsed.data.iconBackground !== undefined) project.iconBackground = parsed.data.iconBackground;
      if (parsed.data.addedAt !== undefined) project.addedAt = parsed.data.addedAt;
      if (parsed.data.lastOpenedAt !== undefined) project.lastOpenedAt = parsed.data.lastOpenedAt;
      if (parsed.data.defaultModel) project.defaultModel = parsed.data.defaultModel;
      if (parsed.data.defaultAgent) project.defaultAgent = parsed.data.defaultAgent;
      if (parsed.data.defaultVariant) project.defaultVariant = parsed.data.defaultVariant;
      if (parsed.data.sidebarCollapsed !== undefined) project.sidebarCollapsed = parsed.data.sidebarCollapsed;
      result.push(project);
    }
    return result;
  }).refine((projects) => projects.length > 0),
);

const followUpBehaviorSchema = z.enum(['steer', 'queue']);

export const parseFollowUpBehavior: SettingsParser<'steer' | 'queue'> = (value, raw) => {
  const direct = followUpBehaviorSchema.safeParse(value);
  if (direct.success) return direct.data;
  if (value === 'immediate') return 'steer';
  const legacy = z.boolean().safeParse(raw.queueModeEnabled);
  if (!legacy.success) return undefined;
  return legacy.data ? 'queue' : 'steer';
};

const chatWidthSchema = z.enum(['default', 'wider', 'full']);

export const parseChatWidth: SettingsParser<'default' | 'wider' | 'full'> = (value, raw) => {
  const direct = chatWidthSchema.safeParse(value);
  if (direct.success) return direct.data;
  const legacy = z.boolean().safeParse(raw.wideChatLayoutEnabled);
  if (!legacy.success) return undefined;
  return legacy.data ? 'full' : 'default';
};

export const parseKeepEarlierReplies: SettingsParser<boolean> = (value, raw) => {
  const direct = z.boolean().safeParse(value);
  if (direct.success) return direct.data;
  return raw.activityRenderMode === 'text' && raw.chatRenderMode !== 'sorted' ? true : undefined;
};

export const parseSttProvider = fromSchema(
  trimmed.pipe(z.enum(['local', 'openai-compatible', 'opencode', 'server', 'browser', 'wasm'])).transform((provider): 'local' | 'openai-compatible' | 'opencode' => {
    if (provider === 'server') return 'openai-compatible';
    if (provider === 'browser' || provider === 'wasm') return 'local';
    return provider;
  }),
);

export const parseDesktopWindowControlsPosition = fromSchema(
  trimmed.pipe(z.enum(['left', 'right', 'auto'])).transform((mode): 'left' | 'right' => (mode === 'left' ? 'left' : 'right')),
);

export const parsePwaAppName = fromSchema(
  trimmed.transform((value) => value.replace(/\s+/g, ' ').slice(0, 64)),
);

export const parseTerminalShells = <T extends string>(isShell: (value: string) => value is T): SettingsParser<T[]> => fromSchema(
  z.array(z.unknown()).transform((entries) => {
    const shells: T[] = [];
    for (const entry of entries) {
      const parsed = trimmed.transform((value) => value.toLowerCase()).safeParse(entry);
      if (parsed.success && isShell(parsed.data) && !shells.includes(parsed.data)) shells.push(parsed.data);
    }
    return shells;
  }),
);

export const parseGuarded = <T>(isValid: (value: unknown) => value is T): SettingsParser<T> => fromSchema(
  z.custom<T>(isValid),
);

export const mapParser = <A, B>(parser: SettingsParser<A>, map: (value: A) => B | undefined): SettingsParser<B> => (value, raw) => {
  const parsed = parser(value, raw);
  return parsed === undefined ? undefined : map(parsed);
};
