import { registerOpenCodeProxy, sanitizeSessionListItem, type OpenCodeProxyDependencies } from '@openchamber/web/server/lib/opencode/proxy.js';
import { createMcpOAuthSignIn, isSameMachineUrl, type McpOAuthDependencies } from '@openchamber/web/server/lib/opencode/mcp-oauth.js';
import { createTeamServices } from '@openchamber/web/server/team-services.js';

declare const app: Parameters<typeof registerOpenCodeProxy>[0];
declare const proxy: OpenCodeProxyDependencies;
declare const oauth: McpOAuthDependencies;
declare const team: Parameters<typeof createTeamServices>[0];
const signIn = createMcpOAuthSignIn(oauth);
registerOpenCodeProxy(app, { ...proxy, mcpOAuthSignIn: signIn });
const local: boolean = isSameMachineUrl('http://localhost', []);
const services = createTeamServices(team);
const finished: Promise<void> = services.poolRuntime.shutdown();
const flushed: Promise<void> = services.dispatchResultsRuntime.flush();
const session = sanitizeSessionListItem({ id: 'a' });
// @ts-expect-error OAuth needs somewhere to keep its assignments.
createMcpOAuthSignIn({ ...oauth, storePath: undefined });
export { finished, flushed, local, session };
