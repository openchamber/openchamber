import { seedFiles as fixtureSeedFiles } from '../fixtures.ts';
import type { Group } from '../model.ts';

const lib = 'packages/web/server/lib';
const nodes = `${lib}/nodes`;
const work = `${lib}/machine-work`;
const relay = `${lib}/relay`;
const spaces = `${lib}/spaces`;

const nodeHttp = `${nodes}/http.ts@handler`;
const nodeGuests = `${nodes}/guests.ts@handler`;
const nodeSatellites = `${nodes}/satellites-routes.ts@handler`;
const nodeToolPlan = `${nodes}/tool-view.ts@handler`;
const consent = `${work}/account-consent.ts@handler`;
const enrolment = `${work}/enrolment-claim.ts@handler`;
const machineAccess = `${work}/machine-access.ts@handler`;
const intake = `${work}/intake.ts@handler`;
const secrets = `${work}/secret-answer.ts@handler`;
const machineServer = `${work}/server.ts@handler`;
const extension = `${work}/extension.ts@handler`;
const relayService = `${relay}/service.ts@handler`;
const spaceRoutes = `${spaces}/routes.ts@handler`;

const NODE_ID = 'aaaaaaaaaaaa';
const UNKNOWN_NODE_ID = 'bbbbbbbbbbbb';
const NODE_SERVER_ID = 'far_machine_server_id_0123456789abcdefghijk';
const NODE_TOKEN = `oc_client_${'f'.repeat(43)}`;

const node = {
  id: NODE_ID,
  name: 'Far',
  serverId: NODE_SERVER_ID,
  routes: [{ kind: 'direct', url: 'http://127.0.0.1:9' }],
  auto: true,
  agents: false,
  clientId: '0123456789abcdef01234567',
  source: 'password',
  satellite: [],
  addedAt: '2024-01-01T00:00:00.000Z',
  lastSeenAt: null,
  last: null,
};
const projectId = 'path_L3AvcHJvamVjdA';
const settings = {
  projects: [{ id: projectId, path: '/p/project', label: 'Lab', addedAt: 1700000000000 }],
  activeProjectId: projectId,
  lastDirectory: '/p/project',
  privateRelay: { enabled: false, relayUrl: 'ws://127.0.0.1:9' },
};

// The sign-in fixtures plus one saved machine and a relay that stays on loopback.
export function seedFiles(password: string): Record<string, string> {
  return {
    ...fixtureSeedFiles(password),
    'settings.json': JSON.stringify(settings, null, 2),
    'nodes/nodes.json': JSON.stringify({ version: 1, nodes: [node] }, null, 2),
    'nodes/credentials.json': JSON.stringify({ [NODE_ID]: { token: NODE_TOKEN } }, null, 2),
  };
}

// Not sent automatically: these would contact a real host. Only 127.0.0.1:9 and invented values are used.
export const excluded = [
  'POST /api/openchamber/nodes with a public url or ssh host',
  'POST /api/openchamber/relay/enable with a real relayUrl',
];

const nodeIds = { id: [NODE_ID, UNKNOWN_NODE_ID, 'not-a-node-id'] };
const guestIds = {
  id: [NODE_ID, UNKNOWN_NODE_ID, 'not-a-node-id'],
  guestId: ['invented-guest', 'missing-guest', 'BAD_GUEST'],
};
const moveIds = {
  id: [NODE_ID, UNKNOWN_NODE_ID, 'not-a-node-id'],
  sessionId: ['ses_invented1234', 'ses_missing1234', 'not-a-session'],
};
const consentIds = { id: ['00000000-0000-4000-8000-000000000000', 'missing', 'not-a-uuid'] };
const serverIds = { serverId: [NODE_SERVER_ID, 'B'.repeat(43), UNKNOWN_NODE_ID, 'bad server id'] };
const spaceIds = { id: ['abcdefabcdef', 'spc_missing', 'not-a-space-id'] };
const placeIds = { placeId: ['docker', 'docker-ssh', 'missing-place', 'not a place'] };

const reported = { reported: ['1', '0', ''] };
const pending = { pending: ['1', '0', ''] };
const locale = { locale: ['en', 'uk', 'bad', ''] };
const secretQuery = { sessionId: ['ses_invented1234', 'bad:session', ''], callId: ['call_invented1234', ''] };
const directoryQuery = { directory: ['/p/project', '/p/missing', ''] };
const moveSource = { source: ['local', NODE_ID, UNKNOWN_NODE_ID, 'not-a-node-id', ''] };
const identityQuery = { identity: ['invented-identity', 'missing', ''] };
const unsavedChats = { unsavedChats: ['delete', 'keep', ''] };
const sessionIds = { sessionId: ['ses_invented1234', 'missing', 'not a session'] };

export const machines: Group = {
  name: 'machines',
  sources: [`${lib}/nodes`, `${lib}/machine-work`, `${lib}/relay`, `${lib}/spaces`],
  state: ['jwt-secret', 'ui-passkeys.json', 'remote-clients.json', 'client-pairing-sessions.json', 'relay-identity.json',
    'settings.json', 'cloudflare-managed-remote-tunnels.json', 'dispatch-outbox.json', 'satellites.json',
    'nodes/nodes.json', 'nodes/credentials.json'],
  seed: seedFiles,
  excluded,
  routes: [
    { method: 'GET', path: '/api/openchamber/node/account-consent', code: [consent] },
    { method: 'POST', path: '/api/openchamber/node/account-consent/{id}', params: consentIds, body: 'schema', code: [consent] },
    { method: 'DELETE', path: '/api/openchamber/node/account-consent/request', code: [consent] },
    { method: 'GET', path: '/api/openchamber/node/account-consent/request', code: [consent] },
    { method: 'POST', path: '/api/openchamber/node/account-consent/request', body: 'schema', code: [consent] },
    { method: 'POST', path: '/api/openchamber/node/account-enrolment-claim', body: 'schema', code: [enrolment] },
    { method: 'GET', path: '/api/openchamber/node/machine-access', code: [machineAccess] },
    { method: 'PUT', path: '/api/openchamber/node/machine-access', body: 'schema', code: [machineAccess] },
    { method: 'POST', path: '/api/openchamber/node/projects/register', body: 'schema', code: [intake] },
    { method: 'POST', path: '/api/openchamber/node/secret/answer', body: 'schema', code: [secrets] },
    { method: 'GET', path: '/api/openchamber/node/secret/fields', query: secretQuery, code: [secrets] },
    { method: 'POST', path: '/api/openchamber/node/secret/forget-saved', body: 'schema', code: [secrets] },
    { method: 'POST', path: '/api/openchamber/node/session-move/v3', body: 'schema', code: [machineServer] },
    { method: 'GET', path: '/api/openchamber/nodes', query: reported, code: [nodeHttp] },
    { method: 'POST', path: '/api/openchamber/nodes', body: 'schema', code: [nodeHttp] },
    { method: 'DELETE', path: '/api/openchamber/nodes/{id}', params: nodeIds, query: pending, code: [nodeHttp] },
    { method: 'PATCH', path: '/api/openchamber/nodes/{id}', params: nodeIds, body: 'schema', code: [nodeHttp] },
    { method: 'DELETE', path: '/api/openchamber/nodes/{id}/account', params: nodeIds, code: [machineServer] },
    { method: 'GET', path: '/api/openchamber/nodes/{id}/account', params: nodeIds, code: [machineServer] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/account', params: nodeIds, code: [machineServer] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/account/match-seen', params: nodeIds, code: [machineServer] },
    { method: 'GET', path: '/api/openchamber/nodes/{id}/guests', params: nodeIds, code: [nodeGuests] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/guests/{guestId}/call', params: guestIds, query: locale, body: 'schema', code: [nodeGuests] },
    { method: 'PUT', path: '/api/openchamber/nodes/{id}/guests/{guestId}/chat-permission', params: guestIds, body: 'schema', code: [nodeGuests] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/guests/{guestId}/file', params: guestIds, body: 'schema', code: [nodeGuests] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/guests/{guestId}/generate', params: guestIds, body: 'schema', code: [nodeGuests] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/guests/{guestId}/start-session', params: guestIds, body: 'schema', code: [nodeGuests] },
    { method: 'GET', path: '/api/openchamber/nodes/{id}/guests/chat-permissions', params: nodeIds, code: [nodeGuests] },
    { method: 'GET', path: '/api/openchamber/nodes/{id}/projects/match', params: nodeIds, query: directoryQuery, code: [machineServer] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/projects/send', params: nodeIds, body: 'schema', code: [machineServer] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/retry', params: nodeIds, code: [nodeHttp] },
    { method: 'DELETE', path: '/api/openchamber/nodes/{id}/satellite', params: nodeIds, query: identityQuery, code: [nodeSatellites] },
    { method: 'PUT', path: '/api/openchamber/nodes/{id}/satellite', params: nodeIds, body: 'schema', code: [nodeSatellites] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/secret/answer', params: nodeIds, body: 'schema', code: [secrets] },
    { method: 'GET', path: '/api/openchamber/nodes/{id}/secret/fields', params: nodeIds, query: secretQuery, code: [secrets] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/secret/forget-saved', params: nodeIds, body: 'schema', code: [secrets] },
    { method: 'GET', path: '/api/openchamber/nodes/{id}/sessions/{sessionId}/move', params: moveIds, query: moveSource, code: [machineServer] },
    { method: 'POST', path: '/api/openchamber/nodes/{id}/sessions/{sessionId}/move', params: moveIds, query: moveSource, body: 'schema', code: [machineServer] },
    { method: 'GET', path: '/api/openchamber/nodes/account-machines', code: [extension] },
    { method: 'POST', path: '/api/openchamber/nodes/account-machines/{serverId}/connect', params: serverIds, code: [extension] },
    { method: 'POST', path: '/api/openchamber/nodes/auto', body: 'schema', code: [nodeHttp] },
    { method: 'POST', path: '/api/openchamber/nodes/auto/confirm', body: 'schema', code: [nodeHttp] },
    { method: 'GET', path: '/api/openchamber/nodes/carry-candidates', query: directoryQuery, code: [machineServer] },
    { method: 'POST', path: '/api/openchamber/nodes/link', body: 'schema', code: [nodeHttp] },
    { method: 'POST', path: '/api/openchamber/nodes/preview-listeners', body: 'schema', code: [nodeHttp] },
    { method: 'GET', path: '/api/openchamber/nodes/session-moves/{sessionId}', params: sessionIds, code: [machineServer] },
    { method: 'POST', path: '/api/openchamber/relay/disable', code: [relayService] },
    { method: 'POST', path: '/api/openchamber/relay/enable', body: 'schema', code: [relayService] },
    { method: 'POST', path: '/api/openchamber/relay/reset-identity', code: [relayService] },
    { method: 'GET', path: '/api/openchamber/relay/status', code: [relayService] },
    { method: 'POST', path: '/api/openchamber/sessions/{sessionId}/tool-plan', params: sessionIds, body: 'schema', code: [nodeToolPlan] },
    { method: 'GET', path: '/api/openchamber/spaces', code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces', body: 'schema', code: [spaceRoutes] },
    { method: 'DELETE', path: '/api/openchamber/spaces/{id}', params: spaceIds, query: unsavedChats, code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/{id}/apply', params: spaceIds, code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/{id}/apply', params: spaceIds, body: 'schema', code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/{id}/grants', params: spaceIds, body: 'schema', code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/{id}/journal', params: spaceIds, code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/{id}/network/domains', params: spaceIds, body: 'schema', code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/{id}/restart', params: spaceIds, code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/{id}/restart-opencode', params: spaceIds, code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/{id}/setup', params: spaceIds, code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/{id}/setup', params: spaceIds, body: 'schema', code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/{id}/start', params: spaceIds, code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/{id}/stop', params: spaceIds, code: [spaceRoutes] },
    { method: 'PUT', path: '/api/openchamber/spaces/{id}/task-title', params: spaceIds, body: 'schema', code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/archives', code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/catalog-providers', query: directoryQuery, code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/custom-providers', query: directoryQuery, code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/idle-stop', code: [spaceRoutes] },
    { method: 'PUT', path: '/api/openchamber/spaces/idle-stop', body: 'schema', code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/logins', code: [spaceRoutes] },
    { method: 'PUT', path: '/api/openchamber/spaces/machine', body: 'schema', code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/places', code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/places/{placeId}/clean-up', params: placeIds, code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/places/{placeId}/disk', params: placeIds, code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/places/{placeId}/image', params: placeIds, code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/places/local/setup', code: [spaceRoutes] },
    { method: 'POST', path: '/api/openchamber/spaces/places/local/setup', body: 'schema', code: [spaceRoutes] },
    { method: 'GET', path: '/api/openchamber/spaces/switch', code: [spaceRoutes] },
    { method: 'PUT', path: '/api/openchamber/spaces/switch', body: 'schema', code: [spaceRoutes] },
  ],
};
