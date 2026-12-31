import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { readFileSync } from 'node:fs';

async function exercise(root) {
  const load = name => import(pathToFileURL(path.resolve(root, `lib/${name}.js`)));
  const { createKeyedSerializer } = await load('shared/keyed-serializer');
  const queue = createKeyedSerializer();
  const key = {};
  const rejection = new Error('test');
  const gate = Promise.withResolvers();
  const events = [];
  const first = queue(key, async () => {
    events.push('enter');
    await gate.promise;
    throw rejection;
  });
  const second = queue(key, async () => {
    events.push('next');
    return key;
  });
  await queue({}, async () => events.push('independent'));
  assert.deepEqual(events, ['enter', 'independent']);
  gate.resolve();
  await assert.rejects(first, error => error === rejection);
  assert.equal(await second, key);

  const { subscribeFilePublication, publishFileChange } = await load('shared/file-publication');
  const listener = hint => events.push(hint);
  const off = subscribeFilePublication('a', listener);
  subscribeFilePublication('a', listener);
  publishFileChange('a', true);
  off();
  publishFileChange('a');
  assert.deepEqual(events.slice(2), ['next', { origin: 'user' }]);

  const { createSettingsWriteQueue } = await load('settings/settings-write-queue');
  const writes = [];
  const settings = createSettingsWriteQueue(async () => key, async value => writes.push(value), fn => fn());
  const same = settings.updateSettingsFromDisk(old => old);
  assert.equal(settings.isIdle(), false);
  assert.equal(await same, key);
  await assert.rejects(settings.enqueue(async () => { throw rejection; }), error => error === rejection);
  const changed = {};
  assert.equal(await settings.updateSettingsFromDisk(() => changed), changed);
  assert.equal(writes.length, 1);
  assert.equal(writes[0], changed);
  assert.ok(settings.isIdle());

  const { createExecOutput } = await load('fs/exec-output');
  const bytes = Buffer.from('鳥𐀀');
  const captures = Array.from({ length: 10 }, (_, n) => {
    const stream = createExecOutput(n);
    stream.stdout(bytes.subarray(0, 1));
    stream.stderr(Buffer.from('e'));
    stream.stdout(bytes.subarray(1));
    const result = stream.finish();
    stream.stderr(bytes);
    assert.equal(result, stream.finish());
    return result;
  });
  assert.equal(captures[7].stdout, '鳥');
  assert.equal(captures[8].stdout, '鳥𐀀');

  const { fetchWithRequestTimeout, withoutBodyTimeout } = await load('shared/request-timeout');
  const init = { headers: { accept: 'text/plain' } };
  const returned = Promise.resolve(key);
  assert.equal(fetchWithRequestTimeout((_, options) => {
    assert.equal(options, init);
    return returned;
  }, 'test', init, undefined), returned);
  const server = createServer((_, response) => {
    response.write('first');
    setImmediate(() => response.end('second'));
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/`;
    for (const response of [await fetchWithRequestTimeout(fetch, url, init, 2500), await fetch(url, withoutBodyTimeout(init))]) {
      assert.equal(await response.text(), 'firstsecond');
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }

  const { canonicalDirectoryPath } = await load('fs/canonical-path');
  const { createSettingsFileReplace } = await load('settings/settings-file-replace');
  const { isMissingFileError } = await load('shared/file-errors');
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'other-check-'));
  try {
    const file = path.join(dir, 'saved');
    await fs.symlink(dir, path.join(dir, 'link'));
    assert.equal(await canonicalDirectoryPath(path.join(dir, 'link', 'saved'), fs, path), path.join(await fs.realpath(dir), 'saved'));
    const { replaceFile, flushToDisk } = createSettingsFileReplace(fs);
    await fs.writeFile(`${file}.tmp`, 'value');
    await flushToDisk(`${file}.tmp`);
    await replaceFile(`${file}.tmp`, file);
    assert.equal(await fs.readFile(file, 'utf8'), 'value');
    await assert.rejects(fs.stat(`${file}.tmp`), isMissingFileError);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  const { decodeDirectoryHeader } = await load('shared/directory-header');
  const { openChamberDataDir } = await load('shared/data-dir');
  const { isProcessAlive } = await load('shared/process-alive');
  const { readPersistedLocale } = await load('settings/locale');
  assert.ok(isProcessAlive(process.pid));
  const locales = await Promise.all(['uk', null, undefined].map(locale => readPersistedLocale({
    async readSettingsFromDisk() { assert.ok(this); return { locale }; },
  })));
  const directories = ['%D0%94', 'abc', '%E0%85'].map(name => decodeDirectoryHeader(name, undefined));
  const { resolveByteRange } = await load('fs/byte-range');
  const ranges = [0, 1, 200].flatMap(size => [
    undefined, ['bytes=0-'], 'bytes=0-0', 'Bytes=1-2', 'bytes=10-4', 'bytes=--', 'bytes=20-',
    ' bytes=-3 ', 'bytes=-0', 'bytes=-300', 'bytes=2-9999999999999999999999999999999', 'bytes=1-2,4-5',
  ].map(header => resolveByteRange(header, size)));
  const { stripUiPasswordEnv } = await load('ui-auth/password-env');
  const env = { OpenChamber_UI_PASSWORD_FILE: 'file', OPENCHAMBER_UI_PASSWORD: 'value', PATH: 'other' };
  stripUiPasswordEnv(env);
  assert.deepEqual(env, { PATH: 'other' });
  const { getCuratedSkillsSources } = await load('skills-catalog/curated-sources');
  const sources = getCuratedSkillsSources();
  const again = getCuratedSkillsSources();
  assert.notEqual(sources, again);
  assert.equal(sources[0], again[0]);
  const { isInputHistoryLimit } = await load('settings/input-history-scope');
  const limits = [0, 1, 1.5, '20', 40, 100, 101].map(isInputHistoryLimit);
  const documents = [
    {}, {
      activityRenderMode: ' text ', largeTextPasteBehavior: ' inline-double-paste', imageExportTarget: 'both',
      sttProvider: 'browser', sttLanguage: '鳥'.repeat(65), sttPrompt: ' untrimmed ', sttModel: ' model ',
      fontSize: 91.5, chatFontSize: Infinity, terminalFontSize: -5, editorFontSize: 55, sessionWorkAutoDoneDays: 367,
      selectionQuickReplies: [null, {}, ...Array(7).fill({ icon: 'bug', prompt: 'test', extra: true })],
    }, {
      selectionQuickReplies: [], activityRenderMode: 'text', chatRenderMode: 'sorted', keepEarlierReplies: false,
      sttProvider: 'server', sttLanguage: '𐀀'.repeat(33), dictationAutoSend: true,
      sessionWorkEnabled: true, sessionDoneHintEnabled: false, sessionWorkAutoDoneDays: 12,
    },
  ];
  const settingsResults = {};
  for (const suffix of ['chat-activity', 'chat-enums', 'dictation', 'selection-quick-replies', 'session-work', 'typography']) {
    const methods = await load(`settings/settings-${suffix}`);
    for (const [name, method] of Object.entries(methods)) {
      settingsResults[name] = documents.map(input => {
        const output = { untouched: true };
        return [method(input, output), output];
      });
    }
  }
  const { parseSkillRepoSource } = await load('skills-catalog/source');
  const repos = [null, undefined, '', 'a/b', 'a/b.git/foo#main', 'git@github.com:x/y.GIT',
    'https://gitlab.com/group/sub/repo.git#changes/123', 'a/b#bad..ref', 'https://foo',
    'git@unknown', 'a/.git', 'a/b/', 'a /b', 'a/b#', 'a/b/тест', 'https://a/b/c.git.git',
  ].flatMap(source => [parseSkillRepoSource(source), parseSkillRepoSource(source, { subpath: 'α' })]);
  const { parseFileNameQuery } = await load('fs/relative-path-query');
  const queries = ['../foo', 'a:b', 'a/./b', 'a//b', 'a/*', 'x', '鳥', '😀'.repeat(128), ''].map(parseFileNameQuery);
  const notifications = await load('settings/notification-defaults');
  assert.ok(notifications.hasOnlyDefaultNotificationTemplates(notifications.EMPTY_NOTIFICATION_TEMPLATES));
  assert.equal(notifications.hasOnlyDefaultNotificationTemplates({ bad: {} }), false);
  const preferences = await load('settings/settings-files');
  const old = { themeId: 'color', savePastedImagesAsFiles: true, unknown: 'field' };
  const seed = preferences.seedPreferencesFrom(old, 42);
  const preserved = preferences.buildPreferencesFields(seed, { themeId: 'other' }, 43, { surface: 'mobile', changedKeys: [] });
  assert.equal(preserved.themeId, seed.themeId);
  const updated = preferences.buildPreferencesFields(seed, { themeId: 'other' }, 44, { surface: 'mobile', changedKeys: ['themeId'] });
  const sameValue = preferences.buildPreferencesFields(updated, { themeId: 'other' }, 45, { surface: 'mobile' });
  assert.equal(sameValue.themeId.surfaces.mobile, updated.themeId.surfaces.mobile);
  const raw = preferences.serializePreferencesDocument(updated);
  const prefs = {
    seed, preserved, updated, raw, mobile: preferences.flattenPreferences(updated, 'mobile'),
    previous: preferences.legacySettingsDocumentOf(old, seed),
    instance: preferences.instancePartOf(old), profile: preferences.profilePartOf(old),
    validations: [raw, '\uFEFF' + raw, '{', '[]', '{"version":1,"fields":{"a":false}}',
      '{"version":1,"fields":{"b":{"surfaces":{"unknown":{}}}}}',
    ].map(preferences.parsePreferencesDocument),
    keys: ['themeId', 'unknown', '__proto__'].map(preferences.isNotifiableSettingsKey),
    merged: preferences.readMergedSettingsSync({ fs: {
      readFileSync(filename) { return filename.endsWith('preferences.json') ? raw : JSON.stringify(old); },
    }, path, settingsFilePath: '/settings.json' }),
    surface: preferences.settingsSurfaceOf({ query: { surface: [] }, get() { assert.ok(this); return ' vscode '; } }),
    temporary: preferences.parseSettingsTempFile('settings.json.tmp-123-12345678-00000000-0000-4000-8000-000000000000'),
  };
  const web = await load('web-package-paths');
  assert.equal(web.getWebPackagePaths(), web.webPackagePaths);
  assert.ok(Object.isFrozen(web.webPackagePaths));
  const pkg = await load('package-manager');
  const manifest = JSON.parse(readFileSync(web.webPackagePaths.packageJson, 'utf8'));
  assert.equal(pkg.getCurrentVersion(), manifest.version || 'unknown');
  const { getBearerTokenFromRequest } = await load('ui-auth/bearer-token');
  assert.equal(getBearerTokenFromRequest({ headers: { authorization: ['bEaRer  sample '] } }), 'sample');
  const { assertMayStart } = await load('scheduled-tasks/start-guard');
  await assert.rejects(assertMayStart(async () => false), /refused/);
  const { readServerIdentity } = await load('server-frame/server-identity');
  assert.deepEqual(await readServerIdentity(async () => ' id '), { serverId: 'id' });
  const { createNoticePacer } = await load('upstreams/notice-pacer');
  const calls = [];
  const pacer = createNoticePacer(key => calls.push(key));
  pacer.note('a');
  pacer.note('a');
  pacer.note('b');
  pacer.close();
  assert.deepEqual(calls, ['a', 'b']);
  const { isOverviewFeatureAvailable } = await load('overview/feature-flag');
  const { sanitizeOutboundProxySettings } = await load('settings/settings-outbound-proxy');
  const proxy = {};
  sanitizeOutboundProxySettings({ outboundProxyUrl: ' http://localhost:9000 ' }, proxy);
  return { captures, locales, directories, data: openChamberDataDir(), events, ranges, sources, limits, settingsResults,
    repos, queries, prefs, switches: notifications.DEFAULT_NOTIFICATION_SWITCHES, overview: isOverviewFeatureAvailable(), proxy };
}

const [reference, candidate] = process.argv.slice(2);
assert.deepEqual(await exercise(candidate), await exercise(reference));
console.log('Node callbacks, streams, settings and file handles match');
