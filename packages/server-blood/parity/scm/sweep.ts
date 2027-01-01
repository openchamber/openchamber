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
const first = (answer: World[string] | undefined) => (Array.isArray(answer) ? answer[0] : answer);

export function sweep(service: Service): Scene[] {
  const { provider, world, reads, writes, calm = false } = service;
  const out: Scene[] = [];
  let n = service.first;
  const look: Step = { target: '/api/source-control/repository-context?directory=%2Fp%2Fproject', take: { repository: 'repositoryId', config: 'configRevision' } };
  const files = (one: Account) => ({ ...repository({ origin: url(provider), fork: url(provider, 'worker/widget') }), ...service.files?.(one), ...signedIn([[provider, one]]) });
  const person = () => account(provider, (n += 1));
  const wide = (name: string, steps: (one: Account) => Step[], all: World) => { const one = person(); out.push(scene(`${provider}: ${name}`, [look, ...steps(one)], { files: files(one), world: all })); };
  for (const item of reads) {
    const all = { ...world, ...item.world };
    wide(`${item.name}`, (one) => [read(provider, one, item.path, item.ask), read(provider, one, item.path, { ...item.ask, linked: '1' })], all);
    // A refused token ends the account, so every fault has a scene with its own account.
    for (const address of Object.keys(all).filter((key) => !calm && item.touch?.test(key))) for (const [fault, answer] of Object.entries(service.faults ?? broken))
      wide(`${item.name}, ${address.replace(/^(\w+) https:\/\/[^/]+/, '$1 ')}: ${fault}`, (one) => [read(provider, one, item.path, item.ask)], { ...all, [address]: answer });
  }
  for (const item of writes) {
    const all = { ...world, ...item.world };
    const send = (one: Account, key: string, more: Record<string, Json> = {}, step: Partial<Step> = {}) => write(provider, one, item.path, key, item.target ?? {}, { ...item.input, ...more }, {}, step);
    wide(`${item.name}`, (one) => [send(one, 'first'), send(one, 'first'), send(one, 'first', { body: 'else', title: 'else' }), send(one, 'second')], all);
    for (const address of Object.keys(all).filter((key) => !calm && item.touch?.test(key))) for (const [fault, answer] of Object.entries(service.writeFaults ?? broken))
      wide(`${item.name}, ${address.replace(/^(\w+) https:\/\/[^/]+/, '$1 ')}: ${fault}`, (one) => [send(one, 'first'), send(one, 'first', {}, { world: all }), send(one, 'first', {}, { world: all })], { ...all, [address]: Array.isArray(all[address]) ? [answer, ...(all[address] as Answer[])] : [answer, first(all[address]) as Answer] });
  }
  return out;
}
