import type { SettingsSearchItem } from './search';

export const GIT_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'git.identities',
    page: 'git',
    titleKey: 'settings.gitIdentities.page.section.title',
    descriptionKey: 'settings.gitIdentities.page.empty.description',
    keywords: ['identity', 'profile', 'author', 'email', 'credentials', 'account', 'transport', 'ssh', 'ssh key', 'signing', 'commit signing', 'ssh signing', 'gpg'],
  },
  {
    id: 'git.changes-view',
    page: 'git',
    titleKey: 'settings.openchamber.git.changesViewTitle',
    keywords: ['changes', 'flat list', 'tree view'],
  },
  {
    id: 'git.gitmoji',
    page: 'git',
    titleKey: 'settings.openchamber.git.enableGitmoji',
    keywords: ['commit', 'emoji'],
  },
  {
    id: 'git.gitignored-files',
    page: 'git',
    titleKey: 'settings.openchamber.git.showGitignored',
    keywords: ['ignored', 'files', 'gitignore'],
  },
  {
    id: 'git.line-blame',
    page: 'git',
    titleKey: 'settings.openchamber.git.lineBlame',
    keywords: ['blame', 'author', 'commit', 'annotate'],
    isAvailable: (ctx) => !ctx.isMobile && !ctx.isTablet && !ctx.isVSCode,
  },
];
