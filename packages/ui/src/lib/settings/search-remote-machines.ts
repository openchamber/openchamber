import type { SettingsSearchItem } from './search';

export const REMOTE_MACHINE_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'remote-instances.client-auth',
    page: 'remote-instances',
    titleKey: 'settings.remoteInstances.clientAuth.title',
    descriptionKey: 'settings.remoteInstances.clientAuth.description',
    keywords: ['pairing link', 'client token', 'connect desktop', 'remote access', 'relay', 'devices', 'connect from anywhere'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
  {
    id: 'machines.list',
    page: 'remote-instances',
    titleKey: 'settings.machines.title',
    descriptionKey: 'settings.machines.description',
    keywords: ['computers', 'hub', 'remote', 'delegation', 'instances', 'ssh', 'tunnel', 'switch', 'server url', 'host switcher', 'request headers', 'cloudflare access'],
    isAvailable: (ctx) => !ctx.isVSCode && (ctx.isDesktop || ctx.remoteMachines !== false),
  },
  {
    id: 'machines.add',
    page: 'remote-instances',
    titleKey: 'settings.machines.add.title',
    descriptionKey: 'settings.machines.description',
    keywords: ['machines', 'computers', 'hub', 'pairing link', 'address', 'ssh', 'add instance', 'connection token', 'import link'],
    isAvailable: (ctx) => !ctx.isVSCode && (ctx.isDesktop || ctx.remoteMachines !== false),
  },
  {
    id: 'machines.agent-slots',
    page: 'remote-instances',
    titleKey: 'settings.machines.slots.label',
    descriptionKey: 'settings.machines.slots.info',
    keywords: ['agent slots', 'concurrency', 'capacity', 'simultaneous sessions'],
    isAvailable: (ctx) => !ctx.isVSCode && ctx.remoteMachines !== false,
  },
  {
    id: 'machines.auto-local',
    page: 'remote-instances',
    titleKey: 'settings.machines.autoLocal.label',
    descriptionKey: 'settings.machines.autoLocal.info',
    keywords: ['auto', 'delegation', 'this computer', 'agent slots'],
    isAvailable: (ctx) => !ctx.isVSCode && ctx.remoteMachines !== false,
  },
  {
    id: 'machines.projects-folder',
    page: 'remote-instances',
    titleKey: 'settings.machines.projectsFolder.label',
    descriptionKey: 'settings.machines.projectsFolder.info',
    keywords: ['satellite', 'clone', 'projects folder', 'kept ready'],
    isAvailable: (ctx) => !ctx.isVSCode && ctx.remoteMachines !== false,
  },
];
