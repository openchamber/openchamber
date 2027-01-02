import type { Json } from '../../model.ts';
import type { Scene } from '../play.ts';
import { RELAY, base, PIN, KEY, KEY2, sha, get, post, raw, head, scene, W } from './kit.ts';

export const scenes: Scene[] = [];

const wScope = 'project:working-tree:all';
const wKey = sha(wScope);
const wExpired = 'stale:scope';
const wExpiredKey = sha(wExpired);
const wId = 'w'.repeat(22);
const wEntries = {
  [wKey]: { id: wId, access: 'pin', expiresAt: 2000000000000, url: `${RELAY}/w/${wId}`, base: RELAY, key: KEY, pin: PIN, title: 'Published' },
  [wExpiredKey]: { id: 'e'.repeat(22), access: 'public', expiresAt: 1000000000000, url: `${RELAY}/w/${'e'.repeat(22)}`, base: RELAY, key: KEY2, pin: null, title: 'Expired' },
};
const wFiles = {
  'data/share-pages/walkthroughs.json': wEntries,
};
const validCreate = { action: 'create', scope: 'new:scope', access: 'pin', hours: 24, title: 'T', html: '<p>x</p>' };
const wBad: Json[] = [
  null, [], 7, true, '', {}, { action: 'read' }, { scope: wScope }, { scope: '', action: 'read' }, { scope: 7, action: 'read' }, { scope: null, action: 'read' },
  { scope: 'x'.repeat(300), action: 'nope' }, { scope: 'new:scope', action: null },
  { ...validCreate, access: 'link' }, { ...validCreate, hours: 0 }, { ...validCreate, hours: 2 }, { ...validCreate, hours: 23 }, { ...validCreate, hours: 25 }, { ...validCreate, hours: 169 }, { ...validCreate, hours: '24' },
  { ...validCreate, title: 7 }, { ...validCreate, title: 't'.repeat(2049) }, { ...validCreate, html: '' }, { ...validCreate, html: 7 },
  { ...validCreate, action: 'update' }, { ...validCreate, action: 'update', id: 'short' }, { ...validCreate, action: 'revoke' }, { ...validCreate, action: 'revoke', id: 'short' },
  { scope: 'x'.repeat(16385), action: 'read' },
];
scenes.push(
  scene('share-walkthrough', [
    raw('POST', W, '{"action"'),
    raw('POST', W, '"x"'),
    post(W),
    ...wBad.map((body) => post(W, body)),
    post(W, { action: 'create', ...validCreate, scope: wScope }),
    post(W, { scope: 'x'.repeat(16384), action: 'read' }),
    post(W, { scope: '   ', action: 'read', extra: 1 }),
    post(W, { scope: 'new:scope', action: 'read' }),
    post(W, { scope: wExpired, action: 'read' }),
    post(W, { scope: wScope, action: 'update', id: 'x'.repeat(22), title: 'T', html: '<p>x</p>' }),
    post(W, { scope: wScope, action: 'revoke', id: 'x'.repeat(22) }),
    post(W, { scope: 'new:scope', action: 'read', unknown: true }),
    post(`${W}?x=1`, { scope: 'new:scope2', action: 'read' }),
    post(`${W}/`, { scope: 'new:scope3', action: 'read' }),
    raw('POST', W, '{"action":"read","scope":"x"}', 'text/plain'),
    raw('POST', W, '{"action":"read","scope":"x"}'),
    raw('POST', W, `{"action":"read","pad":"${'x'.repeat(42_000_000)}"}`),
    get(W),
    head(W),
    { restart: 'stop' },
    post(W, { scope: wExpired, action: 'read' }),
    post(W, { scope: 'new:scope4', action: 'read' }),
  ], { files: wFiles }),
);

const woScope = 'other:scope';
const woKey = sha(woScope);
const woId = 'o'.repeat(22);
const SHUT = '127.0.0.1:9';
const wOtherFiles = {
  ...wFiles,
  'data/share-pages/walkthroughs.json': {
    ...wEntries,
    [woKey]: { id: woId, access: 'pin', expiresAt: 2000000000000, url: `https://other.example.com/w/${woId}`, base: 'https://other.example.com', key: KEY, pin: PIN, title: 'Other' },
  },
};
const wShutFiles = {
  'data/share-pages/walkthroughs.json': {
    ...wOtherFiles['data/share-pages/walkthroughs.json'],
    [wKey]: { ...wEntries[wKey], url: `https://${SHUT}/w/${wId}`, base: `https://${SHUT}` },
  },
};
scenes.push(
  scene('walkthrough-enterprise-off', [
    post(W, { scope: 'new:scope', action: 'read' }),
    post(W, { ...validCreate, scope: 'new:scope' }),
    post(W, { scope: wScope, action: 'read' }),
    post(W, { scope: wScope, action: 'update', id: wId, title: 'T', html: '<p>x</p>' }),
    post(W, { scope: wScope, action: 'revoke', id: wId }),
    post(W, { scope: woScope, action: 'read' }),
    post(W, { action: 'read' }),
    post(W, {}),
    post(W, { scope: 'x', action: 'nope' }),
    post(W, { scope: 'x'.repeat(16385), action: 'read' }),
    post(W, { action: 'revoke' }),
    post(W, { scope: 'x', action: 'read' }),
    post(W, { scope: 'another', action: 'read' }),
    post(W, { scope: woScope, action: 'update', id: woId, title: 'T', html: '<p>x</p>' }),
    get(W),
  ], { files: wOtherFiles, env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } }),
);
scenes.push(
  scene('walkthrough-enterprise-pinned', [
    post(W, { scope: 'new:scope', action: 'read' }),
    post(W, { scope: wScope, action: 'update', id: 'x'.repeat(22), title: 'T', html: '<p>x</p>' }),
    post(W, { scope: wScope, action: 'revoke', id: 'x'.repeat(22) }),
    post(W, { action: 'create', ...validCreate, scope: wScope }),
    post(W, { scope: woScope, action: 'read' }),
    post(W, { scope: woScope, action: 'update', id: woId, title: 'T', html: '<p>x</p>' }),
    post(W, { scope: woScope, action: 'revoke', id: woId }),
    post(W, { scope: 'new:scope5', action: 'read' }),
    post(W, { scope: '', action: 'read' }),
    post(W, { scope: 'x', action: 'read' }),
    post(W, {}),
    post(W, { action: 'create', ...validCreate, scope: wScope }),
    post(W, { action: 'create', ...validCreate, scope: 'new:scope6' }),
    post(W, { scope: 'new:scope7', action: 'read' }),
    get(W),
  ], { files: wShutFiles, env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_RELAY_URL: `wss://${SHUT}/ws` } }),
);
