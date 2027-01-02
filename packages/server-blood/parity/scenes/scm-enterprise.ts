import { account, look, query, read, repository, scene, signedIn, write, type Answer, type Json, type Scene, type Step, type World } from '../scm/build.ts';
import { done, head, world } from './scm-github.ts';

const host = 'ghe.example.com';
const isAnswer = (value: Json): value is Json & Answer =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, item]) =>
    key === 'status' || key === 'wait' || key === 'slow' ? typeof item === 'number'
      : key === 'json' ? true
        : key === 'text' || key === 'base64' ? typeof item === 'string'
          : key === 'headers' ? item !== null && typeof item === 'object' && !Array.isArray(item) && Object.values(item).every((one) => typeof one === 'string')
            : key === 'drop' || key === 'part' ? typeof item === 'boolean'
              : key === 'has' ? typeof item === 'string'
                : key === 'cases' ? Array.isArray(item) && item.every((one) => isAnswer(one) && one !== null && typeof one === 'object' && !Array.isArray(one) && 'has' in one && typeof one.has === 'string')
                  : false);
const isWorld = (value: Json): value is Json & World =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every((item) => Array.isArray(item) ? item.every(isAnswer) : isAnswer(item));
const moved = (from: World): World => {
  const value: Json = JSON.parse(JSON.stringify(from).replaceAll('https://api.github.com/graphql', `https://${host}/api/graphql`).replaceAll('https://api.github.com', `https://${host}/api/v3`).replaceAll('https://github.com', `https://${host}`));
  if (!isWorld(value)) throw new Error('world');
  return value;
};
const all = moved({ ...world, ...done });
const out: Scene[] = [];
let n = 9700;
const add = (name: string, steps: (one: ReturnType<typeof account>) => Step[], more: { world?: World; out?: boolean } = {}) => {
  const one = account('github', n += 1, { instance: host });
  const files = { ...repository({ origin: `https://${host}/acme/widget.git` }) };
  if (!more.out) Object.assign(files, signedIn([['github', one]]));
  out.push(scene(`github enterprise: ${name}`, steps(one), { world: { ...all, ...more.world }, skip: 'tracked-items|github-merge-follow|lock\\.guard', hush: 'fragment PrSummary', files }));
};
const at = '/api/source-control/github', here = query({ instance: host });
const token = (body: Record<string, string>): Step => ({ method: 'POST', target: `${at}/auth/token?${here}`, body });
const states: Step[] = [{ target: `${at}/auth/status?${here}` }, { target: `${at}/auth/accounts?${here}` }, { target: `${at}/capabilities?${here}` }, { target: '/api/github/auth/status' }];
add('a token is added', () => [...states, token({ token: 'invented-new' }), ...states, { method: 'DELETE', target: `${at}/auth?${here}` }, ...states.slice(0, 2)], { out: true });
add('a token is refused', () => [token({ token: 'invented-new' }), ...states.slice(0, 2)], { out: true, world: { [`GET https://${host}/api/v3/user`]: { status: 401, json: { message: 'Bad credentials' } } } });
add('the server is away', () => [token({ token: 'invented-new' })], { out: true, world: { [`GET https://${host}/api/v3/user`]: { drop: true } } });
add('sign-in on github.com by token', () => {
  const steps: Step[] = [{ method: 'POST', target: `${at}/auth/token?${query({ instance: 'github.com' })}`, body: { token: 'invented-new' } }, { method: 'POST', target: `${at}/auth/start?${here}`, body: {} }];
  return steps;
}, { out: true });
const named = { owner: 'acme', repo: 'widget' };
add('pull requests', (one) => [look, read('github', one, '/pulls/list'), read('github', one, '/pulls/context', { number: 3, ...named, diff: 1, checkDetails: 1 }), read('github', one, '/pr/status', { branch: 'feature' })]);
add('issues', (one) => [look, read('github', one, '/issues/list'), read('github', one, '/issues/get', { number: 7, ...named })]);
add('a comment', (one) => [look, write('github', one, '/pr/comment', `ghe-${n}`, { number: 3, headSha: head }, { body: 'Words' })]);
add('a merge', (one) => [look, write('github', one, '/pr/merge', `ghe-${n}`, { number: 3, headSha: head }, { method: 'squash' }, {}, { settle: 500 })]);
add('a merge refused', (one) => [look, write('github', one, '/pr/merge', `ghe-${n}`, { number: 3, headSha: head }, { method: 'squash' })], { world: moved({ 'PUT https://api.github.com/repos/acme/widget/pulls/3/merge': { status: 405, json: { message: 'Not allowed' } }, 'PUT https://api.github.com/repos/acme/widget/pulls/3/merge-async': { status: 404, json: { message: 'Not Found' } } }) });
add('a new pull request', (one) => [look, write('github', one, '/pr/create', `ghe-${n}`, {}, { title: 'New', head: 'feature', base: 'main', body: 'Words' })]);

export default out;
