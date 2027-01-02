import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';

const api = 'POST https://api.openchamber.dev/v1/update/check';
const npm = 'GET https://registry.npmjs.org/@openchamber%2Fweb';
const full = 'GET https://api.openchamber.dev/v1/changelog/full';
const index = 'GET https://raw.githubusercontent.com/openchamber/openchamber/main/changelog/index.json';
const mirror = 'GET https://downloads.openchamber.dev/desktop/canary/canary-notes.json';
const nights = 'GET https://github.com/openchamber/openchamber/releases/download/canary/canary-notes.json';
const canary = 'GET https://api.github.com/repos/openchamber/openchamber/releases/tags/canary';
const release = (version: string, more: Record<string, Json> = {}) => ({ version, date: '2026-12-01', title: `Title ${version}`, intro: 'Some words', groups: { new: ['**Chat:** one', 'two'], fixes: [], sdk: ['three'] }, ...more } satisfies Record<string, Json>);
const entries = [release('9.1.0', { presentation: 'a drawing' }), release('9.0.0', { title: null, intro: '' }), release('1.0.0')];
const night = (version: string): Json => ({ version, date: '2026-12-02', new: [{ text: 'one thing', area: 'ui', pr: 12 }, { text: 'another' }, { area: 'x' }], fixes: [{ text: 'a fix', area: 'chat-view', pr: 'x' }] });
const apk = (version: string, n = 7): Json => ({ name: `OpenChamber-${version}-${n}-android.apk`, browser_download_url: `https://github.com/openchamber/openchamber/releases/download/canary/OpenChamber-${version}-${n}-android.apk` });
const tags = (latest: Json = '9.1.0', next: Json = '9.2.0-canary.20270101.2'): Answer => ({ json: { 'dist-tags': { latest, canary: next } } });
const needs = (opencode: Json): Answer => ({ json: { engines: { opencode } } });
const world = { [api]: { json: { latestVersion: '9.1.0', updateAvailable: true, releaseNotes: 'From the service', releaseNotesUrl: 'https://openchamber.dev/notes', nextSuggestedCheckInSec: 3600 } }, [npm]: tags(), [`${npm}/9.1.0`]: needs('>=1.0.0'), [`${npm}/9.0.0`]: needs('>=1.0.0'),
  [`${npm}/9.2.0-canary.20270101.2`]: needs('>=1.0.0'), [full]: { json: { entries } }, [index]: { json: entries.map(({ groups, ...rest }) => ({ ...rest, app: groups })) satisfies Json }, [mirror]: { json: [night('9.2.0-canary.20270101.2'), night('9.2.0-canary.20270101.1'), night('9.1.0-canary.1.1')] }, [nights]: { json: [night('9.2.0-canary.20270101.2')] },
  [canary]: { json: { assets: [apk('9.2.0-canary.20270101.1'), apk('9.2.0-canary.20270101.10'), apk('9.2.0-canary.20270101.2'), { name: 'OpenChamber.dmg', browser_download_url: 'x' }, { name: 'OpenChamber-9.9.9-1-android.apk' }, null] } } } satisfies Record<string, Answer>;
const head = 'HEAD https://downloads.openchamber.dev/desktop/canary/OpenChamber-9.2.0-canary.20270101.10-7-android.apk';
const check = (query = 'appType=web'): Step => ({ target: `/api/openchamber/update-check?${query}${query.includes('installId') ? '' : '&installId=phone-1'}` });
const notes = (query: string): Step => ({ target: `/api/openchamber/release-notes?${query}` });
const set = (body: Json): Step => ({ method: 'PUT', target: '/api/config/settings', body, settle: 100, blind: true });
const proxied = (steps: Step[]): Step[] => [set({ outboundProxyUrl: 'http://proxy.example.com:3128' }), ...steps, set({ outboundProxyUrl: '' })];
const out: Scene[] = [];
const add = (name: string, steps: Step[], answers: Record<string, Answer | Answer[]> = {}, files: Record<string, Json> = {}) => out.push({ name, core: {}, world: { ...world, ...answers }, files: { 'home/.npmrc': null, ...files }, steps, skip: '^(settings|preferences|remote-clients)|^(GET|PATCH|POST) /api/|^PUT' });
const without = { [api]: { status: 500, json: {} } };
const android = 'appType=mobile-capacitor&platform=android&currentVersion=';
const wraps: [string, (steps: Step[]) => Step[]][] = [['', (steps) => steps], [' through the proxy', proxied]];
for (const [name, wrap] of wraps) {
  add(`checks${name}`, wrap([check(), check('appType=vscode&platform=macos&arch=arm64&currentVersion=1.0.0'), check('appType=desktop-electron&currentVersion=1.0.0'), check('')]));
  add(`checks without the service${name}`, wrap([check(), check('appType=vscode&currentVersion=1.0.0'), check('currentVersion=9.0.0')]), without);
  add(`canary of a phone${name}`, wrap([check(`${android}9.0.0`), check(`${android}9.2.0-canary.20270101.10`), check(`${android}9.9.9`)]), { [head]: { status: 200, text: '' } });
  add(`canary of a phone without the mirror${name}`, wrap([check(`${android}9.0.0`)]));
  add(`release notes${name}`, wrap([notes('version=9.1.0'), notes('version=9.1.0&since=1.0.0'), notes('version=9.2.0-canary.20270101.2&since=9.1.0-canary.1.1')]));
  add(`canary of the server${name}`, [set({ serverUpdateChannel: 'canary' }), ...wrap([check(), check('appType=web&currentVersion=9.2.0-canary.20270101.1'), check('appType=vscode&currentVersion=1.0.0')]), set({ serverUpdateChannel: 'stable' }), check('appType=web&currentVersion=9.2.0-canary.20270101.1')]);
  add(`a registry of its own${name}`, wrap([check()]), { 'GET https://npm.example.com/all/@openchamber%2Fweb': tags('9.0.0'), 'GET https://npm.example.com/all/@openchamber%2Fweb/9.0.0': needs('>= v99.0.0'), [api]: { json: { latestVersion: '9.0.0', updateAvailable: true } } },
    { 'home/.npmrc': 'registry=https://elsewhere.example.com\n@openchamber:registry=https://npm.example.com/all/\n//npm.example.com/all/:_authToken=invented\n' });
}
const queries = ['', 'appType=other', 'appType= web ', 'appType=web&reportUsage=false', 'appType=web&reportUsage=no', 'appType=web&reportUsage=TRUE', 'appType=web&deviceClass=tablet', 'appType=web&deviceClass=x&platform=ios&arch=arm64', 'appType=vscode&platform=x&arch=x', 'appType=web&currentVersion=v9.1.0', 'appType=web&currentVersion=9.1.0',
  'appType=web&currentVersion=10.0.0', 'appType=web&currentVersion=unknown', 'appType=vscode&currentVersion=unknown', 'appType=web&currentVersion=x', 'appType=web&instanceMode=remote', 'appType=mobile-capacitor&platform=ios&currentVersion=1.0.0', `${android}unknown`, 'appType=web&currentVersion=9.0.0-beta.1', 'appType=web&updateStatus=true'];
for (const query of queries) { add(`asked with ${query}`, [check(query)]); add(`asked with ${query}, no service`, [check(query)], without); }
for (const agent of ['', 'Mozilla/5.0 (iPhone)', 'Mozilla/5.0 (iPad)', 'Mozilla/5.0 (X11; Linux)']) add(`asked by "${agent}"`, [{ ...check(), headers: { 'user-agent': agent } }]);
const refused: [string, Answer][] = [['404', { status: 404, json: {} }], ['500', { status: 500, text: 'no' }], ['204', { status: 204 }], ['not JSON', { text: '<html>' }], ['nothing', { text: '' }], ['null', { json: null }], ['a list', { json: [] }], ['an empty object', { json: {} }], ['a text', { json: 'x' }], ['a cut line', { drop: true }], ['a redirect', { status: 302, headers: { location: '/moved' } }]];
for (const [name, answer] of refused) {
  for (const [place, request] of Object.entries({ service: api, npm, 'the full notes': full, 'the floor': `${npm}/9.1.0` })) {
    const byRequest: Record<string, Answer> = {};
    if (place !== 'service' && place !== 'the floor') for (const [key, value] of Object.entries(without)) byRequest[key] = value;
    byRequest[request] = answer;
    byRequest['GET https://registry.npmjs.org/moved'] = tags('9.1.0');
    byRequest['GET https://api.openchamber.dev/moved'] = { json: { entries } };
    add(`${place} answers ${name}`, [check(), check('appType=vscode&currentVersion=9.0.0')], byRequest);
  }
  add(`GitHub answers ${name}`, [check(`${android}9.0.0`)], { [canary]: answer, 'GET https://api.github.com/moved': world[canary] ?? {} });
  add(`no notes at all, ${name}`, [notes('version=9.1.0'), notes('version=9.2.0-canary.20270101.2')], { [full]: answer, [index]: answer, [mirror]: answer, [nights]: answer });
  add(`notes from the second place, ${name}`, [notes('version=9.1.0&since=9.0.0'), notes('version=9.2.0-canary.20270101.2')], { [full]: answer, [mirror]: answer });
}
for (const [name, answer] of Object.entries<Json>({ older: { latestVersion: '1.0.0', updateAvailable: true }, same: { latestVersion: '2.12.1', updateAvailable: true }, 'not offered': { latestVersion: '9.1.0', updateAvailable: false }, 'offered by a word': { latestVersion: '9.1.0', updateAvailable: 'yes' }, 'without words': { latestVersion: '9.1.0', updateAvailable: true }, 'odd words': { latestVersion: '9.1.0', updateAvailable: true, releaseNotes: 1, releaseNotesUrl: 2, nextSuggestedCheckInSec: '5' }, 'ahead of npm': { latestVersion: '9.5.0', updateAvailable: true }, 'no version': { latestVersion: 7 }, empty: { latestVersion: '', updateAvailable: true } } satisfies Record<string, Json>))
  add(`the service says ${name}`, [check(), check('appType=vscode&currentVersion=2.0.0')], { [api]: { json: answer } });
for (const [name, answer] of Object.entries<Json>({ 'no latest': { 'dist-tags': { canary: '9.2.0-canary.1.1' } }, 'a broken latest': { 'dist-tags': { latest: 'x', canary: 'y' } }, 'no tags': { versions: {} }, older: { 'dist-tags': { latest: '1.0.0', canary: '1.0.0-canary.1.1' } } } satisfies Record<string, Json>))
  add(`npm says ${name}`, [check(), set({ serverUpdateChannel: 'canary' }), check(), set({ serverUpdateChannel: 'stable' })], { ...without, [npm]: { json: answer } });
for (const engine of ['>=99.0.0', '>= v99.1.2', '>99.0.0', '99.0.0', '>=99.0', '>=99.0.0 <100', '', 7, null, ' >=99.0.0 '] satisfies Json[]) add(`OpenCode floor ${JSON.stringify(engine)}`, [check()], { [`${npm}/9.1.0`]: needs(engine) });
for (const query of ['', 'version=9.1.0&since=', 'version=9.1.0&since=9.1.0', 'version=9.0.0&since=9.1.0', 'version=9.1', 'version=v9.1.0', 'version=9.1.0&since=x', 'version=9.1.0&version=9.0.0', 'version=8.0.0', 'version=9.1.0-beta.1', 'version= 9.1.0']) add(`notes asked with ${query}`, [notes(query)]);
add('notes for others', [{ ...notes('version=9.1.0'), auth: 'device' }, { ...notes('version=9.1.0'), auth: 'hub' }, { ...notes('version=9.1.0'), auth: 'none' }]);
add('checks for others', [{ ...check(), auth: 'device' }, { ...check(), auth: 'hub' }, { ...check(), auth: 'none' }]);
for (const [name, text] of Object.entries({ token: '//registry.npmjs.org/:_authToken=${HOME}\n', auth: '//registry.npmjs.org/:_auth=aW52ZW50ZWQ=\n', password: '//registry.npmjs.org/:username=me\n//registry.npmjs.org/:_password=aW52ZW50ZWQ=\n', 'a missing variable': '//registry.npmjs.org/:_authToken=${NOTHING}\n', 'a broken address': 'registry=ftp://x\n', 'a login in the address': 'registry="https://me:secret@registry.npmjs.org/"\n' }))
  add(`npm login by ${name}`, [check()], without, { 'home/.npmrc': text });
add('a dead proxy', [set({ outboundProxyUrl: 'http://proxy.example.com:9' }), check(), check('appType=vscode&currentVersion=1.0.0'), check(`${android}9.0.0`), notes('version=9.1.0'), set({ outboundProxyUrl: '' })]);
export default process.env.RUN ? out.filter((scene, i) => i % 5 === 0 || / proxy$/.test(scene.name)) : out;
