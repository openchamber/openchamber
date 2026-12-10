import { readFileSync } from 'node:fs';
import { gitIdentityProfilesSchema } from '../../../ui/src/lib/api/git-identity';
import { parseGitStatus } from '../../../ui/src/lib/git-status/batch';
import { gitRemoteListSchema } from '../../../ui/src/lib/gitApiHttp';
import { workflowRunListSchema } from '../../../ui/src/lib/workflows/model';
import { extensionWaitsSnapshotSchema } from '../../../ui/src/sync/extension-waits';
import { laterPagesSnapshotSchema } from '../../../ui/src/sync/later-pages';
import { prWatchSnapshotSchema } from '../../../ui/src/sync/pr-watch';

// Sanitized contract cases. The route inventory separately tracks captured traffic.
const fixtures = [
  ['GET /api/extension-waits', { revision: 4, waits: [] }, (body: unknown) => extensionWaitsSnapshotSchema.parse(body)],
  ['GET /api/git/identities', [
    { id: 'example', name: 'Example', userName: 'Example User', userEmail: 'user@example.test', account: null },
    { id: 'other', name: 'Other', userName: 'Other User', userEmail: 'other@example.test' },
  ], (body: unknown) => gitIdentityProfilesSchema.parse(body)],
  ['GET /api/git/remotes', [
    { name: 'origin', fetchUrl: 'https://example.test/repo.git', pushUrl: 'https://example.test/repo.git' },
  ], (body: unknown) => gitRemoteListSchema.parse(body)],
  ['GET /api/git/status', {
    current: 'main', tracking: null, ahead: 0, behind: 0, isClean: false,
    files: [{ path: 'b.txt', index: 'R', working_dir: ' ', previousPath: 'a.txt' }],
    aheadBase: null, ignoredByClient: true,
  }, parseGitStatus],
  ['GET /api/openchamber/render/later', { revision: 3, pages: [] }, (body: unknown) => laterPagesSnapshotSchema.parse(body)],
  ['GET /api/openchamber/workflows', { runs: [] }, (body: unknown) => workflowRunListSchema.parse(body)],
  ['GET /api/pr-watch', { revision: 2, watches: [] }, (body: unknown) => prWatchSnapshotSchema.parse(body)],
] as const;

const manifest = JSON.parse(readFileSync(new URL('./routes.manifest.json', import.meta.url), 'utf8'));
const remaining = new Set<string>(manifest.routes.map(
  ({ method, path }: { method: string; path: string }) => `${method} ${path}`,
));
for (const [route, wire, parse] of fixtures) {
  if (!remaining.delete(route)) throw new Error(`Fixture has no unique inventory entry: ${route}`);
  console.log(JSON.stringify({ route, wire, react: parse(JSON.parse(JSON.stringify(wire))) }));
}
console.error(`Sanitized contract fixtures: ${fixtures.length}. Captured responses: 0.`);
console.error(`Routes without a contract fixture (${remaining.size}):\n${[...remaining].sort().join('\n')}`);
