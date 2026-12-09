import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { z } from 'zod';
import { assignInjectedEnv } from '@openchamber/web/server/lib/injected-env.js';
import { readMaduoduoBuildProfileId } from './maduoduo-build-profile.mjs';

export const DEFAULT_DESKTOP_PORT = 57123;
export const LOOPBACK_BIND_HOST = '127.0.0.1';
const LAN_BIND_HOST = '0.0.0.0';

export const pickUnusedPort = (host = LOOPBACK_BIND_HOST) => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.listen(0, host, () => {
    const port = server.address()?.port ?? 0;
    server.close(() => resolve(port));
  });
  server.on('error', reject);
});

export const isPortFree = (port, host = LOOPBACK_BIND_HOST) => {
  if (!Number.isFinite(port) || port <= 0) return Promise.resolve(false);
  return new Promise((resolve) => {
    const test = net.createServer();
    const done = (value) => {
      try { test.close(); } catch {}
      resolve(value);
    };
    test.once('error', () => done(false));
    test.listen(port, host, () => done(true));
  });
};

export const chooseLocalServerPort = async (storedPort, bindHost) => {
  for (const candidate of [storedPort, DEFAULT_DESKTOP_PORT]) {
    if (Number.isFinite(candidate) && candidate > 0 && await isPortFree(candidate, bindHost)) return candidate;
  }
  return pickUnusedPort(bindHost);
};

const localServerSettingsSchema = z.object({
  desktopLanAccessEnabled: z.boolean().optional().catch(undefined),
  desktopUiPassword: z.string().optional().catch(undefined),
  desktopLocalPort: z.number().optional().catch(undefined),
});

export const resolveLocalServerConfig = (rawSettings, { isNetworkAccessBlocked }) => {
  const settings = localServerSettingsSchema.parse(rawSettings);
  const lanAccessEnabled = settings.desktopLanAccessEnabled === true;
  const uiPassword = settings.desktopUiPassword?.trim() ?? '';
  const lanBlockedReason = !lanAccessEnabled ? null
    : isNetworkAccessBlocked() ? 'enterprise-mode'
      : !uiPassword ? 'missing-password' : null;
  const lanActive = lanAccessEnabled && !lanBlockedReason;
  return {
    storedPort: Number.isFinite(settings.desktopLocalPort) ? settings.desktopLocalPort : null,
    bindHost: lanActive ? LAN_BIND_HOST : LOOPBACK_BIND_HOST,
    uiPassword: uiPassword || null,
    lanActive,
    lanBlockedReason,
  };
};

export const lanBlockedWarning = (reason) => (
  reason === 'enterprise-mode' ? '[desktop] LAN access is turned off by enterprise mode; starting on loopback only.'
    : reason === 'missing-password' ? '[desktop] LAN access was requested without a desktop UI password; starting on loopback only.'
      : null
);

export const applyLocalServerEnv = (env, config, { distDir, registryId, opencodeCwd, isPackaged = true }) => {
  if (!config.lanBlockedReason) delete env.OPENCHAMBER_DESKTOP_LAN_ACCESS_BLOCKED_REASON;
  if (!config.uiPassword) delete env.OPENCHAMBER_UI_PASSWORD;
  const buildProfileId = readMaduoduoBuildProfileId({ webDistDir: distDir, isPackaged });
  const licensorClientPath = isPackaged && (buildProfileId === 'customer' || buildProfileId === 'channel') && process.resourcesPath
    ? path.join(process.resourcesPath, 'maduoduo-runtime', process.platform === 'win32' ? 'licensor-client.exe' : 'licensor-client')
    : '';
  assignInjectedEnv(env, {
    OPENCHAMBER_HOST: config.bindHost,
    OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE: config.lanActive ? 'true' : 'false',
    OPENCHAMBER_DESKTOP_LAN_ACCESS_BLOCKED_REASON: config.lanBlockedReason ?? undefined,
    OPENCHAMBER_DIST_DIR: distDir,
    OPENCHAMBER_RUNTIME: 'desktop',
    OPENCHAMBER_DESKTOP_REGISTRY_ID: registryId,
    OPENCHAMBER_OPENCODE_CWD: opencodeCwd,
    OPENCHAMBER_DESKTOP_NOTIFY: 'true',
    OPENCHAMBER_UI_PASSWORD: config.uiPassword ?? undefined,
    OPENCHAMBER_SKIP_API_COMPRESSION: env.OPENCHAMBER_SKIP_API_COMPRESSION || 'true',
    MADUODUO_BUILD_PROFILE: buildProfileId,
    MADUODUO_LICENSOR_CLIENT: licensorClientPath && fs.existsSync(licensorClientPath) ? licensorClientPath : undefined,
    NO_PROXY: env.NO_PROXY || 'localhost,127.0.0.1',
    no_proxy: env.no_proxy || 'localhost,127.0.0.1',
  });
};
