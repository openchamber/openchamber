import type {
  AttachContribution,
  FileEditorContribution,
  GuestActionContribution,
  GuestBlockContribution,
  GuestCapability,
  GuestCommandContribution,
  GuestIconPack,
  GuestInlineWidget,
  GuestLinkAction,
  GuestSettingsSection,
  GuestSurfaceDock,
  GuestToolAccent,
  GuestToolContribution,
  OpenCodePluginOptionField,
  PublicService,
  PublicGuestCapabilities,
  PublicIntegration,
  PublicNotifications,
  PublicQuota,
  PublicTracker,
  PublicSessionEvents,
  PublicSourceControl,
  PublicWait,
} from '@openchamber/sdk';

export type GuestSource = 'bundled' | 'path' | 'zip' | 'git';

export type InstalledGuest = {
  id: string;
  storageId?: string;
  name: string;
  icon: string;
  entry?: string;
  entryDock?: GuestSurfaceDock;
  entrySize?: number;
  entryMobile?: true;
  backgroundEntry?: string;
  version?: string;
  revision?: number;
  attach?: AttachContribution;
  attachEntry?: string;
  pageEntry?: string;
  pageTitle?: string;
  pageMobile?: true;
  statusEntry?: string;
  statusSource?: { path: string; interval: number };
  statusTitle?: string;
  statusHeight?: number;
  statusDefaultExpanded?: boolean;
  statusRequiresProject?: boolean;
  integration?: PublicIntegration;
  settings?: GuestSettingsSection[];
  filesystem?: string[];
  origins?: string[];
  urlSchemes?: string[];
  service?: PublicService;
  sourceControl?: PublicSourceControl;
  sessionEvents?: PublicSessionEvents;
  waits?: Array<Pick<PublicWait, 'id' | 'title'>>;
  notifications?: PublicNotifications;
  tracker?: PublicTracker;
  quota?: PublicQuota;
  sessionControl?: { content: boolean };
  instructions?: true;
  marks?: true;
  skills?: true;
  opencodePlugin?: true;
  opencodePluginOptions?: OpenCodePluginOptionField[];
  providerLogos?: Record<string, string>;
  iconPacks?: GuestIconPack[];
  mentions?: { label: string };
  links?: PublicGuestLinks;
  inlineWidgets?: PublicGuestInlineWidget[];
  needsConfiguration?: string;
  blocks?: GuestBlockContribution[];
  actions?: GuestActionContribution[];
  commands?: GuestCommandContribution[];
  tools?: GuestToolContribution[];
  toolAccents?: GuestToolAccent[];
  toolLinkSettings?: Record<string, string>;
  fileEditors?: FileEditorContribution[];
  capabilities: PublicGuestCapabilities;
  enterpriseBlocked?: GuestCapability[];
  source?: GuestSource;
  path?: string | null;
  enabled?: boolean;
  notifyEnabled?: boolean;
  folders?: string[];
  origin?: GuestGitOrigin;
  update?: GuestUpdate;
};

export type UnreadableGuest = { id: string | null; name: string | null; builtIn: boolean };

export type OpenCodePluginDeliveryState = 'file' | 'restart' | 'none' | 'remote';

export type OpenCodePlugins = {
  delivery: OpenCodePluginDeliveryState;
  globalConfigPath: string | null;
  inGlobalConfig: string[];
};

export type PublicGuestLinks = {
  action: GuestLinkAction;
  keys: string[];
  urls: {
    origin: string;
    identifierPattern: string;
    patterns: Array<{ path: string; query?: { name: string } }>;
    itemTemplate: string | null;
  } | null;
};

export type PublicGuestInlineWidget = {
  name: string;
  args: string[];
  urls: {
    origin: string;
    identifierPattern: string;
    patterns: Array<{ path: string; query?: { name: string } }>;
  } | null;
  widget: GuestInlineWidget | null;
  content: boolean;
};

export type GuestCatalog = { guests: InstalledGuest[]; unreadable: UnreadableGuest[]; opencodePlugins: OpenCodePlugins | null };

export type GuestGitOrigin = { url: string; ref?: string };

export type GuestUpdate = { version: string };

export type GuestInstallation = Pick<InstalledGuest, 'storageId' | 'version' | 'revision'>;
