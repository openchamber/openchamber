import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REGISTRY = 'https://registry.npmjs.org';
const LOOKUP_MS = 15_000;
const DOWNLOAD_MS = 10 * 60_000;

export const serverCommand = (root, platform = process.platform) => (
  path.join(root, 'bin', platform === 'win32' ? 'openchamber.exe' : 'openchamber'));

const usable = (root, platform) => Boolean(root) && existsSync(serverCommand(root, platform)) && existsSync(path.join(root, 'dist/index.html'));

export function installedAppServers({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  switch (platform) {
    case 'darwin':
      return ['/Applications', path.join(home, 'Applications')]
        .map(folder => path.join(folder, 'OpenChamber.app/Contents/Resources/openchamber-native'));
    case 'win32':
      return [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs/OpenChamber'), env.ProgramFiles && path.join(env.ProgramFiles, 'OpenChamber')]
        .filter(Boolean).map(folder => path.join(folder, 'resources/openchamber-native'));
    default:
      return ['/opt/OpenChamber/resources/openchamber-native'];
  }
}

/** The checkout's own version when it is published, otherwise the newest published one. */
export function pickVersion(manifest, wanted) {
  const versions = manifest.versions ?? {};
  if (versions[wanted]) return versions[wanted];
  const published = Object.keys(versions).filter(version => manifest.time?.[version]);
  published.sort((a, b) => Date.parse(manifest.time[a]) - Date.parse(manifest.time[b]));
  return versions[published.at(-1)];
}

async function download({ name, wanted, cache, fetch, log, platform }) {
  const response = await fetch(`${REGISTRY}/${name.replace('/', '%2f')}`, { signal: AbortSignal.timeout(LOOKUP_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`npm answered ${response.status}`);
  const found = pickVersion(await response.json(), wanted);
  if (!found) return null;
  const target = path.join(cache, `${name.split('/')[1]}-${found.version}`);
  if (usable(target, platform)) return target;
  log(`Downloading the server ${name}@${found.version}`);
  const archive = await fetch(found.dist.tarball, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
  if (!archive.ok) throw new Error(`npm answered ${archive.status}`);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  if (found.dist.integrity !== integrity) throw new Error(`${name}@${found.version} does not match its checksum on npm`);
  const staging = path.join(cache, `.${randomUUID()}`);
  // The server refuses to run from a folder others can change.
  mkdirSync(staging, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(path.join(staging, 'package.tgz'), bytes);
    execFileSync('tar', ['-xzf', 'package.tgz'], { cwd: staging, stdio: ['ignore', 'ignore', 'inherit'] });
    if (!usable(path.join(staging, 'package'), platform)) throw new Error(`${name}@${found.version} has no server in it`);
    rmSync(target, { recursive: true, force: true });
    renameSync(path.join(staging, 'package'), target);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return target;
}

/**
 * The prebuilt server for `bun run dev`: the one named in OPENCHAMBER_HMR_BLOOD,
 * the published one for this computer, or the one inside the installed app.
 */
export async function findServerPackage({
  checkout, env = process.env, platform = process.platform, arch = process.arch, home = os.homedir(),
  fetch = globalThis.fetch, log = text => console.log(`[dev] ${text}`), apps = installedAppServers({ platform, env, home }),
}) {
  const given = env.OPENCHAMBER_HMR_BLOOD;
  if (given) {
    if (!usable(given, platform)) throw new Error(`OPENCHAMBER_HMR_BLOOD: there is no OpenChamber server in ${given}. Name the folder that holds bin and dist.`);
    return realpathSync(given);
  }
  const name = `@openchamber/web-${platform}-${arch}`;
  const cache = path.join(env.XDG_CACHE_HOME || path.join(home, '.cache'), 'openchamber/dev-server');
  const wanted = JSON.parse(readFileSync(path.join(checkout, 'package.json'), 'utf8')).version;
  const exact = path.join(cache, `${name.split('/')[1]}-${wanted}`);
  if (usable(exact, platform)) return exact;
  let reason = `${name} is not published on npm yet`;
  try {
    const found = await download({ name, wanted, cache, fetch, log, platform });
    if (found) return found;
  } catch (error) {
    reason = `${name} could not be downloaded: ${error.message}`;
  }
  const app = apps.find(root => usable(root, platform));
  if (app) {
    log(`${reason}. Using the server of the installed app: ${app}`);
    return realpathSync(app);
  }
  // The app's resources folder is there, the server inside it is not.
  const old = apps.find(root => existsSync(path.dirname(root)));
  throw new Error([
    `No OpenChamber server for this computer: ${reason}, and ${old ? `the installed OpenChamber app is too old to have one: ${path.dirname(old)}` : 'no installed OpenChamber app has one'}.`,
    'Do one of these and run the command again:',
    old ? '  update the OpenChamber app to a newer build, one that runs on the Blood server' : '  install an OpenChamber app build that runs on the Blood server',
    '  set OPENCHAMBER_HMR_BLOOD to the folder of an unpacked server package, the one with bin and dist in it',
  ].join('\n'));
}
