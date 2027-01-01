// What the panel of a chat shows of the work it watches.
import type { Ask, Scene, Step } from '../../play.ts';
import { CLOCK, S, T, chat, roles, tool, wait } from './kit.ts';

const page = (query = '', id = S): Ask => ({ path: `/api/openchamber/sessions/${id}/watch${query}` });
const scene = (id: string, steps: Step[]): Scene => ({ id: `watch-${id}`, clock: CLOCK, chats: [chat(), chat(T)], steps });
const queries = ['?limit=1', '?limit=0', '?limit=101', '?limit=1.5', '?limit=many', '?limit=', '?limit=%205%20', '?cursor=3', '?cursor=-1', '?cursor=abc', '?cursor=', '?cursor=99999999999999999999', '?watchId=nobody', '?watchId=', `?watchId=${'w'.repeat(101)}`, '?limit=1&limit=2', '?cursor=1&cursor=2', '?watchId=a&watchId=b', '?other=1', '?limit=0&cursor=x&watchId='];

export const scenes: Scene[] = [
  scene('nothing-yet', [...roles.map((as): Ask => ({ ...page(), as })), page(), ...queries.map((query) => page(query)), page('', 'nobody'), page('', '%20'), page('', 'a%2Fb'), page('', 'x'.repeat(300)), { ...page(), method: 'POST', body: {} }]),
  scene('something', [tool('watch.start', { mode: 'immediate' }), wait(300), page(), page('', T), ...queries.map((query) => page(query)), tool('watch.stop', { all: true }), page(), { restart: 'stop' }, page()]),
];
