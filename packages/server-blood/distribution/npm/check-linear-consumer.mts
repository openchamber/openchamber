import { linearLibraries } from '@openchamber/web/server/lib/linear/index.js';
import { readLinearAuthStatus } from '@openchamber/web/server/lib/linear/auth-status.js';
import { fetchLinearIdentity, type LinearGraphqlVariables } from '@openchamber/web/server/lib/linear/client.js';
import { getLinearIssueSummaries } from '@openchamber/web/server/lib/linear/issues.js';
import { mergeLinearMappingView } from '@openchamber/web/server/lib/linear/mapping.js';
import { startAuthorization, type LinearAuthorization } from '@openchamber/web/server/lib/linear/oauth.js';
import { registerLinearRoutes } from '@openchamber/web/server/lib/linear/routes.js';
import { pruneSessionStatusRecords, postLinearSessionStatus } from '@openchamber/web/server/lib/linear/status.js';
import { createLinearSessionStatusRuntime } from '@openchamber/web/server/lib/linear/status-runtime.js';
import { listLinearTeams } from '@openchamber/web/server/lib/linear/teams.js';
import { createLinearTracker } from '@openchamber/web/server/lib/linear/tracker.js';

export async function exercise(app: Parameters<typeof registerLinearRoutes>[0], input: LinearAuthorization) {
  registerLinearRoutes(app, { resolvePublicSessionOrigin: async () => 'https://example.com' });
  const tracker = createLinearTracker({ ...linearLibraries, HOST_LINEAR_API_ORIGIN: 'https://api.linear.app', createLinearSessionStatusRuntime });
  const summary = await getLinearIssueSummaries(['AB-1'], { now: () => 1 });
  if (summary.connected) summary.issues.forEach(issue => issue.state.type.trim());
  const teams = await listLinearTeams();
  if (teams.connected) mergeLinearMappingView(null, teams.teams);
  const identity = await fetchLinearIdentity(input.accessToken);
  const variables: LinearGraphqlVariables = { id: identity.user.id };
  const saved = pruneSessionStatusRecords({ record: variables });
  await startAuthorization({ origin: 'desktop' });
  await postLinearSessionStatus({ sessionId: 's', kind: 'failure' });
  const runtime = createLinearSessionStatusRuntime();
  runtime.processPayload({ type: 'session.status' });
  runtime.stop();
  return [saved.record?.id, await tracker.auth.status(), await readLinearAuthStatus(linearLibraries)];
}
