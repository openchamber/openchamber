import type { Envelope, GuestCall } from './wire.ts';
import type { HostResultPayload, JsonValue } from './contract.ts';

export const GUEST_OPENCODE_PLUGIN_OPTIONS_MAX = 32;
export const GUEST_OPENCODE_PLUGIN_OPTION_ID = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
export const GUEST_OPENCODE_PLUGIN_OPTION_LABEL_MAX = 64;
export const GUEST_OPENCODE_PLUGIN_OPTION_DESCRIPTION_MAX = 240;
export const GUEST_OPENCODE_PLUGIN_OPTION_PLACEHOLDER_MAX = 128;
export const GUEST_OPENCODE_PLUGIN_OPTION_CHOICES_MAX = 32;
export const GUEST_OPENCODE_PLUGIN_OPTION_CHOICE_VALUE_MAX = 128;
export const GUEST_OPENCODE_PLUGIN_OPTION_TYPES = ['string', 'number', 'boolean', 'select'] as const;
export const GUEST_OPENCODE_PLUGIN_OPTIONS_BYTES_MAX = 65_536;
export const GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION = /\{(?:file|env):/;

export type OpenCodePluginOptionType = (typeof GUEST_OPENCODE_PLUGIN_OPTION_TYPES)[number];

export type OpenCodePluginOptionChoice = {
  value: string;
  label: string;
};

export type OpenCodePluginOptionField = {
  id: string;
  label: string;
  type: OpenCodePluginOptionType;
  description?: string;
  placeholder?: string;
  default?: string | number | boolean;
  secret?: true;
  min?: number;
  max?: number;
  step?: number;
  choices?: OpenCodePluginOptionChoice[];
};

export type OpenCodePluginContributionObject = {
  entry: string;
  options?: OpenCodePluginOptionField[];
};

export type OpenCodePluginContribution = string | OpenCodePluginContributionObject;

export type OpenCodePluginOptionValue = string | number | boolean;

export type OpenCodePluginOptionsObject = Record<string, OpenCodePluginOptionValue>;

export type GuestOpenCodePluginOptionsSnapshot = {
  options: OpenCodePluginOptionsObject;
  secretsSet: string[];
  applied?: boolean;
};

export type GuestOpenCodePluginOptionsSetOptions = {
  unset?: string[];
  replace?: boolean;
};

export type GuestOpenCodePluginOptionsUpdate = {
  options?: OpenCodePluginOptionsObject;
  unset?: string[];
  replace?: boolean;
};

export type OpenCodePluginOptionsResult = {
  kind: 'opencode-plugin-options';
  options: OpenCodePluginOptionsObject;
  secretsSet: string[];
  applied?: boolean;
};

export type HostOpenCodePluginOptionsMessage = Envelope & {
  type: 'opencode-plugin-options';
  payload: GuestOpenCodePluginOptionsSnapshot;
};

export type GuestOpenCodePluginOptionsGetMessage = GuestCall<'opencode-plugin-options-get'>;
export type GuestOpenCodePluginOptionsSetMessage = GuestCall<'opencode-plugin-options-set', GuestOpenCodePluginOptionsUpdate>;
export type GuestOpenCodePluginOptionsMessage =
  | GuestOpenCodePluginOptionsGetMessage
  | GuestOpenCodePluginOptionsSetMessage;

export type GuestOpenCodePluginOptionsFeatures = {
  opencodePluginOptions?: true;
};

export type GuestOpenCodePluginOptionsClient = {
  getOpenCodePluginOptions: () => Promise<GuestOpenCodePluginOptionsSnapshot>;
  setOpenCodePluginOptions: (
    options: OpenCodePluginOptionsObject,
    update?: GuestOpenCodePluginOptionsSetOptions,
  ) => Promise<GuestOpenCodePluginOptionsSnapshot>;
  onOpenCodePluginOptions: (listener: (snapshot: GuestOpenCodePluginOptionsSnapshot) => void) => () => void;
};

const RESERVED_OPTION_KEYS: ReadonlySet<string> = new Set(['prototype', 'constructor']);

const isStringPrimitive = (value: JsonValue | undefined): value is string => (
  value !== null && value !== undefined && Object(value) !== value && String(value) === value
);

const isBooleanPrimitive = (value: JsonValue | undefined): value is boolean => value === true || value === false;

const isOptionValue = (value: JsonValue | undefined): value is OpenCodePluginOptionValue => (
  isStringPrimitive(value) || Number.isFinite(value) || isBooleanPrimitive(value)
);

const isContributionObject = (
  value: OpenCodePluginContribution,
): value is OpenCodePluginContributionObject => Object(value) === value;

export const isSafePluginOptionKey = (key: string): boolean => (
  isStringPrimitive(key) && GUEST_OPENCODE_PLUGIN_OPTION_ID.test(key) && !RESERVED_OPTION_KEYS.has(key)
);

export const resolveOpenCodePluginEntry = (
  contribution: OpenCodePluginContribution | undefined,
): string | null => {
  if (!contribution) return null;
  return isContributionObject(contribution) ? contribution.entry : contribution;
};

export const resolveOpenCodePluginOptionFields = (
  contribution: OpenCodePluginContribution | undefined,
): OpenCodePluginOptionField[] => {
  if (!contribution || !isContributionObject(contribution) || !contribution.options) return [];
  return contribution.options;
};

export const resolveOpenCodePluginDefaults = (
  fields: readonly OpenCodePluginOptionField[] | undefined,
) => {
  const defaults: OpenCodePluginOptionsObject = {};
  for (const field of fields ?? []) {
    if (field.default !== undefined && !field.secret) {
      defaults[field.id] = field.default;
    }
  }
  return defaults;
};

const isPlainObject = (
  value: JsonValue | GuestOpenCodePluginOptionsUpdate | undefined,
): value is { [key: string]: JsonValue } => {
  if (value === null || value === undefined || Array.isArray(value) || Object(value) !== value) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
};

export const isOpenCodePluginOptionsObject = (
  value: JsonValue | undefined,
): value is OpenCodePluginOptionsObject => {
  if (!isPlainObject(value)) return false;
  const entries = Object.entries(Object.getOwnPropertyDescriptors(value))
    .filter(([, descriptor]) => descriptor.enumerable);
  if (entries.length > GUEST_OPENCODE_PLUGIN_OPTIONS_MAX) return false;
  if (!entries.every(([key, descriptor]) => 'value' in descriptor && isSafePluginOptionKey(key) && isOptionValue(descriptor.value))) {
    return false;
  }
  return new TextEncoder().encode(JSON.stringify(value)).byteLength <= GUEST_OPENCODE_PLUGIN_OPTIONS_BYTES_MAX;
};

export const isOpenCodePluginOptionsUpdate = (
  value: GuestOpenCodePluginOptionsUpdate | JsonValue | undefined,
): value is GuestOpenCodePluginOptionsUpdate => {
  if (!isPlainObject(value)) return false;
  const descriptors = Object.entries(Object.getOwnPropertyDescriptors(value))
    .filter(([, descriptor]) => descriptor.enumerable);
  for (const [key, descriptor] of descriptors) {
    if (!('value' in descriptor)) return false;
    if (key === 'options') {
      if (descriptor.value !== undefined && !isOpenCodePluginOptionsObject(descriptor.value)) return false;
    } else if (key === 'unset') {
      if (descriptor.value !== undefined) {
        if (!Array.isArray(descriptor.value) || descriptor.value.length > GUEST_OPENCODE_PLUGIN_OPTIONS_MAX) return false;
        if (!descriptor.value.every((entry) => isStringPrimitive(entry) && isSafePluginOptionKey(entry))) return false;
      }
    } else if (key === 'replace') {
      if (descriptor.value !== undefined && !isBooleanPrimitive(descriptor.value)) return false;
    } else {
      return false;
    }
  }
  return true;
};

const isSecretsSet = (value: JsonValue | undefined): value is string[] => (
  Array.isArray(value)
  && value.length <= GUEST_OPENCODE_PLUGIN_OPTIONS_MAX
  && value.every((entry) => isStringPrimitive(entry) && isSafePluginOptionKey(entry))
);

export const isOpenCodePluginOptionsResult = (
  value: HostResultPayload | undefined,
): value is OpenCodePluginOptionsResult => Boolean(
  value
  && 'kind' in value
  && value.kind === 'opencode-plugin-options'
  && isOpenCodePluginOptionsObject(value.options)
  && isSecretsSet(value.secretsSet)
  && (value.applied === undefined || isBooleanPrimitive(value.applied)),
);
