import { createRequire } from 'node:module';
import { binding } from '../../native.js';
import { withAgentPolicy } from '../enterprise-mode.js';
import { isOverviewFeatureAvailable } from '../overview/feature-flag.js';
import { isPermissionMode } from '../permission-auto-accept/modes.js';
import { sanitizeUsageDisplaySettings } from '../quota/usage-display-settings.js';
import { idleStopSchema } from '../spaces/idle-stop.js';
import { sshHostSchema } from '../spaces/places/ssh-host.js';
import { removeMigratedAttachmentSettings, sanitizeAttachmentSaveMode } from './attachment-save-mode.js';
import { DEFAULT_INPUT_HISTORY_LIMIT, DEFAULT_INPUT_HISTORY_SCOPE, isInputHistoryLimit, isInputHistoryScope } from './input-history-scope.js';
import { sanitizeCustomProviderIcons, sanitizeCustomProviderLogos } from './provider-appearance-settings.js';
import { sanitizeChangesViewSettings } from './settings-changes-view.js';
import { sanitizeChatActivitySettings } from './settings-chat-activity.js';
import { sanitizeChatEnumSettings } from './settings-chat-enums.js';
import { sanitizeDictationSettings } from './settings-dictation.js';
import { sanitizeMachineSettings } from './settings-machines.js';
import { sanitizeOutboundProxySettings } from './settings-outbound-proxy.js';
import { mergePersistedProjects, withProjectMembership } from './settings-projects.js';
import { sanitizeSelectionQuickReplies } from './settings-selection-quick-replies.js';
import { keepOrderedSessionCostAmounts, sanitizeSessionLimitSettings } from './settings-session-limits.js';
import { sanitizeSessionWorkSettings, sessionWorkResponseFields } from './settings-session-work.js';
import { keepOmittedBuiltinSections, sanitizeSidebarSections, sanitizeSidebarSettings } from './settings-sidebar.js';
import { sanitizeTypographySettings } from './settings-typography.js';
import type { createSettingsHelpers as Create, SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';
export { customProviderIcon } from './provider-appearance-settings.js';
export type * from '../../../contracts/lib/settings/settings-helpers.js';

type Fields = Record<string, { computed?: boolean; local?: boolean; owner?: string; secret?: boolean }>;
export const HIDDEN_MODELS_MAX = 1024;
const { fields }: { fields: Fields } = createRequire(import.meta.url)('./settings-registry.json');
const registryKeys = binding<(fields: Fields) => { saved: Set<string>; secret: string[] }>('settings.registryKeys');
const rules = {
  ...registryKeys(fields), withAgentPolicy, isOverviewFeatureAvailable, isPermissionMode, sanitizeUsageDisplaySettings,
  removeMigratedAttachmentSettings, sanitizeAttachmentSaveMode, isInputHistoryLimit, isInputHistoryScope,
  inputHistoryLimit: DEFAULT_INPUT_HISTORY_LIMIT, inputHistoryScope: DEFAULT_INPUT_HISTORY_SCOPE,
  sanitizeCustomProviderIcons, sanitizeCustomProviderLogos, sanitizeChangesViewSettings, sanitizeChatActivitySettings,
  sanitizeChatEnumSettings, sanitizeDictationSettings, sanitizeMachineSettings, sanitizeOutboundProxySettings,
  mergePersistedProjects, withProjectMembership, sanitizeSelectionQuickReplies, keepOrderedSessionCostAmounts,
  sanitizeSessionLimitSettings, sanitizeSessionWorkSettings, sessionWorkResponseFields, keepOmittedBuiltinSections,
  sanitizeSidebarSections, sanitizeSidebarSettings, sanitizeTypographySettings,
  isIdleStop: (value: SettingsDocument[string]) => idleStopSchema.safeParse(value).success,
  readSshHost: (value: SettingsDocument[string]) => sshHostSchema.safeParse(value).data,
};
const create = binding<(api: typeof rules & Parameters<typeof Create>[0]) => ReturnType<typeof Create>>('settings.helpers');

export const isMessageSearchEnabled = (settings: SettingsDocument | null | undefined) => settings?.messageSearchEnabled !== false;
export const createSettingsHelpers: typeof Create = dependencies => create({ ...rules, ...dependencies });
