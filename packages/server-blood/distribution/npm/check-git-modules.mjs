import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/submodule-discovery.js')));
const sha = 'ab'.repeat(20);
const name = 'lib/гілка';
const link = `160000 commit ${sha}\t${name}\0`;
const config = `submodule.A.path\n${name}\0submodule.A.url\n../other.git\0submodule.A.UPDATE\nMerge\0`;
const input = { gitmodulesConfig: Buffer.from(config), gitlinks: link };
const stream = api.createGitlinksStream();
for (const byte of Buffer.from(`100644 blob ${sha}\tx\0${link}`)) stream.write(Buffer.from([byte]));
assert.equal(stream.complete(), link);
const manifest = api.parseSubmoduleManifest(input);
assert.ok([manifest, manifest.modules, manifest.modules[0], api.SUBMODULE_DISCOVERY_LIMITS, stream].every(Object.isFrozen));
assert.equal(manifest.modules[0].update, 'merge');
const trace = [manifest, api.parseSubmoduleManifest({ gitmodulesConfig: config.replace('../other.git', 'https://example.invalid/repo.git'),
  gitlinks: `160000 ${sha.toUpperCase()} 0\t${name}\0` })];
for (const [changes, limits] of [
  [{ gitmodulesConfig: config + config }], [{ gitlinks: link + link }], [{ gitmodulesConfig: config.replace('Merge', '!run') }],
  [{ gitlinks: link.replace(name, 'a/.Git/config') }], [{ gitlinks: link.slice(0, -1) }], [{ gitlinks: 'bad\0' }],
  [{ gitmodulesConfig: Buffer.from([255]) }], [{ gitmodulesConfig: config.replace('../other.git', 'file:///local') }],
  [{ gitmodulesConfig: '' }], [{ recursionDepth: 9 }], [{}, { maxPublicRecords: 0 }], [{}, { maxPathDepth: 1 }],
]) {
  assert.throws(() => api.parseSubmoduleManifest({ ...input, ...changes }, limits), error => {
    trace.push([error.code, error.message, error.submodulePath]);
    return !!error.code;
  });
}
stream.write(Buffer.from('unfinished'));
assert.throws(() => stream.complete(), { status: 409, code: 'INVALID_REQUEST' });
console.log(JSON.stringify(trace));
