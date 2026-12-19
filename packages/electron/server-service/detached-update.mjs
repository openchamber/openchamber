import { fetchUpdateNotes } from '@openchamber/web/server/lib/changelog/update-notes.js';
import { fetchWithOutboundProxy } from '@openchamber/web/server/lib/outbound-proxy.js';
import { compareVersions } from '@openchamber/web/server/lib/version-order.js';
import { resolveUpdaterChannel } from '../updater-channel.mjs';
import { isCanaryVersion, normalizeUpdateChannel, resolveUpdaterFeed } from '../updater-feed.mjs';

const MANIFEST_TIMEOUT_MS = 10_000;
const MANIFEST_VERSION_RE = /^version:\s*['"]?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)['"]?\s*$/m;
const MANIFEST_DATE_RE = /^releaseDate:\s*['"]?([^'"\s]+)['"]?\s*$/m;

const manifestName = (platform, architecture) => {
  const channel = resolveUpdaterChannel({ platform, architecture }) ?? 'latest';
  if (platform === 'darwin') return `${channel}-mac.yml`;
  if (platform === 'linux') return `${channel}-linux${architecture === 'x64' ? '' : `-${architecture}`}.yml`;
  return `${channel}.yml`;
};

const feedUrl = (feed) => (feed.provider === 'github'
  ? `https://github.com/${feed.owner}/${feed.repo}/releases/latest/download/`
  : feed.url);

const readRelease = async (url) => {
  const response = await fetchWithOutboundProxy(url, { signal: AbortSignal.timeout(MANIFEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const manifest = await response.text();
  const version = MANIFEST_VERSION_RE.exec(manifest)?.[1];
  if (!version) throw new Error('the release manifest has no version');
  return { version, date: MANIFEST_DATE_RE.exec(manifest)?.[1] ?? null };
};

export const checkDetachedDesktopUpdate = async ({
  currentVersion,
  savedChannel,
  platform = process.platform,
  architecture = process.arch,
}) => {
  const channel = normalizeUpdateChannel(savedChannel, currentVersion);
  const manifest = manifestName(platform, architecture);
  const readFrom = (source) => readRelease(new URL(manifest, feedUrl(resolveUpdaterFeed({ channel, source }))).href);
  let release;
  try {
    release = await readFrom('mirror').catch(() => readFrom('github'));
  } catch (error) {
    throw new Error(`Unable to check for updates (${error instanceof Error ? error.message : String(error)})`, { cause: error });
  }
  const order = compareVersions(release.version, currentVersion);
  const available = order > 0 || (order < 0 && channel === 'stable' && isCanaryVersion(currentVersion));
  return {
    available,
    currentVersion,
    version: available ? release.version : null,
    body: available ? await fetchUpdateNotes(currentVersion, release.version, compareVersions) : null,
    date: release.date,
    installBlocked: 'desktop-host',
  };
};
