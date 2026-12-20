import type { useI18n } from '@/lib/i18n';

type T = ReturnType<typeof useI18n>['t'];

export const KIND_LABEL_KEYS = {
  profile: 'settings.account.storage.kind.profile',
  themes: 'settings.account.storage.kind.themes',
  'magic-prompts': 'settings.account.storage.kind.magic-prompts',
  snippets: 'settings.account.storage.kind.snippets',
  agents: 'settings.account.storage.kind.agents',
  commands: 'settings.account.storage.kind.commands',
  skills: 'settings.account.storage.kind.skills',
  plugins: 'settings.account.storage.kind.plugins',
  'skill-catalogs': 'settings.account.storage.kind.skill-catalogs',
  'opencode-config': 'settings.account.storage.kind.opencode-config',
  mcp: 'settings.account.storage.kind.mcp',
  extensions: 'settings.account.storage.kind.extensions',
  memory: 'settings.account.storage.kind.memory',
  notes: 'settings.account.storage.kind.notes',
  todos: 'settings.account.storage.kind.todos',
  plans: 'settings.account.storage.kind.plans',
  tasks: 'settings.account.storage.kind.tasks',
  folders: 'settings.account.storage.kind.folders',
  drafts: 'settings.account.storage.kind.drafts',
  secrets: 'settings.account.storage.kind.secrets',
  'ssh-keys': 'settings.account.storage.kind.ssh-keys',
  'sign-ins': 'settings.account.storage.kind.sign-ins',
} as const satisfies Record<string, Parameters<T>[0]>;

type KnownKind = keyof typeof KIND_LABEL_KEYS;
const isKnownKind = (kind: string): kind is KnownKind => Object.hasOwn(KIND_LABEL_KEYS, kind);

export const SYNC_KIND_GROUPS = [
  { title: 'settings.account.storage.kinds.group.settings', kinds: ['profile', 'themes', 'magic-prompts', 'snippets'] },
  { title: 'settings.account.storage.kinds.group.library', kinds: ['agents', 'commands', 'skills', 'plugins', 'skill-catalogs', 'opencode-config', 'mcp', 'extensions'] },
  { title: 'settings.account.storage.kinds.group.knowledge', kinds: ['memory', 'notes', 'todos', 'plans'] },
  { title: 'settings.account.storage.kinds.group.work', kinds: ['tasks', 'folders', 'drafts'] },
  { title: 'settings.account.storage.kinds.group.secrets', kinds: ['secrets', 'ssh-keys', 'sign-ins'] },
] as const satisfies readonly { title: Parameters<T>[0]; kinds: readonly KnownKind[] }[];

export const kindLabel = (t: T, kind: string): string => (isKnownKind(kind) ? t(KIND_LABEL_KEYS[kind]) : kind);
