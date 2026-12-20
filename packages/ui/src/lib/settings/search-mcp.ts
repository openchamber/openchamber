import type { SettingsSearchItem } from './search';

export const MCP_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'mcp.create',
    page: 'mcp',
    titleKey: 'settings.mcp.sidebar.actions.addServerTitle',
    keywords: ['create', 'add', 'server'],
  },
  {
    id: 'mcp.server',
    page: 'mcp',
    titleKey: 'settings.mcp.page.server.title',
    keywords: ['server', 'name', 'transport'],
  },
  {
    id: 'mcp.command',
    page: 'mcp',
    titleKey: 'settings.mcp.page.connection.command',
    keywords: ['stdio', 'local', 'command'],
  },
  {
    id: 'mcp.environment',
    page: 'mcp',
    titleKey: 'settings.mcp.page.env.title',
    keywords: ['env', 'variables', 'api key'],
  },
  {
    id: 'mcp.advanced',
    page: 'mcp',
    titleKey: 'settings.mcp.page.advanced.title',
    keywords: ['oauth', 'headers', 'timeout', 'code mode', 'codemode'],
  },
  {
    id: 'mcp.switchRuntimeOnly',
    page: 'mcp',
    titleKey: 'settings.mcp.grid.switchRuntimeOnly',
    descriptionKey: 'settings.mcp.grid.switchRuntimeOnlyInfo',
    keywords: ['switch', 'toggle', 'temporary', 'runtime', 'session', 'config', 'disabled'],
  },
  {
    id: 'mcp.apps',
    page: 'mcp',
    titleKey: 'settings.mcp.grid.mcpApps',
    descriptionKey: 'settings.mcp.grid.mcpAppsInfo',
    keywords: ['mcp apps', 'apps', 'interactive', 'ui', 'experimental'],
  },
];
