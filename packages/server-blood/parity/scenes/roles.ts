// Every address of usage, limits and notices by everyone who may call it, also with two sign-ins at once.
// ENTERPRISE=1 needs a stand with --env=OPENCHAMBER_ENTERPRISE_MODE=true
import type { Json } from '../model.ts';
import type { Scene, Step } from '../scenes.ts';

const calls: [string, string, Json?][] = [['GET', '/api/quota/claude'], ['GET', '/api/quota/providers'], ['GET', '/api/quota/claude'], ['GET', '/api/quota/nobody'], ['GET', '/api/quota/accounts/readable'], ['GET', '/api/quota/accounts/usage'], ['GET', '/api/quota/accounts/usage?id=x'], ['GET', '/api/quota/extensions'], ['GET', '/api/quota/codex/limit-resets'], ['GET', '/api/quota/nobody/limit-resets'],
  ['POST', '/api/quota/codex/limit-reset/use', {}], ['POST', '/api/quota/zai/gift-reset/use', {}], ['GET', '/api/quota/credentials/opencode-go'], ['PUT', '/api/quota/credentials/opencode-go', {}], ['DELETE', '/api/quota/credentials/nobody'], ['POST', '/api/quota/credentials/opencode-go/validate', {}], ['POST', '/api/quota/credentials/opencode-go/import', {}],
  ['GET', '/api/usage-history'], ['POST', '/api/usage-history/sync', {}],
  ['GET', '/api/push/vapid-public-key'], ['GET', '/api/push/delivery'], ['GET', '/api/push/visibility'], ['POST', '/api/push/visibility', { visible: false }], ['POST', '/api/push/subscribe', {}], ['DELETE', '/api/push/subscribe', {}], ['POST', '/api/push/apns-token', {}], ['DELETE', '/api/push/apns-token', {}],
  ['GET', '/api/notifications/channels'], ['PUT', '/api/notifications/channels/nobody/account', {}], ['DELETE', '/api/notifications/channels/nobody/account'], ['POST', '/api/notifications/emit', {}], ['POST', '/api/notifications/auto-accept', {}], ['GET', '/api/session-activity'], ['GET', '/api/sessions/snapshot'], ['GET', '/api/sessions/ses_x/status'], ['GET', '/api/sessions/status'], ['POST', '/api/sessions/ses_x/view'], ['POST', '/api/sessions/ses_x/message-sent']];
const roles: [string, Partial<Step>][] = [['owner', {}], ['device', { auth: 'device' }], ['hub', { auth: 'hub' }], ['nobody', { auth: 'none' }], ['a wrong key', { auth: 'none', headers: { authorization: 'Bearer oc_wrong' } }],
  ['the session beside a device key', { auth: 'device', both: true }], ['the session beside another machine', { auth: 'hub', both: true }], ['the session beside a wrong key', { headers: { authorization: 'Bearer oc_wrong' } }], ['the session beside another scheme', { headers: { authorization: 'Basic eDp5' } }], ['a wrong session', { auth: 'none', headers: { cookie: 'oc_ui_session=x' } }]];
const scenes: Scene[] = roles.map(([name, role]) => ({ name: `by ${name}`, skip: '.', steps: calls.map(([method, target, body]) => ({ method, target, ...(body === undefined ? {} : { body }), ...role })) }));
export default scenes;
