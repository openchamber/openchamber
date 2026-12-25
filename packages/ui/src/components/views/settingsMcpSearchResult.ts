import { emptyMcpDraft } from '@/components/sections/mcp/mcpDraft';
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
  store.setMcpDraft(emptyMcpDraft(name));
  store.setSelectedMcp(name);
  return id === 'mcp.create' ? 'mcp.server' : id;
}
