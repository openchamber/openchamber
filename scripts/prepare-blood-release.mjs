import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkBloodReleasePair, checkBloodUIExport } from './blood-release-pair.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const [target, digest, distribution, ...extra] = process.argv.slice(2);
if (!['desktop', 'android', 'ios'].includes(target) || !/^[a-f0-9]{64}$/.test(digest) || !distribution || extra.length) {
  throw new Error('Usage: node scripts/prepare-blood-release.mjs <desktop|android|ios> <ui-manifest-sha256> <unpacked-blood-distribution>');
}

checkBloodReleasePair(distribution, digest);
checkBloodUIExport(root, digest);

const args = target === 'desktop'
  ? ['packages/electron/scripts/build-web-assets.mjs', '--blood-ui']
  : ['packages/mobile/scripts/prepare-web-assets.mjs', '--blood-ui'];
if (target === 'android') args.push('--sync', 'android');
execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });

if (target === 'ios') {
  // Sync would also update native dependencies through CocoaPods.
  execFileSync('bun', ['run', 'cap', 'copy', 'ios'], {
    cwd: new URL('../packages/mobile/', import.meta.url),
    stdio: 'inherit',
  });
}
