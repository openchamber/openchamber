// The same questions for every service: each read and each write as it goes well, then with every
// answer of the service broken in turn. A service brings its own stand-in and its own addresses.
import { account, ok, read, repository, scene, signedIn, url, write, type Account, type Answer, type Json, type Provider, type Scene, type Step, type World } from './build.ts';

export type Read = { name: string; path: string; ask?: Record<string, unknown>; world?: World; touch?: RegExp };
export type Write = { name: string; path: string; target?: Record<string, Json>; input?: Record<string, Json>; world?: World; touch?: RegExp };
export type Service = { provider: Provider; world: World; reads: Read[]; writes: Write[]; first: number; calm?: boolean; files?: (one: Account) => NonNullable<Scene['files']>; faults?: Record<string, Answer>; writeFaults?: Record<string, Answer> };

const broken: Record<string, Answer> = {
  '401': { status: 401, json: { message: 'token is required' } }, '403': { status: 403, json: { message: 'forbidden' } }, '404': { status: 404, json: { message: 'not found here' } },
  '422': { status: 422, text: 'not JSON' }, '500': { status: 500, json: { message: 'broken' } }, '302': { status: 302, headers: { location: 'https://else.example/' } },
  'an empty object': ok({}), 'an empty list': ok([]), 'no JSON': { text: '<html>' }, 'no answer': { drop: true },
};
// What GraphQL says when something is wrong.
const odd: Record<string, Answer> = { ...broken, 'errors': ok({ data: null, errors: [{ type: 'FORBIDDEN', message: 'not for you' }] }), 'errors with data': ok({ data: { repository: null, node: null }, errors: [{ type: 'NOT_FOUND', message: 'nothing there', path: ['repository'] }] }), 'limited': ok({ data: null, errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }) };
// An address, or one question of an address that answers by what was asked.
const spots = (all: World, touch?: RegExp): { name: string; faults: Record<string, Answer>; set: (answer: Answer) => World }[] => touch === undefined ? [] : Object.entries(all).flatMap(([address, answer]) => {
  const name = address.replace(/^(\w+) https:\/\/[^/]+/, '$1 ');
  const cases = Array.isArray(answer) ? undefined : answer.cases;
  return cases === undefined ? (touch.test(address) ? [{ name, faults: broken, set: (bad: Answer) => ({ ...all, [address]: bad }) }] : [])
    : cases.filter((item) => touch.test(item.has)).map((item) => ({ name: item.has, faults: odd, set: (bad: Answer) => ({ ...all, [address]: { cases: cases.map((old) => (old === item ? { ...bad, has: item.has } : old)) } }) }));
});
const first = (answer: World[string] | undefined) => (Array.isArray(answer) ? answer[0] : answer);

export function sweep(service: Service): Scene[] {
  const { provider, world, reads, writes, calm = false } = service;
  const out: Scene[] = [];
  let n = service.first;
  const look: Step = { target: '/api/source-control/repository-context?directory=%2Fp%2Fproject', take: { repository: 'repositoryId', config: 'configRevision' } };
  const files = (one: Account) => ({ ...repository({ origin: url(provider), fork: url(provider, 'worker/widget') }), ...service.files?.(one), ...signedIn([[provider, one]]) });
  const person = () => account(provider, (n += 1));
  const wide = (name: string, steps: (one: Account) => Step[], all: World, loose = false) => { const one = person(); out.push({ ...(loose ? { loose } : {}), ...scene(`${provider}: ${name}`, [look, ...steps(one)], { files: files(one), world: all }) }); };
  for (const item of reads) {
    const all = { ...world, ...item.world };
    wide(`${item.name}`, (one) => [read(provider, one, item.path, item.ask), read(provider, one, item.path, { ...item.ask, linked: '1' })], all);
    // A refused token ends the account, so every fault has a scene with its own account.
    for (const spot of calm ? [] : spots(all, item.touch)) for (const [fault, answer] of Object.entries(service.faults ?? spot.faults))
      wide(`${item.name}, ${spot.name}: ${fault}`, (one) => [read(provider, one, item.path, item.ask)], spot.set(answer), true);
  }
  for (const item of writes) {
    const all = { ...world, ...item.world };
    const send = (one: Account, key: string, more: Record<string, Json> = {}, step: Partial<Step> = {}) => write(provider, one, item.path, key, item.target ?? {}, { ...item.input, ...more }, {}, step);
    wide(`${item.name}`, (one) => [send(one, 'first'), send(one, 'first'), send(one, 'first', { body: 'else', title: 'else' }), send(one, 'second')], all);
    for (const spot of calm ? [] : spots(all, item.touch)) for (const [fault, answer] of Object.entries(service.writeFaults ?? spot.faults)) {
      const bad = spot.set(answer);
      // An address is broken once and then well again, so the check after a lost answer sees the service at work.
      for (const key of Object.keys(all)) if (bad[key] !== all[key] && bad[key] === answer) bad[key] = [answer, ...(Array.isArray(all[key]) ? all[key] as Answer[] : [first(all[key]) as Answer])];
      wide(`${item.name}, ${spot.name}: ${fault}`, (one) => [send(one, 'first'), send(one, 'first', {}, { world: all }), send(one, 'first', {}, { world: all })], bad);
    }
  }
  return out;
}
