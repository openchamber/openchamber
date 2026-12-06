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
    id: 'remote-instances.direct-hosts',
    page: 'remote-instances',
    titleKey: 'settings.remoteInstances.direct.title',
    descriptionKey: 'settings.remoteInstances.direct.description',
    keywords: ['server url', 'connection token', 'import link', 'host switcher', 'additional headers', 'request headers', 'cloudflare access', 'service token'],
    isAvailable: (ctx) => ctx.isDesktop,
  },
  {
    id: 'machines.list',
    page: 'machines',
    titleKey: 'settings.machines.title',
    descriptionKey: 'settings.machines.description',
    keywords: ['computers', 'hub', 'remote', 'delegation'],
  },
  {
    id: 'machines.add',
    page: 'machines',
    titleKey: 'settings.machines.add.title',
    descriptionKey: 'settings.machines.description',
    keywords: ['machines', 'computers', 'hub', 'pairing link', 'address', 'ssh'],
  },
  {
    id: 'machines.agent-slots',
    page: 'machines',
    titleKey: 'settings.machines.slots.label',
    descriptionKey: 'settings.machines.slots.info',
    keywords: ['agent slots', 'concurrency', 'capacity', 'simultaneous sessions'],
  },
  {
    id: 'machines.auto-local',
    page: 'machines',
    titleKey: 'settings.machines.autoLocal.label',
    descriptionKey: 'settings.machines.autoLocal.info',
    keywords: ['auto', 'delegation', 'this computer', 'agent slots'],
  },
  {
    id: 'machines.projects-folder',
    page: 'machines',
    titleKey: 'settings.machines.projectsFolder.label',
    descriptionKey: 'settings.machines.projectsFolder.info',
    keywords: ['satellite', 'clone', 'projects folder', 'kept ready'],
  },
];
