import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = await fs.mkdtemp(join(tmpdir(), 'oc-media-'));
const outside = join(root, 'outside');
const sides = [];
for (const [index, server] of process.argv.slice(2, 4).entries()) {
  const load = name => import(pathToFileURL(resolve(server, 'lib/openchamber-control', `${name}.js`)));
  const [open, shots, images, { OpenChamberControlError }] = await Promise.all(['file-open', 'screenshots', 'generate-image', 'error'].map(load));
  sides.push({ open, shots, images, OpenChamberControlError, root: join(root, `side${index}`) });
}
assert.equal(sides.length, 2, 'usage: node check-control-media.mjs <published build/server> <server under test>');
let compared = 0;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const moment = new Date(2026, 0, 2, 3, 4, 5, 6);

function describe(value, side) {
  const seen = value instanceof Error
    ? { name: value.name, message: value instanceof TypeError ? undefined : value.message, code: value.code, status: value.statusCode,
      control: value instanceof side.OpenChamberControlError, keys: Object.keys(value) }
    : value;
  return JSON.stringify(seen, (key, item) => (item === undefined ? '<undefined>' : Number.isNaN(item) ? '<NaN>' : item))?.replaceAll(side.root, '<root>');
}
async function tree(directory) {
  const out = [];
  for (const name of (await fs.readdir(directory, { recursive: true })).sort()) {
    const info = await fs.lstat(join(directory, name));
    out.push([name, (info.mode & 0o777).toString(8), info.isFile() ? (await fs.readFile(join(directory, name))).toString('hex') : '']);
  }
  return out;
}
async function same(name, run) {
  const seen = [];
  for (const side of sides) {
    for (const old of [side.root, outside]) await fs.rm(old, { recursive: true, force: true });
    await fs.mkdir(outside);
    await fs.mkdir(join(side.root, 'dir'), { recursive: true });
    await fs.writeFile(join(side.root, 'note.txt'), 'hello');
    await fs.writeFile(join(side.root, 'in.png'), PNG);
    const log = [];
    let result;
    try { result = await run(side, log); } catch (error) { result = error; }
    seen.push([describe(result, side), describe(log, side), describe(await tree(side.root), side)]);
  }
  assert.deepEqual(seen[1], seen[0], name);
  compared += 1;
}

async function fileOpen() {
  const opened = (side, log, options = {}) => side.open.createFileOpenRequester({ emit: item => { log.push(item); return 1; }, ...options });
  for (const path of [null, undefined, '', 'note.txt', 'dir/../note.txt', 'dir', '.', 'gone', 'note.txt/', 'note.txt/x', 5, 'a\0b']) {
    for (const directory of [undefined, null, '', 'root']) {
      for (const sessionId of [undefined, 's']) {
        await same(`open ${path} ${directory}`, (side, log) => opened(side, log).request({ path, directory: directory === 'root' ? side.root : directory, sessionId }));
      }
    }
  }
  await same('absolute', (side, log) => opened(side, log).request({ path: `${side.root}/dir/..//note.txt`, directory: '/elsewhere' }));
  await same('no argument', (side, log) => opened(side, log).request());
  await same('shape', side => [Object.keys(side.open), Object.keys(opened(side, [])), side.open.createFileOpenRequester.length]);
  for (const count of [0, 1, 2, undefined, false]) {
    await same(`emit ${count}`, (side, log) => opened(side, log, { emit: (...args) => { log.push(args); return count; } }).request({ path: 'note.txt', directory: side.root }));
  }
  const file = { isFile() { return this === file; }, size: 7 };
  const denied = Object.assign(new Error('denied'), { code: 'EACCES' });
  for (const stat of [async () => file, () => file, async () => ({ isFile: () => false }), () => { throw { code: 'ENOENT' }; }, async () => { throw denied; },
    async () => { throw 'text'; }, async () => { throw null; }, () => { throw undefined; }]) {
    await same(`stat ${stat}`, (side, log) => opened(side, log, { stat: (...args) => { log.push(args); return stat(); } }).request({ path: '/x' }));
  }
  for (const side of sides) {
    const failure = new Error('emit failed');
    await assert.rejects(opened(side, [], { emit() { throw failure; } }).request({ path: 'in.png', directory: root + '/side1' }), error => error === failure);
  }
}

async function screenshots() {
  const base64 = PNG.toString('base64');
  for (const label of [undefined, null, '', '--', 'Hello, World!', 'İstanbul K', 'Ünï / Page', 'a'.repeat(60), `${'a'.repeat(47)} b`, `${'a'.repeat(48)}-b`,
    `-${'ab-'.repeat(30)}`, 42, true, {}, ['a', 'b'], Symbol('x'), '日本', '\0a\n', Object.create(null)]) {
    await same('slug', side => side.shots.screenshotSlug(label));
  }
  for (const mime of [undefined, null, 'image/jpeg', 'image/png', 'image/webp', 'IMAGE/PNG', 'text/html', 5]) {
    await same(`mime ${mime}`, side => side.shots.writeScreenshot({ directory: side.root, base64, mime, label: 'Page', now: moment }));
  }
  for (const fields of [{}, { directory: ' ' }, { directory: 5, base64 }, { directory: '/x' }, { directory: '/x', base64: '' }, { directory: '/x', base64: 5 }]) {
    await same('refused', side => side.shots.writeScreenshot(fields));
  }
  for (const image of ['@@', 'YQ', 'data:image/png;base64,YQ==', base64.replaceAll('+', '-')]) {
    await same(`base64 ${image}`, side => side.shots.writeScreenshot({ directory: `${side.root}/dir/../new`, base64: image, now: moment }));
  }
  await same('dates', side => side.shots.writeScreenshot({ directory: side.root, base64, now: new Date(Number.NaN) }));
  await same('far dates', side => side.shots.writeScreenshot({ directory: side.root, base64, now: new Date(8.64e15) }));
  await same('own fs', async (side, log) => side.shots.writeScreenshot({ directory: side.root, base64, now: moment, fs: {
    mkdir: (...args) => { log.push(['mkdir', ...args]); }, writeFile: (...args) => { log.push(['write', Buffer.isBuffer(args[1]), ...args]); },
  } }));
  for (const machine of ['', 'dir', 'dir/..', '..', 'gone']) {
    for (const directory of ['', 'dir', '..odd', 'link', 'missing']) {
      await same(`machine ${machine} ${directory}`, async (side, log) => {
        await fs.mkdir(join(side.root, '..odd'));
        await fs.symlink(outside, join(side.root, 'link'));
        const write = () => side.shots.writeScreenshot({ directory: join(side.root, directory), base64, now: moment, machineSessionDirectory: join(side.root, machine) });
        const first = await write();
        log.push(await write().catch(error => error.message));
        return first;
      });
    }
  }
  for (const side of sides) {
    const failure = new Error('disk');
    await assert.rejects(side.shots.writeScreenshot({ directory: '/x', base64, fs: { mkdir() { throw failure; } } }), error => error === failure);
  }
  const capture = data => JSON.stringify({ ok: true, action: 'browser.capture', data });
  for (const text of [capture({ path: ' a.png ' }), capture({ path: ' ' }), capture({ path: 5 }), capture(null), capture(['a']), capture('a'), '', '{', 'null', '[]', '5',
    JSON.stringify({ ok: 1, action: 'browser.capture', data: { path: 'a' } }), JSON.stringify({ ok: true, action: 'browser.open', data: { path: 'a' } }), `x ${capture({ path: 'a' })}`, undefined, null]) {
    await same(`captured ${text}`, side => side.shots.capturedScreenshotPaths(text));
  }
  await same('directory', side => [side.shots.SCREENSHOT_DIRECTORY, Object.keys(side.shots).sort(), side.shots.writeScreenshot.length]);
}

async function images() {
  const settings = { agentImageToolEnabled: true, agentImageModel: ' p/vendor/m ' };
  const picture = (mime = 'image/png') => ({ type: 'image', data: PNG.toString('base64'), mime });
  const action = (side, log, { image = () => ({ images: [picture()] }), ...options } = {}) => side.images.createImageGenerationAction({
    readSettings: async () => settings, fsPromises: fs, catalogRetryDelaysMs: [0, 0], now: () => moment,
    getClient: async () => ({ experimental: { generate: { image: (request, given) => { log.push([request, Object.keys(given), given.signal.aborted]); return image(request, given); } } } }),
    ...options,
  });
  const run = (name, input, options, context = side => ({ directory: side.root })) => same(name, (side, log) =>
    action(side, log, options?.(log, side))(input instanceof Function ? input(side) : input, context?.(side)));
  for (const value of [null, undefined, {}, { ...settings, agentImageToolEnabled: 1 }, ...[undefined, 5, '', '/m', 'p/', 'pm', '/', 'p/m', 'é/日/本'].map(agentImageModel => ({ ...settings, agentImageModel }))]) {
    await run(`settings ${JSON.stringify(value)}`, { prompt: 'x', path: 'a' }, () => ({ readSettings: async () => value }));
  }
  await run('settings refused', { prompt: 'x' }, () => ({ readSettings: async () => { throw new Error('no'); } }));
  await run('settings threw', { prompt: 'x' }, () => ({ readSettings: () => { throw new Error('no'); } }));
  const inputs = [
    ...[undefined, null, ' ', 5, ' cat ', 'x'.repeat(8000), 'x'.repeat(8001), '😀'.repeat(4000), '😀'.repeat(4001)].map(prompt => ({ prompt })),
    ...[null, 0, 1, 4, 5, -1, 1.5, '1', '04', '5', '', ' 2', '2\n', '1e0', true, Number.NaN, Infinity, [2], 1n].map(count => ({ count })),
    ...[null, 5, ' ', '16:9', ' 1.5:1 ', '1.:1', '16:9\n', 'wide', '٣:٤'].map(aspect => ({ aspect })),
    ...[null, 5, ' 2K ', '12345678', '123456789', '2 K', 'é'].map(resolution => ({ resolution })),
    ...[null, [], '', ' in.png ', 'in.png', ['in.png', './dir/../in.png'], ['in.png', 5], [' '], 'gone.png', 'note.txt', 'dir', 'in.png/x', Array(8).fill('in.png'), Array(9).fill('in.png'), {}, 5].map(list => ({ images: list })),
    ...['a', 'a.', 'a.gif', '.png', 'n/e/w.png', 'dir/', 'dir/.', 'dir/..', '../side.png', ' ', 5, 'a b.tar.gz'].map(path => ({ path })),
    { images: 'in.png', count: 2, aspect: '1:1', resolution: '1K' },
  ];
  for (const input of inputs) {
    const named = { prompt: 'x', path: 'out', ...input };
    await run(`input ${Object.entries(input)}`, named);
    await run(`input without a directory ${Object.entries(input)}`, named, undefined, null);
  }
  for (const tail of ['dir/abs', 'dir/.', 'dir/..', 'dir/', 'dir//x.jpg', '../up/x']) await run(`absolute ${tail}`, side => ({ prompt: 'x', path: `${side.root}/${tail}` }));
  await run('absolute source', side => ({ prompt: 'x', path: 'o', images: [`${side.root}/dir/../in.png`] }), undefined, () => undefined);

  const heads = ['89504e470d0a1a0a', '89504e470d0a1a', 'ffd8ff', 'ffd8', '474946383961', '474946383761', '474946383861', '524946460000000057454250', '5249464600000000574542', '52494646000000005745425000', ''];
  for (const head of heads) {
    await same(`mime of ${head}`, async (side, log) => {
      await fs.writeFile(join(side.root, 'in.png'), Buffer.from(head, 'hex'));
      return action(side, log)({ prompt: 'x', images: 'in.png', path: 'o' }, { directory: side.root });
    });
  }
  for (const size of [10 * 1024 * 1024, 10 * 1024 * 1024 + 1]) {
    await same(`size ${size}`, async side => {
      await fs.truncate(join(side.root, 'in.png'), size);
      const result = await action(side, [])({ prompt: 'x', images: 'in.png', path: 'o' }, { directory: side.root }).catch(error => error);
      await fs.rm(join(side.root, 'in.png'));
      return describe(result, side);
    });
  }
  for (const open of [() => { throw Object.assign(new Error('gone'), { code: 'ENOENT' }); }, async () => { throw new Error('denied'); }, () => { throw 'text'; }, async () => { throw null; }]) {
    await run(`open ${open}`, { prompt: 'x', images: 'in.png' }, () => ({ fsPromises: { ...fs, open } }));
  }
  for (const file of ['in.png', 'note.txt', 'dir']) {
    await run(`closes ${file}`, { prompt: 'x', images: file, path: 'o' }, log => ({ fsPromises: { ...fs, async open(...args) {
      const handle = await fs.open(...args);
      return { stat: () => handle.stat(), readFile: () => handle.readFile(), close: () => { log.push(['closed', args]); return handle.close(); } };
    } } }));
  }

  const tagged = (tag, message) => Object.assign(new Error(message), { _tag: tag });
  for (const tag of ['ModelNotFoundError', 'UnsupportedModelError', 'ProviderRequestError', 'InvalidRequestError', 'ServiceUnavailableError', 'Other', undefined]) {
    for (const message of ['Nope. ', '...', '', undefined, 5, ' é $& ']) {
      await run(`${tag} ${message}`, { prompt: 'x' }, () => ({ image: async () => { throw { _tag: tag, message }; } }));
    }
  }
  for (const thrown of [null, undefined, 'text', 5]) await run(`thrown ${thrown}`, { prompt: 'x' }, () => ({ image() { throw thrown; } }));
  for (const delays of [[], [0], [0, 0, 0], undefined]) {
    await run(`retries ${delays}`, { prompt: 'x', path: 'o' }, () => {
      let left = delays ? 3 : 1;
      return { catalogRetryDelaysMs: delays, image() { if (left--) throw tagged('ModelNotFoundError', 'cold'); return { images: [picture()] }; } };
    });
  }
  await run('changes to another error', { prompt: 'x' }, () => {
    let first = true;
    return { image() { const error = first ? tagged('ModelNotFoundError', 'cold') : tagged('ProviderRequestError', 'no'); first = false; throw error; } };
  });
  for (const answer of [undefined, null, {}, { images: null }, { images: [] }, { images: 'abc' }]) await run(`answer ${JSON.stringify(answer)}`, { prompt: 'x' }, () => ({ image: () => answer }));
  for (const mime of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', undefined]) {
    for (const path of [undefined, 'o', 'o.bin', '/']) await run(`saved ${mime} ${path}`, { prompt: 'x', path }, () => ({ fsPromises: { ...fs, mkdir: async () => {}, writeFile: async () => {} }, image: () => ({ images: [picture(mime), picture(mime), picture()] }) }));
  }
  await run('one unnamed', { prompt: 'x' }, log => ({ fsPromises: { ...fs, mkdir: async (...args) => { log.push(args); }, writeFile: async (...args) => { log.push(args); } } }));
  await run('invalid clock', { prompt: 'x' }, () => ({ now: () => new Date(Number.NaN), fsPromises: { ...fs, mkdir: async () => {}, writeFile: async () => {} } }));
  for (const cost of [0, 0.5, -1, '1', null, Number.NaN, Infinity]) await run(`cost ${cost}`, { prompt: 'x', path: 'o' }, () => ({ image: () => ({ images: [picture()], cost }) }));
  for (const tokens of [null, 5, 'x', [], {}, { input: 1 }, { output: 0 }, { input: 1, output: 2, total: 3 }, { input: -1, output: 2 }, { input: 1.5 }, { input: '1' }, { input: 2 ** 53 }, { input: null, output: 1 }]) {
    await run(`tokens ${JSON.stringify(tokens)}`, { prompt: 'x', path: 'o' }, () => ({ image: () => ({ images: [picture()], tokens }) }));
  }

  for (const side of sides) {
    const failure = new Error('sentinel');
    const refuse = options => assert.rejects(action(side, [], options)({ prompt: 'x', path: '/x' }, {}), error => error === failure);
    await refuse({ getClient: async () => { throw failure; } });
    await refuse({ fsPromises: { ...fs, mkdir: async () => { throw failure; } } });
    await refuse({ fsPromises: { ...fs, mkdir: async () => {}, writeFile: async () => { throw failure; } } });
    const stopped = new AbortController();
    const reason = new Error('stopped by the user');
    let seen;
    await assert.rejects(action(side, [], { image(request, { signal }) { stopped.abort(reason); seen = signal; throw failure; } })({ prompt: 'x' }, { signal: stopped.signal }), error => error === failure);
    assert.equal(seen.reason, reason);
    const waiting = new AbortController();
    await assert.rejects(action(side, [], { catalogRetryDelaysMs: [60_000], image() { setTimeout(() => waiting.abort(reason), 5); throw tagged('ModelNotFoundError', 'cold'); } })({ prompt: 'x' }, { signal: waiting.signal }),
      error => error.name === 'AbortError' && error.cause === reason);
  }
  const timeout = AbortSignal.timeout;
  const alive = setInterval(() => {}, 1000);
  try {
    for (const external of [undefined, new AbortController().signal]) {
      await run('deadline', { prompt: 'x' }, log => {
        AbortSignal.timeout = ms => { log.push(ms); return timeout.call(AbortSignal, 5); };
        return { image: (request, { signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); }) };
      }, () => ({ signal: external }));
    }
  } finally {
    AbortSignal.timeout = timeout;
    clearInterval(alive);
  }

  const pictures = list => JSON.stringify({ ok: true, data: { images: list } });
  for (const text of [pictures([{ path: ' a ' }, {}, null, 'b', { path: 5 }, { path: ' ' }, { path: 'c' }]), pictures('abc'), pictures({ length: 1 }), '', 'no', 'null', '5', '"s"', '[]', '{"ok":true}', '{"ok":true,"data":null}',
    '{"ok":true,"data":"x"}', '{"ok":1,"data":{"images":[{"path":"a"}]}}', undefined, null]) await same(`paths ${text}`, side => side.images.generatedImagePaths(text));
  await same('exports', side => [side.images.GENERATED_IMAGE_DIRECTORY, Object.keys(side.images).sort(), side.images.createImageGenerationAction.length]);
}

try { for (const run of [fileOpen, screenshots, images]) await run(); }
finally { await fs.rm(root, { recursive: true, force: true }); }
console.log(`${compared} cases match`);
