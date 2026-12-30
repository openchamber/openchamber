import type { CatalogEntry } from './registry';

export const EMAIL_ENTRIES: readonly CatalogEntry[] = [
  {
    id: 'atomic-mail',
    name: 'Atomic Mail',
    publisher: 'Atomic Mail',
    descriptionKey: 'integrationsCatalog.entry.atomic-mail.description',
    detailsKey: 'integrationsCatalog.entry.atomic-mail.details',
    categories: ['other'],
    icon: 'mail',
    homepage: 'https://docs.atomicmail.ai/mcp-remote',
    status: 'stable',
    components: [
      { kind: 'mcp', auth: 'oauth', remote: { url: 'https://mcp.atomicmail.ai/mcp' } },
    ],
  },
  {
    id: 'superhuman',
    name: 'Superhuman Mail',
    publisher: 'Superhuman',
    descriptionKey: 'integrationsCatalog.entry.superhuman.description',
    detailsKey: 'integrationsCatalog.entry.superhuman.details',
    categories: ['other'],
    icon: 'mail',
    homepage: 'https://superhuman.com',
    status: 'stable',
    components: [
      { kind: 'mcp', auth: 'oauth', remote: { url: 'https://mcp.mail.superhuman.com/mcp' } },
      { kind: 'skill', source: 'superhuman/mcp-mail', subpath: 'skills/superhuman-mail', skillDir: 'superhuman-mail' },
      { kind: 'skill', source: 'superhuman/mcp-mail', subpath: 'skills/morning-briefing', skillDir: 'morning-briefing' },
      { kind: 'skill', source: 'superhuman/mcp-mail', subpath: 'skills/eod-wrapup', skillDir: 'eod-wrapup' },
      { kind: 'skill', source: 'superhuman/mcp-mail', subpath: 'skills/meeting-scheduler', skillDir: 'meeting-scheduler' },
    ],
  },
];
