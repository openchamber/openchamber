import { useMcpConfigStore } from '@/stores/useMcpConfigStore';

type UniqueName = (baseName: string, existingNames: Iterable<string>) => string;

export function openMcpSearchResult(id: string, nextUniqueName: UniqueName): string {
  if (id === 'mcp.apps' || id === 'mcp.switchRuntimeOnly') {
    const store = useMcpConfigStore.getState();
    store.setMcpDraft(null);
    store.setSelectedMcp(null);
    return id;
  }

  const store = useMcpConfigStore.getState();
  const name = nextUniqueName('new-mcp-server', store.mcpServers.map((server) => server.name));
  store.setMcpDraft({
    name,
    scope: 'user',
    type: 'local',
    command: [],
    url: '',
    environment: [],
    headers: [],
    oauthEnabled: true,
    oauthClientId: '',
    oauthClientSecret: '',
    oauthScope: '',
    oauthRedirectUri: '',
    oauthCallbackPort: '',
    oauthAuthServerMetadataUrl: '',
    protocol: 'auto',
    timeoutStartup: '',
    timeoutCatalog: '',
    timeoutExecution: '',
    codemode: 'default',
    disabled: false,
  });
  store.setSelectedMcp(name);
  return id === 'mcp.create' ? 'mcp.server' : id;
}
