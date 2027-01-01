// Requests the server sends by name, outside the groups that have scenes of their own. The server
// connects to addresses only, so each of these has to look its name up itself.
import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';
import { account, context, look, repository, scene, signedIn, url } from '../scm/build.ts';
import { api, at, head, world } from './scm-github.ts';

const out: Scene[] = [];
const providers = { ngrok: 'https://api.ngrok.com/', cloudflare: 'https://api.trycloudflare.com/' };
const answers: Record<string, Answer> = { '200': { text: 'ok' }, '404': { status: 404, json: {} }, '503': { status: 503, text: 'later' }, nothing: { drop: true } };
for (const [provider, address] of Object.entries(providers)) for (const [name, answer] of Object.entries(answers)) {
  out.push({ name: `names: tunnel ${provider}, ${name}`, core: {}, world: { [`GET ${address}`]: answer }, steps: [
    { target: `/api/openchamber/tunnel/doctor?provider=${provider}` }, { method: 'POST', target: '/api/openchamber/tunnel/doctor', body: { provider, mode: 'quick' } }] });
}

// The browser of a hub ends a sign-in of this machine: the server passes the address on to the program that waits
// for it. Here the server itself is that program, `<port>` is its own.
const base = '/api/integration/openai/connect/oauth';
const signIn = (host: string, path = '/health'): Step[] => {
  const back = `http://${host}:<port>${path}`;
  const url = `https://auth.openai.com/authorize?state=word&redirect_uri=${encodeURIComponent(back).replace('%3Cport%3E', '<port>')}`;
  return [{ method: 'POST', target: base, auth: 'hub', body: { methodID: 'browser' }, blind: true, core: {
    [`POST ${base}`]: { json: { data: { mode: 'auto', url, attemptID: 'att_names', instructions: '', time: { created: 1, expires: 4102444800000 } } } },
    [`GET ${base}/att_names`]: { json: { data: { status: 'pending' } } },
  } }, { method: 'POST', target: `${base}/att_names/callback`, auth: 'hub', body: { code: `${back}?code=invented&state=word` } }];
};
for (const host of ['localhost', '127.0.0.1']) for (const path of ['/health', '/api/nothing-here']) out.push({ name: `names: sign-in back to ${host}${path}`, world: {}, steps: signIn(host, path) });

// A walkthrough of a pull request reads its text and its files from the Git host.
const one = account('github', 8900);
const walk = (path: string, source: Json, more: Record<string, string> = {}): Step => ({ target: `/api/walkthrough/${path}?${new URLSearchParams({
  ...Object.fromEntries(Object.entries(context('github', one)).map(([name, value]) => [name, String(value)])), source: JSON.stringify(source), ...more })}` });
const files = { ...repository({ origin: url('github') }), ...signedIn([['github', one]]) };
const steps = [look, walk('pr-diff', { kind: 'pr', number: 3 }), walk('pr-diff', { kind: 'pr', number: 3, revision: head }), walk('pr-file', { kind: 'pr', number: 3 }, { path: 'src/a.ts', status: 'M' })];
out.push(scene('names: walkthrough of a pull request', steps, { files, world: { ...world, [`GET ${at}/pulls/3`]: { text: 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+new\n', headers: { 'content-type': 'text/plain' } } } }));
out.push(scene('names: walkthrough of a pull request in JSON', steps, { files, world }));
out.push(scene('names: walkthrough without an answer', steps, { files, world: { [`GET ${api}/user`]: world[`GET ${api}/user`] as Answer } }));
export default out;
