import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(path.resolve(process.argv[2], `lib/appearance/${name}.js`)));
const { stripImageMetadata: clean } = await load('image-metadata');
const { createThemePackages } = await load('theme-package');
const hex = data => Buffer.from(data, 'hex');
const secret = Buffer.from('private!');
const rotation = hex('4d4d002a00000008000101120003000000010006000000000000');
const exif = Buffer.concat([rotation, secret]);
const jpeg = Buffer.concat([hex('ffd8ffe1002a457869660000'), exif, hex('ffda000211ff0022ffd133ffd9'), secret]);
const png = Buffer.concat([hex('89504e470d0a1a0a0000000049484452000000000000002265584966'), exif,
  hex('000000000000000049454e4400000000')]);
const webp = Buffer.concat([hex('52494646380000005745425056503858020000000c004558494622000000'), exif]);
for (const image of [jpeg, png, webp]) {
  const saved = Buffer.from(image);
  const source = Buffer.concat([secret, image, secret]).subarray(secret.length, -secret.length);
  const result = clean(source);
  assert.equal(Buffer.isBuffer(result), false);
  assert.equal(result.buffer.byteLength, result.length);
  assert.equal(Buffer.from(result).includes(secret), false);
  assert.ok(Buffer.from(result).includes(rotation));
  assert.deepEqual(source, saved);
  assert.equal(clean(result), result);
  if (image === webp) assert.equal(result[20], 8);
}
assert.throws(() => clean(hex('ffd8ff')), /Unreadable JPEG/);
assert.throws(() => clean(png.subarray(0, 16)), /Unreadable PNG/);
assert.throws(() => clean(webp.subarray(0, 18)), /Unreadable WebP/);
assert.throws(() => clean(secret), /Unknown picture type/);
const font = Buffer.from('wOF2font');
const pkg = createThemePackages({
  path, themesDir: process.cwd(), listThemes: async () => [
    { metadata: { id: 'sky' }, background: { image: 'sky.jpg' }, fontFiles: { ui: 'text.woff2' } },
  ], readAsset: async name => ({ bytes: name === 'sky.jpg' ? jpeg : font }),
});
const { bytes } = await pkg.exportPackage('sky');
assert.equal(bytes.includes(secret), false);
assert.ok(bytes.includes(font) && bytes.includes(rotation));
const api = `https://api.openchamber.dev/v1/gallery/themes/${'a'.repeat(36)}/install.octheme`;
for (const url of [api, api.replace('install', 'download'), 'https://openchamber.dev/theme']) {
  assert.deepEqual(await pkg.download(url, async () => new Response(bytes)), bytes);
}
for (const url of [api + '/extra', api.replace('api.', 'other.'), api.replace('dev/', 'dev:8443/'),
  api.replace('api.', 'user:pass@api.'), api.replace('https:', 'http:'), api.replace('aaa', 'bbb7')]) {
  await assert.rejects(pkg.download(url, () => assert.fail()), { code: 'source' });
  let calls = 0;
  await assert.rejects(pkg.download(api, async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: url } });
  }), { code: 'source' });
  assert.equal(calls, 1);
}
console.log('Picture metadata, orientation, byte identity, font preservation and redirect restrictions match');
