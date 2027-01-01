// The classifier choice of this computer, at the address of the routing page and at the one for paired machines.
import type { Json } from '../model.ts';
import { del, get, post, put, type Scene, type Step } from './scenes.ts';
import { OUTSIDE } from './wire.ts';

const outside = `http://127.0.0.1:${OUTSIDE}`;
const everyone = (step: (who: Step['who']) => Step) => (['owner', 'device', 'hub', 'none'] as const).map(step);

export const classifier = (): Scene[] => ['/api/routing', '/api/config/machine-classification'].flatMap((base): Scene[] => {
  const own = `${base}/classifier`;
  const custom = (value: Json) => put(`${own}/custom`, value);
  const tried = (value?: Json) => post(`${own}/test`, value);
  const look = get(base);
  const good = { url: `${outside}/decide`, model: 'm1', key: 'k1' };
  const scene = (name: string, steps: Step[], files: Scene['files'] = {}): Scene => ({ id: `classifier ${name} ${base}`, files, steps });
  return [
    scene('read', [...everyone((who) => get(base, { who })), get(`${base}?directory=%2Fp%2Fproject`), get(`${base}?directory=%2Fnodes%2Fx%2Fy`), get(base, { headers: { 'x-opencode-directory': '%2Fp%2Fnone' } })]),
    scene('token', [put(`${base}/token`, { token: '  abc  ' }), look, put(`${base}/token`, { token: '' }), put(`${base}/token`, { token: 5 }), put(`${base}/token`, {}), put(`${base}/token`, [1]), put(`${base}/token`, undefined, { raw: '{' }), put(`${base}/token`, { token: 'x'.repeat(17000) }), del(`${base}/token`), look, del(`${base}/token`),
      ...everyone((who) => put(`${base}/token`, { token: `by ${who}` }, { who })), look, ...everyone((who) => del(`${base}/token`, undefined, { who }))]),
    scene('source', [...['off', 'zen-promo', 'zen-key', 'openrouter', 'vercel', 'gemini', 'typesafe', 'custom', 'other', '', 7, null].map((source) => put(own, { source })), put(own, {}), put(own, undefined), look, ...everyone((who) => put(own, { source: 'off' }, { who })), put(own, { source: 'x'.repeat(5000) })]),
    scene('gemini', [put(`${own}/gemini`, { key: ' g1 ' }), look, ...['', 'two words', 'ключ', 5, null].map((key) => put(`${own}/gemini`, { key })), put(`${own}/gemini/model`, { model: 'gemini-decision-1' }), put(`${own}/gemini/model`, { model: 'gemini-decision-2' }), put(`${own}/gemini/model`, { model: 'other' }), put(`${own}/gemini/model`, {}), look, del(`${own}/gemini`), look,
      ...everyone((who) => put(`${own}/gemini`, { key: 'g2' }, { who })), ...everyone((who) => put(`${own}/gemini/model`, { model: 'gemini-decision-1' }, { who })), ...everyone((who) => del(`${own}/gemini`, undefined, { who }))]),
    scene('custom', [custom(good), look, custom({ url: `${outside}/decide?secret=1#part`, model: ' m2 ' }), look, custom({ url: `${outside}/decide`, model: 'm3', key: null }), look, custom({ ...good, format: 'decisions' }), look, custom({ ...good, format: 'other' }), custom({ ...good, url: 'file:///x' }), custom({ ...good, url: 'nonsense' }), custom({ ...good, url: 'http://u:p@host/' }),
      custom({ ...good, url: '' }), custom({ url: outside }), custom({ model: 'm' }), custom({ ...good, model: 'x'.repeat(201) }), custom({ ...good, url: `${outside}/${'x'.repeat(2001)}` }), custom({ ...good, key: 'x'.repeat(4001) }), custom({}), custom([]), put(`${own}/custom`, undefined), custom({ url: 'HTTP://Пример.РФ:80/a b', model: 'm' }), look, del(`${own}/custom`), look,
      ...everyone((who) => put(`${own}/custom`, good, { who })), ...everyone((who) => del(`${own}/custom`, undefined, { who }))]),
    scene('try', [tried(), tried({}), tried({ savedCustom: true }), ...['decide', 'judge', 'fail', 'limited', 'forbidden', 'text', 'wrong', 'empty', 'moved'].flatMap((kind) => [tried({ custom: { ...good, url: `${outside}/${kind}` } }), tried({ custom: { ...good, url: `${outside}/${kind}`, format: 'decisions' } })]),
      tried({ custom: { ...good, url: 'http://127.0.0.1:1/' } }), tried({ custom: { url: 'bad' } }), tried({ custom: 'x' }), tried({ custom: null }), custom({ ...good }), tried(), tried({ savedCustom: true }), tried({ custom: { url: good.url, model: 'other' } }), tried({ custom: { url: good.url, model: 'other', key: null } }), put(own, { source: 'off' }), tried(), ...everyone((who) => post(`${own}/test`, {}, { who }))]),
    scene('broken files', [look, put(`${base}/token`, { token: 'new' }), look, put(own, { source: 'custom' }), look], { 'data/classifier-endpoint.json': '{', 'data/classifier-source.json': '[]' }),
    scene('odd addresses', [post(base, {}), put(`${own}/other`, {}), get(own), get(`${base}/token`), del(base), get(`${base}/`), put(`${own}/`, { source: 'off' })]),
  ];
});
