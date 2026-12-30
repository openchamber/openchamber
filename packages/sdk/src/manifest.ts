import type { OpenChamberManifestApiVersion } from './api-version.ts';
import type { DeclaredGuestCapability } from './capabilities.ts';
import type { GuestInlineWidgetContribution } from './inline-widgets.ts';
import type { SourceControlCapabilities } from './source-control-capabilities.ts';
import type { TrackerCapabilities } from './tracker-capabilities.ts';
export type { TrackerCapabilities } from './tracker-capabilities.ts';
import type { ParseManifestErrorCode } from './parse-errors.ts';
export type { ParseManifestErrorCode } from './parse-errors.ts';
import type { TrackerAuth } from './tracker-auth.ts';
export type { TrackerAuth, TrackerOAuth, TrackerTokenAuth } from './tracker-auth.ts';
import type { FileEditorContribution } from './file-editor.ts';
import { GUEST_STATUS_SOURCE_INTERVAL_DEFAULT, type StatusSectionSource } from './status-view.ts';
import type { PublicSessionEvents, SessionEventsContribution } from './session-events.ts';
import type { ServiceScheduleEntry } from './service-host.ts';
import type { WaitContribution } from './waits.ts';
import type { GuestToolAccent, GuestToolContribution } from './tool-presentation-schemas.ts';
export type { GuestToolAccent, GuestToolContribution, GuestToolFrame } from './tool-presentation-schemas.ts';
export { GUEST_TOOL_PAYLOAD_MAX } from './contract.ts';
import type { OpenCodePluginContribution } from './opencode-plugin.ts';

export const PANEL_ID = /^[a-z][a-z0-9-]*$/;

export type PanelContribution = {
  id: string;
  name: string;
  icon: string;
  entry?: string;
  dock?: GuestSurfaceDock;
  size?: number;
  mobile?: true;
};

export const GUEST_SURFACE_DOCKS = ['top', 'bottom', 'left', 'right'] as const;
export type GuestSurfaceDock = (typeof GUEST_SURFACE_DOCKS)[number];
export const GUEST_SURFACE_DOCK_DEFAULT: GuestSurfaceDock = 'top';
export const GUEST_SURFACE_DOCK_SIZE_DEFAULT = 40;
export const GUEST_SURFACE_DOCK_SIZE_MIN = 24;
export const GUEST_SURFACE_DOCK_SIZE_MAX = 480;

export type BackgroundContribution = {
  entry: string;
};

export type AttachMode = 'panel' | 'dialog';

export type AttachContributionObject = {
  mode: AttachMode;
  entry?: string;
};

export type AttachContribution = boolean | AttachMode | AttachContributionObject;

export type PageContribution = true | { entry: string; title?: string; mobile?: true };

export type StatusSectionContribution = true | {
  entry?: string;
  source?: StatusSectionSource;
  title?: string;
  height?: number;
  defaultExpanded?: boolean;
  requiresProject?: boolean;
};

export const GUEST_STATUS_SECTION_TITLE_MAX = 60;
export const GUEST_STATUS_SECTION_HEIGHT_MIN = 24;
export const GUEST_STATUS_SECTION_HEIGHT_MAX = 480;
export const GUEST_STATUS_SECTION_HEIGHT_DEFAULT = 120;

export type GuestActionWhere = 'message' | 'session' | 'selection' | 'file' | 'diff';
export type GuestActionRole = 'user' | 'assistant';
export type GuestActionPayload = 'messages';

export const GUEST_ACTIONS_MAX = 8;
export const GUEST_ACTION_LABEL_MAX = 40;
export const GUEST_COMMANDS_MAX = 8;
export const GUEST_COMMAND_DESCRIPTION_MAX = 80;
export const GUEST_COMMAND_NAME = /^[a-z][a-z0-9-]{0,23}$/;

export type GuestActionContribution = {
  id: string;
  label: string;
  icon?: string;
  where: GuestActionWhere;
  mode?: 'open' | 'background';
  roles?: GuestActionRole[];
  payload?: GuestActionPayload[];
  display?: 'label' | 'icon' | 'both';
};

export type GuestCommandContribution = {
  name: string;
  description?: string;
};

export const GUEST_PROVIDER_LOGOS_MAX = 256;
export const GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;

export const GUEST_TOOLS_MAX = 16;
export const GUEST_TOOL_MATCH_MAX = 128;
export const GUEST_TOOL_MATCH = /^[A-Za-z0-9_.:-]+\*?$/;
export const GUEST_TOOL_NAME_MAX = 40;
export const GUEST_TOOL_TEMPLATE_MAX = 200;
export const GUEST_TOOL_TEMPLATE_VALUE_MAX = 200;
export const GUEST_TOOL_LANGUAGE_MAX = 32;
export const GUEST_TOOL_COLUMNS_MAX = 16;
export const GUEST_TOOL_COLUMN_MAX = 64;

export const GUEST_TOOL_CARD_FIELDS_MAX = 8;
export const GUEST_TOOL_CARD_TONES_MAX = 16;
export const GUEST_TOOL_CARD_TONE_KEY_MAX = 64;
export const GUEST_TOOL_CARD_URL_MAX = 2048;

export const GUEST_TOOL_OUTPUTS = ['auto', 'text', 'json', 'markdown', 'code', 'table', 'card', 'frame'] as const;

export type GuestToolOutput = (typeof GUEST_TOOL_OUTPUTS)[number];

export const GUEST_TONES = ['neutral', 'info', 'success', 'warning', 'error'] as const;

export type GuestTone = (typeof GUEST_TONES)[number];

export const GUEST_TOOL_TEMPLATE_ROOTS = ['input', 'output', 'metadata'] as const;

export const guestToolPlaceholderPattern = (roots: readonly string[]): RegExp => (
  new RegExp(`\\{(${roots.join('|')})((?:\\.[A-Za-z0-9_-]+)*)\\}`, 'g')
);

export const GUEST_TOOL_CARD_TEMPLATE_ROOTS = ['input', 'output', 'metadata', 'settings'] as const;

export const guestToolLinkSettingIds = (tools: readonly GuestToolContribution[] | undefined): string[] => {
  const ids = new Set<string>();
  for (const tool of tools ?? []) {
    for (const match of (tool.card?.link?.url ?? '').matchAll(guestToolPlaceholderPattern(['settings']))) {
      if (match[2]) ids.add(match[2].slice(1));
    }
  }
  return [...ids];
};

export type GuestToolCard = {
  label?: string;
  title?: string;
  status?: { value: string; tones?: Record<string, GuestTone> };
  fields?: { label: string; value: string }[];
  link?: { label: string; url: string }; open?: { label: string; item: string };
};

export type GuestSettingField = { id: string; label: string; description?: string } & (
  | { type: 'text'; secret?: true; default?: string }
  | { type: 'boolean'; default?: boolean }
  | { type: 'select'; options: { value: string; label: string }[]; default?: string }
);

export type GuestSettingsSection = { title: string; fields: GuestSettingField[] };

export type IntegrationSettingField = {
  id: string;
  label: string;
  secret?: true;
};

export type IntegrationOAuthAccount = {
  path: string;
  name: string;
};

export type IntegrationOAuth = {
  authorizeUrl: string;
  tokenUrl: string;
  apiOrigin: string;
  scopes?: string[];
  account?: IntegrationOAuthAccount;
};

export type IntegrationTokenScheme = 'raw' | 'bearer' | 'basic';

export type IntegrationToken = {
  apiOrigin: string;
  account?: IntegrationOAuthAccount;
  scheme?: IntegrationTokenScheme;
  usernameLabel?: string;
};

export type IntegrationHostProvider = 'linear';

export type IntegrationHost = {
  provider: IntegrationHostProvider;
};

export type IntegrationAuth = 'oauth' | 'token' | 'host';

export type GuestAuthorization = 'bearer' | 'basic' | 'header';

export type ResolvedGuestApi = {
  apiOrigin: string;
  account?: IntegrationOAuthAccount;
  authorization: GuestAuthorization;
};

export const HOST_LINEAR_API_ORIGIN = 'https://api.linear.app';

export type IntegrationContribution = {
  name: string;
  description: string;
  oauth?: IntegrationOAuth;
  token?: IntegrationToken;
  host?: IntegrationHost;
  settings?: IntegrationSettingField[];
};

export type PublicIntegrationToken = {
  scheme: IntegrationTokenScheme;
  usernameLabel?: string;
};

export type PublicIntegration = {
  name: string;
  description: string;
  auth: IntegrationAuth;
  token?: PublicIntegrationToken;
  apiOrigin?: string;
  settings?: IntegrationSettingField[];
};

export const resolveIntegrationAuth = (
  integration: Pick<IntegrationContribution, 'oauth' | 'token' | 'host'>,
): IntegrationAuth | null => {
  const kinds = [Boolean(integration.oauth), Boolean(integration.token), Boolean(integration.host)]
    .filter(Boolean).length;
  if (kinds !== 1) {
    return null;
  }
  if (integration.host) return 'host';
  return integration.oauth ? 'oauth' : 'token';
};

const resolveTokenAuthorization = (scheme: IntegrationTokenScheme | undefined): GuestAuthorization => {
  if (scheme === 'bearer' || scheme === 'basic') {
    return scheme;
  }
  return 'header';
};

export const resolveIntegrationApi = (
  integration: IntegrationContribution,
): ResolvedGuestApi | null => {
  if (integration.oauth) {
    return {
      apiOrigin: integration.oauth.apiOrigin,
      account: integration.oauth.account,
      authorization: 'bearer',
    };
  }
  if (integration.token) {
    return {
      apiOrigin: integration.token.apiOrigin,
      account: integration.token.account,
      authorization: resolveTokenAuthorization(integration.token.scheme),
    };
  }
  if (integration.host?.provider === 'linear') {
    return {
      apiOrigin: HOST_LINEAR_API_ORIGIN,
      authorization: 'bearer',
    };
  }
  return null;
};

export type SocketPlatform = 'linux' | 'darwin' | 'win32';

export type SocketBinding = {
  id: string;
  candidatesByPlatform: Partial<Record<SocketPlatform, string[]>>;
};

export type ServicePermissions = {
  sockets?: SocketBinding[];
  exec?: string[];
};

export type PublicServicePermissions = {
  sockets?: string[];
  exec?: string[];
};

export type PublicSocketBinding = {
  id: string;
  candidates: string[];
  resolved: string | null;
  override: string | null;
};

export const GUEST_SERVICE_PROVIDES = ['browser', 'source-control', 'notifications', 'tracker', 'quota', 'opencode'] as const;
export type GuestServiceProvides = (typeof GUEST_SERVICE_PROVIDES)[number];

export const SOURCE_CONTROL_GUEST_ID_MAX = 28;
export const sourceControlProviderIdOf = (guestId: string): string => `ext-${guestId}`;

export const NOTIFICATIONS_GUEST_ID_MAX = 28;
export const notificationProviderIdOf = (guestId: string): string => `ext-${guestId}`;

export type NotificationsContribution = {
  label: string;
  instances: { kind: 'fixed'; origin: string } | { kind: 'user'; label: string; placeholder?: string };
  token: {
    header: 'authorization' | 'private-token';
    scheme: 'bearer' | 'token' | 'basic' | 'none';
    username?: boolean;
    scopes?: string[];
    createPath?: string;
  };
};

export type PublicNotifications = {
  label: string;
  instances: { kind: 'fixed'; origin: string } | { kind: 'user'; label: string; placeholder?: string };
  token: { scheme: 'bearer' | 'token' | 'basic' | 'none'; username: boolean; scopes: string[]; createPath?: string };
};

export const toPublicNotifications = (contribution: NotificationsContribution): PublicNotifications => {
  const token: PublicNotifications['token'] = {
    scheme: contribution.token.scheme,
    username: contribution.token.username === true,
    scopes: [...(contribution.token.scopes ?? [])],
  };
  if (contribution.token.createPath) token.createPath = contribution.token.createPath;
  return { label: contribution.label, instances: { ...contribution.instances }, token };
};

export const QUOTA_GUEST_ID_MAX = 28;
export const quotaProviderIdOf = (guestId: string): string => `ext-${guestId}`;
export const QUOTA_PROVIDERS_MAX = 16;
export const OPENCODE_PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const isOpenCodeProviderId = (value: string): boolean => OPENCODE_PROVIDER_ID.test(value);

export type QuotaContribution = {
  providers: string[];
};

export type PublicQuota = {
  providers: string[];
};

export const toPublicQuota = (contribution: QuotaContribution): PublicQuota => ({ providers: [...contribution.providers] });

export const TRACKER_GUEST_ID_MAX = 28;
export const trackerProviderIdOf = (guestId: string): string => `ext-${guestId}`;

export const TRACKER_URL_TEMPLATES_MAX = 8;
export const TRACKER_URL_TEMPLATE_MAX = 256;
export const TRACKER_URL_TOKENS = ['{id}', '{segment}', '{segments+}'] as const;
const TRACKER_URL_TEMPLATE_LITERAL = /^[A-Za-z0-9._~-]+$/;
const TRACKER_URL_TOKEN_SET: ReadonlySet<string> = new Set(TRACKER_URL_TOKENS);
const TRACKER_QUERY_TEMPLATE = /^([A-Za-z0-9_.-]{1,64})=\{id\}$/;

export const isTrackerUrlTemplate = (value: string): boolean => {
  if (!value.startsWith('/') || value.length > TRACKER_URL_TEMPLATE_MAX) return false;
  const queryAt = value.indexOf('?');
  const pathPart = queryAt === -1 ? value : value.slice(0, queryAt);
  const queryPart = queryAt === -1 ? null : value.slice(queryAt + 1);
  const segments = pathPart === '/' ? [] : pathPart.slice(1).split('/');
  if (segments.some((segment) => segment === '.' || segment === '..')) return false;
  if (segments.some((segment) => !TRACKER_URL_TOKEN_SET.has(segment) && !TRACKER_URL_TEMPLATE_LITERAL.test(segment))) return false;
  const count = (token: string) => segments.filter((segment) => segment === token).length;
  if (count('{segments+}') > 1) return false;
  if (queryPart === null) return count('{id}') === 1;
  return TRACKER_QUERY_TEMPLATE.test(queryPart) && count('{id}') === 0;
};

export const TRACKER_BASE_STATE_FILTERS = ['open', 'all'] as const;
export const TRACKER_STATE_FILTERS_MAX = 16;

export const TRACKER_IDENTIFIER_KINDS = ['key-number', 'number', 'short-code'] as const;
export type TrackerIdentifierKind = (typeof TRACKER_IDENTIFIER_KINDS)[number];

export type TrackerContribution = {
  wire: 1;
  label: string;
  instances: { kind: 'fixed'; origin: string } | { kind: 'user'; label: string; placeholder?: string };
  auth: TrackerAuth;
  capabilities: TrackerCapabilities;
  stateFilters: string[];
  identifier: TrackerIdentifierKind;
  urls: { item: string[] };
};

export type PublicTracker = {
  label: string;
  instances: { kind: 'fixed'; origin: string } | { kind: 'user'; label: string; placeholder?: string };
  authMethods: Array<'oauth' | 'token'>;
  token?: { scheme: 'bearer' | 'token' | 'basic' | 'none'; username: boolean; scopes: string[]; createPath?: string };
  oauth?: { scopes: string[] };
  login?: { hint: string };
};

export const toPublicTracker = (contribution: TrackerContribution): PublicTracker => {
  const view: PublicTracker = {
    label: contribution.label,
    instances: { ...contribution.instances },
    authMethods: [
      ...(contribution.auth.oauth ? ['oauth' as const] : []),
      ...(contribution.auth.token ? ['token' as const] : []),
    ],
  };
  if (contribution.auth.token) {
    view.token = {
      scheme: contribution.auth.token.scheme,
      username: contribution.auth.token.username === true,
      scopes: [...(contribution.auth.token.scopes ?? [])],
    };
    if (contribution.auth.token.createPath) view.token.createPath = contribution.auth.token.createPath;
  }
  if (contribution.auth.oauth) view.oauth = { scopes: [...(contribution.auth.oauth.scopes ?? [])] };
  if (contribution.auth.login) view.login = { hint: contribution.auth.login.hint };
  return view;
};

export const SOURCE_CONTROL_DEFAULT_INSTANCES_MAX = 4;
export const SOURCE_CONTROL_URL_TEMPLATES_MAX = 8;
export const SOURCE_CONTROL_URL_TEMPLATE_MAX = 256;
export const SOURCE_CONTROL_URL_TOKENS = ['{owner}', '{namespace+}', '{repo}', '{number}'] as const;

export type { SourceControlCapabilities, SourceControlMergeMethod } from './source-control-capabilities.ts';

export type SourceControlContribution = {
  wire: 1;
  label: string;
  terminology: { changeRequest: 'pullRequest' | 'mergeRequest' | 'change'; ci: 'checks' | 'pipeline' };
  referencePrefix: { changeRequest: string; issue: string };
  repositoryPath: 'owner/name' | 'namespace/name';
  instances: {
    defaultInstances: string[];
    custom: boolean;
    allowLoopbackHttp: boolean;
    allowPort: boolean;
    placeholder: string;
  };
  capabilities: SourceControlCapabilities;
  login?: { kind: 'service'; hint: string };
  token?: {
    header: 'authorization' | 'private-token';
    scheme: 'bearer' | 'token' | 'basic' | 'none';
    username?: boolean;
    scopes: string[];
    createPath?: string;
  };
  transport: {
    httpsUsername: { kind: 'login' } | { kind: 'fixed'; value: string };
    appendDotGitToHttpsClone: boolean;
  };
  limits: {
    commentMaxLength: number;
    reviewerId: 'numeric' | 'login';
    labelsMax: number;
    reviewersMax: number;
  };
  trackedItems: { batchLimit: number };
  presentation: {
    abbreviation: string;
    promptNoun: string;
    sharedNumberSpace: boolean;
    iconPath?: string;
    urls: { changeRequest: string[]; issue: string[]; resolve?: string };
    features: { authorCanReview: boolean; issueCloseReason: boolean; issueAssignees?: boolean; issueEdit?: boolean; changeRequestEdit?: boolean; baseChange?: boolean; updateBranch?: boolean; rebase?: boolean; submitRequirements?: boolean };
    changeRequestTemplates: string[];
  };
};

export type PublicSourceControl = {
  label: string;
  defaultInstances: string[];
  custom: boolean;
};

export const toPublicSourceControl = (contribution: SourceControlContribution): PublicSourceControl => ({
  label: contribution.label,
  defaultInstances: [...contribution.instances.defaultInstances],
  custom: contribution.instances.custom,
});

export type ServiceContribution = {
  entry: string;
  runtime: 'host';
  permissions?: ServicePermissions;
  provides?: GuestServiceProvides[];
  surface?: true;
  keepRunning?: true;
  schedule?: ServiceScheduleEntry[];
};

export type PublicService = {
  runtime: 'host';
  permissions?: PublicServicePermissions;
  socketBindings?: PublicSocketBinding[];
  provides?: GuestServiceProvides[];
  surface?: true;
  keepRunning?: true;
  schedule?: ServiceScheduleEntry[];
  granted: boolean;
};

export {
  DECLARED_GUEST_CAPABILITIES, GUEST_CAPABILITIES, guestActionsNeedConversation, hasGuestCapability,
  isGuestApproved, requestedGuestCapabilities, serviceProvides,
  type DeclaredGuestCapability, type GuestCapability, type PublicGuestCapabilities,
} from './capabilities.ts';

export const GUEST_ORIGINS_MAX = 8;
export { GUEST_URL_SCHEMES_MAX, isAppUrlScheme } from './external-addresses.ts';

export const GUEST_FILESYSTEM_PATTERNS_MAX = 16;
export const GUEST_FILESYSTEM_PATTERN_MAX = 256;

export const isGuestFilesystemPattern = (value: string): boolean => {
  if (value.length === 0 || value.length > GUEST_FILESYSTEM_PATTERN_MAX) {
    return false;
  }
  if (value.includes('\0') || value.includes('\\')) {
    return false;
  }
  if (!value.startsWith('/') && !value.startsWith('~/')) {
    return false;
  }
  const segments = value.split('/').slice(1);
  return !segments.some((segment) => segment === '' || segment === '..');
};

export type SessionControlContribution = {
  content?: true;
  answers?: true;
};

export type MentionsContribution = {
  label: string;
};

export const GUEST_MENTIONS_LABEL_MAX = 40;

export const GUEST_LINK_KEYS_MAX = 8;
export const GUEST_LINK_KEY = /^[A-Z][A-Z0-9_]{0,31}$/;
export const GUEST_LINK_ACTIONS = ['open', 'attach'] as const;
export type GuestLinkAction = (typeof GUEST_LINK_ACTIONS)[number];

export type LinksContribution = {
  action: GuestLinkAction;
  identifier?: { keys: string[] };
  urls?: { origin: string; identifier: TrackerIdentifierKind; item: string[] };
};

export const GUEST_BLOCK_NAME = /^[A-Z][A-Za-z0-9]{1,31}$/;
export const GUEST_BLOCK_ARG_NAME = /^[a-z][A-Za-z0-9]{0,31}$/;
export const GUEST_BLOCKS_MAX = 4;
export const GUEST_BLOCK_ARGS_MAX = 8;
export const GUEST_BLOCK_DESCRIPTION_MAX = 120;
export const GUEST_BLOCK_ARGS_TEXT_MAX = 16_000;
export const GUEST_BLOCK_HEIGHT_DEFAULT = 120;
export const GUEST_BLOCK_RESERVED_NAMES: readonly string[] = [
  'Stack', 'Row', 'Card', 'Tabs', 'Tab', 'Text', 'Badge', 'Callout', 'KeyValue', 'Table', 'Steps', 'BarChart', 'LineChart',
  'Series', 'Heatmap', 'Waterfall', 'Gantt', 'Stat', 'Progress', 'Choice', 'Input', 'DateInput', 'Slider', 'Details', 'Button',
];

export const GUEST_BLOCK_HEIGHT_MAX = 960;

export type GuestBlockContribution = {
  name: string;
  description: string;
  args: string[];
  jsonArgs?: string[];
  entry: string;
  height?: number;
  answers?: boolean;
};

export type OpenChamberContributes = {
  panel: PanelContribution;
  background?: BackgroundContribution;
  attach?: AttachContribution;
  page?: PageContribution;
  statusSection?: StatusSectionContribution;
  capabilities?: DeclaredGuestCapability[];
  integration?: IntegrationContribution;
  settings?: GuestSettingsSection[];
  service?: ServiceContribution;
  filesystem?: string[];
  origins?: string[];
  urlSchemes?: string[];
  actions?: GuestActionContribution[];
  commands?: GuestCommandContribution[];
  tools?: GuestToolContribution[];
  toolAccents?: GuestToolAccent[];
  providerLogos?: Record<string, string>;
  iconPacks?: string[];
  fileEditors?: FileEditorContribution[];
  sourceControl?: SourceControlContribution;
  sessionEvents?: SessionEventsContribution;
  waits?: WaitContribution[];
  notifications?: NotificationsContribution;
  tracker?: TrackerContribution;
  quota?: QuotaContribution;
  sessionControl?: SessionControlContribution;
  instructions?: true;
  marks?: true;
  providerAccounts?: true;
  skills?: string;
  opencodePlugin?: OpenCodePluginContribution;
  mentions?: MentionsContribution;
  blocks?: GuestBlockContribution[];
  links?: LinksContribution;
  inlineWidgets?: GuestInlineWidgetContribution[];
};

export const toPublicSessionEvents = (contribution: SessionEventsContribution): PublicSessionEvents => ({
  events: [...contribution.events],
  content: contribution.content === true,
});

export const hasGuestPage = (
  contributes: Pick<OpenChamberContributes, 'panel'>,
): boolean => Boolean(contributes.panel.entry);

const isAttachObject = (attach: AttachContribution | undefined): attach is AttachContributionObject => (
  attach !== undefined && attach !== true && attach !== false && attach !== 'panel' && attach !== 'dialog'
);

export const resolveAttachMode = (attach: AttachContribution | undefined): AttachMode | null => {
  if (attach === true || attach === 'panel') return 'panel';
  if (attach === 'dialog') return 'dialog';
  if (isAttachObject(attach)) return attach.mode;
  return null;
};

export const resolveAttachEntry = (
  contributes: Pick<OpenChamberContributes, 'attach'>,
): string | null => {
  const attach = contributes.attach;
  if (!isAttachObject(attach) || attach.mode !== 'dialog') return null;
  return attach.entry ?? null;
};

export const resolvePageEntry = (contributes: Pick<OpenChamberContributes, 'panel' | 'page'>): string | null => {
  if (!contributes.page) return null;
  return contributes.page === true ? contributes.panel.entry ?? null : contributes.page.entry;
};

export const resolvePageMobile = (contributes: Pick<OpenChamberContributes, 'panel' | 'page'>): boolean => {
  if (!contributes.page) return false;
  return (contributes.page === true ? contributes.panel.mobile : contributes.page.mobile) === true;
};

export const resolveStatusSectionEntry = (
  contributes: Pick<OpenChamberContributes, 'panel' | 'statusSection'>,
): string | null => {
  const section = contributes.statusSection;
  if (!section) return null;
  return section === true ? contributes.panel.entry ?? null : section.entry ?? null;
};

export const resolveStatusSectionSource = (
  contributes: Pick<OpenChamberContributes, 'statusSection'>,
): Required<StatusSectionSource> | null => {
  const section = contributes.statusSection;
  if (!section || section === true || !section.source) return null;
  return { path: section.source.path, interval: section.source.interval ?? GUEST_STATUS_SOURCE_INTERVAL_DEFAULT };
};

export const clampStatusSectionHeight = (height: number): number => {
  if (!Number.isFinite(height)) return GUEST_STATUS_SECTION_HEIGHT_DEFAULT;
  return Math.min(GUEST_STATUS_SECTION_HEIGHT_MAX, Math.max(GUEST_STATUS_SECTION_HEIGHT_MIN, Math.round(height)));
};

export type OpenChamberEngines = {
  openchamber: string;
};

export type OpenChamberManifest = {
  apiVersion: OpenChamberManifestApiVersion;
  engines?: OpenChamberEngines;
  contributes: OpenChamberContributes;
};

export type ParseManifestFailure = {
  ok: false;
  code: ParseManifestErrorCode;
  message: string;
};

export type ParseManifestSuccess = {
  ok: true;
  manifest: OpenChamberManifest;
  version?: string;
};

export type ParseManifestResult = ParseManifestSuccess | ParseManifestFailure;

export const isSafeAssetPath = (value: string): boolean => {
  if (value.includes('\0') || value.includes('\\') || value.startsWith('/') || value.includes('://')) {
    return false;
  }
  const segments = value.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return false;
  }
  return /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(value);
};

export const isGuestPackageSvgIcon = (value: string): boolean => (
  isSafeAssetPath(value) && value.toLowerCase().endsWith('.svg')
);

export const isGuestIcon = (value: string): boolean => (
  PANEL_ID.test(value) || isGuestPackageSvgIcon(value)
);

export const isGuestProviderLogoPath = (value: string): boolean => (
  isSafeAssetPath(value) && /\.(?:svg|png)$/i.test(value)
);

export const toPublicIntegration = (integration: IntegrationContribution): PublicIntegration => {
  const auth = resolveIntegrationAuth(integration) ?? 'oauth';
  const next: PublicIntegration = {
    name: integration.name,
    description: integration.description,
    auth,
  };
  const api = resolveIntegrationApi(integration);
  if (api?.apiOrigin) {
    next.apiOrigin = api.apiOrigin;
  }
  if (auth === 'token' && integration.token) {
    next.token = { scheme: integration.token.scheme ?? 'raw' };
    if (integration.token.usernameLabel) {
      next.token.usernameLabel = integration.token.usernameLabel;
    }
  }
  if (integration.settings && integration.settings.length > 0) {
    next.settings = integration.settings.map((field) => ({
      id: field.id,
      label: field.label,
      ...(field.secret ? { secret: true as const } : {}),
    }));
  }
  return next;
};
export const toPublicService = (
  service: ServiceContribution | undefined,
  granted: boolean,
  socketBindings?: PublicSocketBinding[],
): PublicService | undefined => {
  if (!service) {
    return undefined;
  }
  const next: PublicService = {
    runtime: service.runtime,
    granted,
  };
  if (service.permissions) {
    const permissions: PublicServicePermissions = {};
    if (service.permissions.sockets && service.permissions.sockets.length > 0) {
      permissions.sockets = service.permissions.sockets.map((binding) => binding.id);
    }
    if (service.permissions.exec && service.permissions.exec.length > 0) {
      permissions.exec = [...service.permissions.exec];
    }
    if (permissions.sockets || permissions.exec) {
      next.permissions = permissions;
    }
  }
  if (socketBindings && socketBindings.length > 0) {
    next.socketBindings = socketBindings.map((binding) => ({
      id: binding.id,
      candidates: [...binding.candidates],
      resolved: binding.resolved,
      override: binding.override,
    }));
  }
  if (service.provides && service.provides.length > 0) {
    next.provides = [...service.provides];
  }
  if (service.surface) {
    next.surface = true;
  }
  if (service.keepRunning) {
    next.keepRunning = true;
  }
  if (service.schedule) {
    next.schedule = service.schedule.map((entry) => ({ ...entry }));
  }
  return next;
};
