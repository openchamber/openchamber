// Installing from folders, uploads, URLs and Git, invalid packages, replacement and updates.
import { packageOf, manifestOf, zipBase64, packageOfZip, seedFiles, withFiles, type Files } from './fixtures.ts';
import { del, get, post, put, send, type Scene } from './scenes.ts';

const strip = (files: Files, prefix: string): Files => Object.fromEntries(Object.entries(files).map(([name, value]) => [name.slice(prefix.length), value]));
const gitConfig = { 'home/.gitconfig': '[url "http://127.0.0.1:{{gitport}}/"]\n\tinsteadOf = https://ghe.example.com/\n' } as Files;
// `git` finds this ssh first. It writes down how it was called and goes to the sshd of this run.
const sshWorld = withFiles({
  'tools/ssh': { text: `#!/bin/bash\necho "ssh $*" >> /p/data/ssh-calls.txt\nwords=(); for word; do words+=("\${word/#git@/}"); done\nexec /usr/bin/ssh -F /p/home/ssh/config "\${words[@]}"\n`, mode: 0o755 },
  'home/ssh/config': 'Host *\n  HostName 127.0.0.1\n  Port {{sshport}}\n  User {{sshuser}}\n  IdentityFile /p/home/ssh/person\n  UserKnownHostsFile /dev/null\n  LogLevel ERROR\n',
  'home/ssh/person': { text: '{{sshkey}}', mode: 0o600 },
  'data/git-identities.json': JSON.stringify({ profiles: [{ id: 'work', name: 'Work', userName: 'Mona', userEmail: 'mona@example.com', sshKey: '/p/home/ssh/person' }, { id: 'lost', name: 'Lost', userName: 'Mona', userEmail: 'mona@example.com', sshKey: "/p/home/no key's" }] }),
}) as Files;
const zipSmall = packageOfZip({ id: 'zipguest', name: 'Zip guest' }, { 'text.txt': 'from zip\n' });
const zipRooted = packageOfZip({ id: 'ziproot', name: 'Zip root' }, {}, 'single-root');
const zipBad = Buffer.from('not a zip').toString('base64');
const zipTraversal = zipBase64([
  { name: 'package.json', text: JSON.stringify(manifestOf({ id: 'zipbad', name: 'Zip bad' })) },
  { name: 'index.html', text: '<script src="main.js"></script>' },
  { name: 'main.js', text: 'void 0;' },
  { name: '../outside.txt', text: 'should not land' },
]);
const zipAbsolute = zipBase64([
  { name: '/tmp/absolute.txt', text: 'no' },
]);
const zipBackslash = zipBase64([
  { name: 'dir\\file.txt', text: 'no' },
]);
const zipSymlink = zipBase64([
  { name: 'package.json', text: JSON.stringify(manifestOf({ id: 'ziplink', name: 'Zip link' })) },
  { name: 'index.html', text: '<script src="main.js"></script>' },
  { name: 'main.js', text: 'void 0;' },
  { name: 'escape', text: '/p/project/secret.txt', unixMode: 0o120777 },
]);

const manifestText = (id: string, more: Record<string, unknown> = {}, version = '1.0.0') => JSON.stringify({
  name: `@acme/${id}`, version, openchamber: { apiVersion: 1, contributes: { panel: { id, name: id, icon: 'icon.svg', entry: 'index.html' }, ...more } },
}, null, 2);

const badPackage = (id: string, manifest: string, extra: Files = {}): Files => ({
  [`ext/${id}/package.json`]: manifest,
  [`ext/${id}/index.html`]: '<script src="main.js"></script>',
  [`ext/${id}/main.js`]: 'void 0;',
  [`ext/${id}/icon.svg`]: '<svg></svg>',
  ...extra,
});
const pkg = (id: string, options: Record<string, unknown> = {}, extra: Files = {}): Files => packageOf({ id, name: id, ...options } as never);
const dest = (id: string) => `data/extensions/${id}/`;

export const install = (): Scene[] => [
  {
    id: 'install folder',
    files: withFiles(
      pkg('folderinst'),
      { 'ext/folderalt/package.json': manifestText('folderinst'), 'ext/folderalt/index.html': '<script src="main.js"></script>', 'ext/folderalt/main.js': 'void 0;', 'ext/folderalt/icon.svg': '<svg></svg>' },
      { 'ext/sibling.txt': 'not part of the package' },
      pkg('made', { name: 'Made' }),
    ),
    steps: [
      post('/api/guests', { path: '/p/ext/folderinst' }),
      get('/api/guests'),
      post('/api/guests', { path: '/p/ext/folderinst' }),
      post('/api/guests', { path: '/p/ext/folderalt' }),
      post('/api/guests', { path: '/p/ext/folderinst', replace: true }),
      post('/api/guests', { path: '/p/ext/folderalt', replace: true }),
      get('/api/guests'),
      post('/api/guests', { path: 'relative' }),
      post('/api/guests', { path: '/p/ext/missing' }),
      post('/api/guests', { path: '/p/ext/sibling.txt' }),
      post('/api/guests', { path: '/p/ext/folderinst', url: 'https://github.com/acme/x.git' }),
      post('/api/guests', {}),
      post('/api/guests', { path: '' }),
      post('/api/guests', { path: 5 }),
      post('/api/guests', { path: '/p/ext/simple', replace: 'yes' }),
      post('/api/guests', { path: '/p/ext/made', folders: ['/p/project'] }),
      post('/api/guests', { path: '/p/ext/made', replace: true, folders: [] }),
      post('/api/guests', { path: '/p/ext/made', folders: ['relative'] }),
      post('/api/guests', { path: '/p/ext/made', folders: Array(17).fill('/p/x') }),
    ],
  },
  {
    id: 'install folder keep data on replace',
    files: withFiles(pkg('folderkeep'), { 'ext/folderalt2/package.json': manifestText('folderkeep'), 'ext/folderalt2/index.html': '<script src="main.js"></script>', 'ext/folderalt2/main.js': 'void 0;', 'ext/folderalt2/icon.svg': '<svg></svg>' }),
    steps: [
      post('/api/guests', { path: '/p/ext/folderkeep', folders: ['/p/project'] }),
      post('/api/guests/folderkeep/storage', { op: 'set', scope: 'instance', key: 'kept', value: 1 }),
      put('/api/guests/folderkeep/folders', { folders: ['/p/home'] }),
      post('/api/guests', { path: '/p/ext/folderalt2', replace: true }),
      get('/api/guests'),
      post('/api/guests/folderkeep/storage', { op: 'get', scope: 'instance', key: 'kept' }),
      post('/api/guests', { path: '/p/ext/folderalt2', replace: true, folders: [] }),
      get('/api/guests'),
    ],
  },
  {
    id: 'install invalid manifests',
    files: {
      'ext/badjson/package.json': '{broken',
      'ext/badid/package.json': manifestText('Bad Id'),
      'ext/noentry/package.json': manifestText('noentry', { panel: { id: 'noentry', name: 'No entry', icon: 'icon.svg', entry: 'missing.html' } }),
      'ext/noicon/package.json': manifestText('noicon', { panel: { id: 'noicon', name: 'No icon', icon: 'missing.svg', entry: 'index.html' } }),
      ...packageOf({ id: 'noicon' }, {}),
      ...badPackage('missingbuild', manifestText('missingbuild')),
      'ext/missingbuild/index.html': '<script src="absent.js"></script>',
      'ext/oldhost/package.json': JSON.stringify({ name: '@acme/oldhost', version: '1.0.0', openchamber: { apiVersion: 1, engines: { openchamber: '>=90.0.0' }, contributes: { panel: { id: 'oldhost', name: 'Old', icon: 'icon.svg', entry: 'index.html' } } } }),
      'ext/oldhost/index.html': '<script src="main.js"></script>', 'ext/oldhost/main.js': '', 'ext/oldhost/icon.svg': '<svg></svg>',
      'ext/noapi/package.json': JSON.stringify({ name: '@acme/noapi', version: '1.0.0', openchamber: { apiVersion: 2, contributes: { panel: { id: 'noapi', name: 'No api', icon: 'icon.svg' } } } }),
      'ext/noid/package.json': JSON.stringify({ name: '@acme/noid', version: '1.0.0', openchamber: { apiVersion: 1, contributes: {} } }),
      'ext/badver/package.json': JSON.stringify({ name: '@acme/badver', version: 'not-a-version', openchamber: { apiVersion: 1, contributes: { panel: { id: 'badver', name: 'Bad', icon: 'icon.svg' } } } }),
      'ext/symlink/package.json': manifestText('symlink'),
      'ext/symlink/index.html': '<script src="main.js"></script>', 'ext/symlink/main.js': 'void 0;', 'ext/symlink/icon.svg': '-> /p/ext/symlink/index.html',
      'ext/escaping/package.json': manifestText('escaping'),
      'ext/escaping/index.html': '<script src="main.js"></script>', 'ext/escaping/main.js': 'void 0;', 'ext/escaping/icon.svg': '-> /p/ext/simple/index.html',
      'ext/outlink/index.html': '-> /p/ext/simple/index.html',
      ...pkg('outlink'),
    },
    steps: [
      post('/api/guests', { path: '/p/ext/badjson' }),
      post('/api/guests', { path: '/p/ext/badid' }),
      post('/api/guests', { path: '/p/ext/noentry' }),
      post('/api/guests', { path: '/p/ext/noicon' }),
      post('/api/guests', { path: '/p/ext/missingbuild' }),
      post('/api/guests', { path: '/p/ext/oldhost' }),
      post('/api/guests', { path: '/p/ext/noapi' }),
      post('/api/guests', { path: '/p/ext/noid' }),
      post('/api/guests', { path: '/p/ext/badver' }),
      post('/api/guests', { path: '/p/ext/symlink' }),
      post('/api/guests', { path: '/p/ext/escaping' }),
      post('/api/guests', { path: '/p/ext/outlink' }),
      get('/api/guests'),
    ],
  },
  {
    id: 'upload of many megabytes',
    files: gitConfig,
    steps: [60_000_000, 70_000_001].map((size) => send('POST', '/api/guests/upload', { bytesRepeat: [0, size, 0x78] })),
  },
  {
    id: 'install upload',
    files: { 'ext/zipguest/package.json': manifestText('zipguest') },
    steps: [
      send('POST', '/api/guests/upload', { bytes: zipSmall }),
      get('/api/guests'),
      send('POST', '/api/guests/upload', { bytes: zipSmall }),
      send('POST', '/api/guests/upload?replace=true', { bytes: zipSmall }),
      send('POST', '/api/guests/upload?replace=1', { bytes: zipSmall }),
      send('POST', '/api/guests/upload?folders=%2Fp%2Fproject&name=guest.zip', { bytes: zipSmall, headers: { 'content-type': 'application/octet-stream' } }),
      send('POST', '/api/guests/upload?folders=bad', { bytes: zipSmall }),
      send('POST', '/api/guests/upload?folders=%5B%22relative%22%5D', { bytes: zipSmall }),
      send('POST', '/api/guests/upload', { bytes: zipSmall, headers: { 'content-type': 'application/zip' } }),
      send('POST', '/api/guests/upload', { bytes: zipSmall, contentType: null }),
      send('POST', '/api/guests/upload', { bytes: zipBad }),
      send('POST', '/api/guests/upload', { bytes: zipTraversal }),
      send('POST', '/api/guests/upload', { bytes: zipAbsolute }),
      send('POST', '/api/guests/upload', { bytes: zipBackslash }),
      send('POST', '/api/guests/upload', { bytes: zipSymlink }),
      send('POST', '/api/guests/upload', { bytes: zipRooted }),
      send('POST', '/api/guests/upload', { bytesRepeat: [0, 70001, 0x78] }),
      send('POST', '/api/guests/upload', { bytes: zipSmall, headers: { 'content-length': '70001' } }),
      get('/api/guests'),
    ],
  },
  {
    id: 'install zip by address',
    files: { 'ext/zipguest/package.json': manifestText('zipguest') },
    steps: [
      post('/api/guests', { url: 'https://github.com/acme/guest/archive/main.zip' }),
      get('/api/guests'),
      post('/api/guests', { url: 'https://github.com/acme/guest/archive/main.zip' }),
      post('/api/guests', { url: 'https://github.com/acme/guest/archive/main.zip', replace: true }),
      post('/api/guests', { url: 'https://github.com/acme/guest/archive/moved.zip' }),
      post('/api/guests', { url: 'https://github.com/acme/guest/archive/broken.zip' }),
      post('/api/guests', { url: 'https://github.com/acme/guest/archive/missing.zip' }),
      post('/api/guests', { url: 'http://github.com/acme/x.zip' }),
      post('/api/guests', { url: 'file:///p/guest.zip' }),
      post('/api/guests', { url: 'https://user:pass@github.com/acme/x.zip' }),
      post('/api/guests', { url: '/p/guest.zip' }),
    ],
  },
  {
    id: 'install git address',
    files: gitConfig,
    repos: { gitpkg: strip(packageOf({ id: 'gitpkg', name: 'Git guest' }), 'ext/gitpkg/') },
    steps: [
      post('/api/guests', { url: 'https://ghe.example.com/gitpkg.git' }),
      get('/api/guests'),
      post('/api/guests', { url: 'https://ghe.example.com/gitpkg.git' }),
      post('/api/guests', { url: 'https://ghe.example.com/gitpkg.git', replace: true }),
      post('/api/guests', { url: 'https://ghe.example.com/missing.git' }),
      post('/api/guests', { url: 'https://ghe.example.com/gitpkg.git#bad..ref' }),
      post('/api/guests', { url: 'https://ghe.example.com/gitpkg.git#main' }),
      del('/api/guests/gitpkg'),
      get('/api/guests'),
    ],
  },
  {
    id: 'update git same and wider',
    files: gitConfig,
    repos: { gitup: strip(packageOf({ id: 'gitup', name: 'Update guest' }), 'ext/gitup/') },
    steps: [
      post('/api/guests', { url: 'https://ghe.example.com/gitup.git' }),
      put('/api/guests/gitup/capabilities', { granted: [] }),
      post('/api/guests/updates/check', {}),
      post('/api/guests/updates/check', { force: true }),
      { method: 'POST', target: '/api/guests/gitup/update', remote: { repo: 'gitup', files: strip(packageOf({ id: 'gitup', name: 'Update guest', version: '1.1.0' }), 'ext/gitup/') } },
      get('/api/guests'),
      post('/api/guests/updates/check', { force: true }),
      { method: 'POST', target: '/api/guests/gitup/update', remote: { repo: 'gitup', files: strip(packageOf({ id: 'gitup', name: 'Update guest', version: '2.0.0', capabilities: ['files'] }), 'ext/gitup/') } },
      get('/api/guests'),
      post('/api/guests/updates/check', { force: true }),
      { method: 'POST', target: '/api/guests/gitup/update', remote: { repo: 'gitup', files: { 'package.json': '{broken', 'index.html': '<script src="main.js"></script>' } } },
      get('/api/guests'),
      { method: 'POST', target: '/api/guests/gitup/update', remote: { repo: 'gitup', files: strip(packageOf({ id: 'gitup', name: 'Update guest', version: '3.0.0', missingBuild: true }), 'ext/gitup/') } },
      get('/api/guests'),
      { method: 'POST', target: '/api/guests/gitup/update', remote: { repo: 'gitup', files: strip(packageOf({ id: 'otherid', name: 'Other id', version: '4.0.0' }), 'ext/otherid/') } },
      get('/api/guests'),
      post('/api/guests/gitup/update'),
      post('/api/guests/updates/check', { force: 'yes' }),
      post('/api/guests/updates/check', { extra: true }),
    ],
  },
  {
    id: 'update kinds',
    files: withFiles(pkg('folderpkg', { name: 'Folder' }), pkg('zipkind', { name: 'Zip' }), {}, seedFiles('seeded', { name: 'Seeded' }, {}, { grants: [] })),
    steps: [
      post('/api/guests', { path: '/p/ext/folderpkg' }),
      post('/api/guests/folderpkg/update'),
      post('/api/guests/unknown/update'),
      post('/api/guests/updates/check', {}),
      post('/api/guests/unknown/updates/check'),
      post('/api/guests/folderpkg/updates/check'),
      put('/api/guests/seeded/enabled', { enabled: false }),
      del('/api/guests/seeded'),
    ],
  },
  {
    id: 'install git over ssh',
    files: sshWorld,
    repos: { sshpkg: strip(packageOf({ id: 'sshpkg', name: 'SSH guest' }), 'ext/sshpkg/'), sshtwo: strip(packageOf({ id: 'sshtwo', name: 'Two' }), 'ext/sshtwo/') },
    steps: [
      post('/api/guests', { url: 'git@git.example.com:sshpkg.git' }),
      get('/api/guests'),
      post('/api/guests', { url: 'ssh://git@git.example.com/sshtwo.git', gitIdentityId: 'work' }),
      post('/api/guests', { url: 'ssh://git@git.example.com/sshtwo.git', gitIdentityId: 'lost', replace: true }),
      post('/api/guests', { url: 'ssh://git.example.com/sshtwo.git', gitIdentityId: 'nobody', replace: true }),
      post('/api/guests', { url: 'git@git.example.com:missing.git' }),
      { method: 'POST', target: '/api/guests/sshpkg/update', remote: { repo: 'sshpkg', files: strip(packageOf({ id: 'sshpkg', name: 'SSH guest', version: '2.0.0' }), 'ext/sshpkg/') } },
      get('/api/guests'),
    ],
  },
  {
    // What checks and updates of a server that was killed left behind. Process 4194303 does not run, 1 does.
    id: 'update checks clear what a killed one left',
    files: withFiles(gitConfig, {
      'tmp/openchamber-update-check-4194303-aB3dE6/HEAD': { text: 'old', hours: 3 },
      'tmp/openchamber-update-check-4194303-fresh1/HEAD': 'new',
      'tmp/openchamber-update-check-1-aB3dE6/HEAD': { text: 'its server runs', hours: 3 },
      'tmp/openchamber-update-check-4194303-toolong/HEAD': { text: 'another name', hours: 3 },
      'tmp/openchamber-update-check-04194303-aB3dE6/HEAD': { text: 'another name', hours: 3 },
    }),
    repos: { gitleft: strip(packageOf({ id: 'gitleft', name: 'Left guest' }), 'ext/gitleft/') },
    steps: [
      post('/api/guests', { url: 'https://ghe.example.com/gitleft.git' }),
      post('/api/guests/updates/check', { force: true }, { write: {
        'data/extensions/gitleft/.git/objects/pack/tmp_pack_old': { text: 'x', hours: 3 },
        'data/extensions/gitleft/.git/objects/pack/tmp_pack_new': 'x',
        'data/extensions/gitleft/.git/objects/pack/pack-1.keep': { text: 'fetch-pack 7 on here', hours: 3 },
        'data/extensions/gitleft/.git/objects/pack/pack-2.keep': { text: 'kept by hand', hours: 3 },
      }, left: ['tmp', 'data/extensions/gitleft/.git/objects/pack'] }),
    ],
  },
];
