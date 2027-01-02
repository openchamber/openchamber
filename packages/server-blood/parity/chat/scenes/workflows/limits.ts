// An account or a model that ran out: what the plugin in OpenCode is told to move to, and who hears of it.
import type { Json } from '../../../model.ts';
import type { Ask, Scene, Step } from '../../play.ts';
import { CLOCK, S, T, at, chat, roles, wait } from './kit.ts';

const ROUTE = '/api/openchamber/limit-failover';
const key = { authorization: 'Bearer {{agentToken}}' };
const accounts = ['one', 'two', 'three'].map((id) => ({ id: `cred_${id}`, label: id === 'three' ? undefined : `Account ${id}` }) as Json);
const report = (more: Record<string, Json> = {}, error: Record<string, Json> = {}): Ask => ({ method: 'POST', path: ROUTE, as: 'none', headers: key, keep: { ticket: 'ticket' },
  body: { sessionID: S, providerID: 'stub', modelID: 'alpha', error: { type: 'provider.quota', message: 'Out', ...error }, proposed: { retry: false }, credentials: accounts, activeCredentialID: 'cred_one', ...more } });
const settle = (applied: Json = true, more: Record<string, Json> = {}): Ask => ({ method: 'POST', path: `${ROUTE}/settle`, as: 'none', headers: key, body: { ticket: '{{ticket}}', applied, ...more } });
const rate = (error: Record<string, Json>, more: Record<string, Json> = {}) => report({ sessionID: T, ...more }, { type: 'provider.rate-limit', ...error });
const scene = (id: string, steps: Step[], settings: Record<string, Json>, more: Partial<Scene> = {}): Scene => ({ id: `limit-${id}`, bundled: true, clock: CLOCK, chats: [chat(), chat(T)], settings, steps, ...more });
const fallback = { fallbackModel: 'stub/beta', fallbackVariant: 'high' }, switching = { accountSwitchProviders: ['stub'] };

export const scenes: Scene[] = [
  scene('refuses', [...roles.flatMap((as): Ask[] => [{ method: 'POST', path: ROUTE, as, body: {} }, { method: 'POST', path: `${ROUTE}/settle`, as, body: {} }]), { method: 'POST', path: ROUTE, body: {} }, ...['', '{', '[]', 'null', '{}'].flatMap((raw): Ask[] => [{ method: 'POST', path: ROUTE, as: 'none', headers: key, raw }, { method: 'POST', path: `${ROUTE}/settle`, as: 'none', headers: key, raw }]),
    report({ sessionID: '' }), report({ modelID: 4 }), report({}, { type: '' }), report({ error: null }), settle('yes'), settle(true, { borrowed: 'x' }), settle(true, { ticket: '' }), settle(true, { ticket: 'nobody' }), { method: 'GET', path: ROUTE }, { ...report(), type: 'text/plain' }, report({ credentials: 'c'.repeat(300_000) }), settle(true, { more: 'c'.repeat(20_000) })], { ...fallback }),
  scene('off', [report(), rate({})], {}),
  scene('accounts', [report(), settle(), report({ sessionID: T }), report({ sessionID: T }), settle(true, { borrowed: true }), report({ activeCredentialID: 'cred_two' }), settle(false), report({ activeCredentialID: 'cred_three' }), report({ providerID: 'other' }), report({ credentials: [], activeCredentialID: null }), report({ credentials: [4, {}, { id: 'cred_new', label: '' }], activeCredentialID: 'cred_gone' }), settle(true), settle(true)], switching),
  scene('model', [report(), settle(), report({ modelID: 'beta' }), report({ providerID: 'other', modelID: 'beta' }), settle(false), report({}, { type: 'provider.unknown' })], fallback),
  scene('accounts-then-model', [report({ credentials: accounts.slice(0, 2) }), settle(), at('2026-03-02T10:02:00Z'), report({ credentials: accounts.slice(0, 2), activeCredentialID: 'cred_two' }), settle()], { ...switching, ...fallback }),
  scene('when-it-resets', [...([{ retryAfterMs: 90_000 }, { retryAfterMs: 5000 }, { retryAfterMs: -1 }, { body: '{"resets_at":1772449999}' }, { body: '{"reset_at":"1772449999.5"}' }, { body: '{"resetsAt":"2026-03-02T12:00:00Z"}' }, { body: '{"resetAt":1772440000}' }, { body: '{"retry_after":120}' }, { body: '{"retryAfter":"70"}' }, { body: '{"error":{"resets_in_seconds":99}}' }, { body: '{"response":{"error":{"reset_in_seconds":99}}}' }, { body: 'not json' }, { body: '{"resets_at":"Mon, 02 Mar 2026 12:00:00 GMT"}' }, { body: 4 }, {}] as Record<string, Json>[]).flatMap((error, i) => [rate(error, { sessionID: `ses_scene${1000 + i}`, activeCredentialID: `cred_x${i}` }), settle(false)]),
    rate({}, { proposed: { retry: true, delay: 120_000 } }), settle(false), rate({}, { proposed: { retry: true, delay: 100 } }), report({ activeCredentialID: 'cred_y', proposed: { retry: true, delay: 120_000 } }), settle(false)], switching),
  // The next report waits until the outcome of the last one is known, or for 20 seconds.
  scene('one-at-a-time', [report(), { ...report({ sessionID: T, credentials: [{ id: 'cred_four' }], activeCredentialID: 'cred_four' }), keep: {}, later: 'second' } as Ask, wait(4500), { pending: 'second' }, settle(), { answer: 'second' }], switching),
  scene('left-open', [report(), { ...report({ sessionID: T, credentials: accounts, activeCredentialID: 'cred_four' }), patience: 30_000 } as Ask, settle()], switching),
  scene('child-of-a-lead', [report(), settle(), wait(700)], fallback, { chats: [chat(S, { title: 'Worker', metadata: { openchamber: { kind: 'operator-child', parentID: T } } }), chat(T)] }),
];
