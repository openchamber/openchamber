import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const assets = await load('html-tokens');
  const { enterpriseBlockedCapabilities } = await load('enterprise');
  const raw = `<img src='a?x=5'><script src="../😀.js"></script><link href="//c"><img src="p?oc_url_token=old">`;
  const injected = assets.injectGuestAssetTokens(raw, 'a &b');
  assert.equal(assets.injectGuestAssetTokens(injected, 'next'), injected);
  const paths = ['../page.js#id', '../../outside', './/dir/../x?q', 'a\\b', 'x\0'].map(href =>
    assets.resolveGuestHtmlRelativePath('dir/index.html', href));
  const policy = { enterpriseMode: true, allowedExtensions: ['https://git.example.org/team/'] };
  const blocked = gitUrl => enterpriseBlockedCapabilities({ capabilities: ['service', 'prompt', 'network'] },
    { source: 'git', gitUrl }, policy);
  const allowed = blocked('git@git.example.org:team/repo.git#ref');
  const denied = blocked('https://git.example.org/team2/repo.git');
  assert.deepEqual(allowed, []);
  assert.equal(denied.length, 2);
  return { paths, injected, allowed, denied, assets: assets.listRelativeGuestAssetHrefs(raw),
    scripts: assets.listRelativeGuestScriptHrefs(raw), token: assets.parseGuestUrlToken(['one', 'two']) };
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)),
  await exercise(path => resolve(reference, path)));
console.log('Relative assets, query tokens and exact repository prefix policy match');
