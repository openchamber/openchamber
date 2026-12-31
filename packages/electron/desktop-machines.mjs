import path from 'node:path';

import { z } from 'zod';

import { createDesktopWindows, readDesktopWindowsSync } from '../host-shared/lib/nodes/windows.js';

import { buildStoredHostEntry } from './desktop-hosts-storage.mjs';

const HEALTH_TIMEOUT_MS = 3_000;
const healthSchema = z.object({ serverId: z.string() });

const withIdentity = (entry, built) => {
  if (!built) return null;
  if (typeof entry?.nodeId === 'string' && entry.nodeId) built.nodeId = entry.nodeId;
  if (typeof entry?.serverId === 'string' && entry.serverId) built.serverId = entry.serverId;
  return built;
};

const serverIdAt = async (url) => {
  try {
    const answer = await fetch(new URL('/health', url), { redirect: 'error', signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    return answer.ok ? healthSchema.parse(await answer.json()).serverId : '';
  } catch {
    return '';
  }
};

const storedHosts = (entries) => (Array.isArray(entries) ? entries : []).map((entry) => withIdentity(entry, buildStoredHostEntry(entry))).filter(Boolean);

const machinesDirectory = (settingsFilePath) => path.join(path.dirname(settingsFilePath), 'nodes');

export const desktopHostChoices = (config, sshManager, localOrigin, remoteMachinesBlocked) => ({
  ...config,
  hosts: config.hosts.map((host) => sshManager.isForwardedApiUrl(host.apiUrl || host.url, host.id)
    ? { ...host, sshForwarded: true }
    : host),
  localOrigin,
  remoteMachinesBlocked,
});

export const createDesktopMachines = ({ settingsFilePath, sanitizeSshInstance, onWindowsChanged = () => {}, onMachinesRemoved = () => {}, log = console }) => {
  const directory = machinesDirectory(settingsFilePath);
  const windows = createDesktopWindows({ directory });
  const read = () => {
    try {
      return readDesktopWindowsSync(directory);
    } catch (error) {
      log.warn?.(`[machines] the saved machines could not be read: ${error instanceof Error ? error.message : String(error)}`);
      return { hosts: [], sshInstances: [] };
    }
  };

  const importFromSettings = async (root) => {
    const hosts = storedHosts(root?.desktopHosts);
    const sshInstances = (Array.isArray(root?.desktopSshInstances) ? root.desktopSshInstances : []).flatMap((instance) => {
      try {
        return [sanitizeSshInstance(instance)];
      } catch {
        return [];
      }
    });
    if (hosts.length === 0 && sshInstances.length === 0) return;
    await windows.importDesktopSettings({ hosts, sshInstances });
    onWindowsChanged();
  };

  const changed = (write) => async (...args) => {
    const removed = await write(...args);
    if (Array.isArray(removed) && removed.length > 0) onMachinesRemoved(removed);
    onWindowsChanged();
  };

  return {
    readHosts: () => storedHosts(read().hosts),
    readWindowChoices: () => {
      const { hosts, unpairedWindows = [] } = read();
      return { hosts: storedHosts(hosts), unpairedWindows };
    },
    attachWindow: changed((entry) => {
      const host = withIdentity(entry, buildStoredHostEntry(entry));
      if (!host || (entry.relay && !host.relay)) throw new Error('Invalid desktop connection');
      return windows.attachWindow(host);
    }),
    writeHosts: changed((hosts) => windows.writeHosts(storedHosts(hosts))),
    importFromSettings,
    sshStore: {
      readInstances: () => read().sshInstances,
      serverIdOf: (id) => readDesktopWindowsSync(directory).hosts.find((host) => host.id === id)?.serverId ?? '',
      setInstances: changed((instances) => windows.setSshInstances(instances)),
      updateHostRuntime: changed(async (id, label, url, clientToken, serverId) => (
        windows.updateSshHostRuntime(id, label, url, clientToken, (typeof serverId === 'string' ? serverId.trim() : '') || await serverIdAt(url))
      )),
      persistLocalPort: (id, port) => windows.persistSshLocalPort(id, port),
    },
  };
};
