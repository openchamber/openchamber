import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { isDiskPathRemoteUrl } from '../source-control/url-redaction.js';

type Factory = typeof import('../../../contracts/lib/git/remote-provisioning.js').createRemoteProvisioning;
type API = ReturnType<Factory>;
export const createRemoteProvisioning: Factory = ({ runGitCommand: run, runGitCommandOrThrow: checked }) => {
  const serialize = createKeyedSerializer();
  const withRemoteProvisioningQueue: API['withRemoteProvisioningQueue'] = (cwd, name, task) =>
    serialize(`${resolve(cwd)}::${name}`, task);
  const captureRemoteUrl: API['captureRemoteUrl'] = async (cwd, name) => {
    const result = await run(cwd, ['remote', 'get-url', name]);
    return { exists: result.success, url: result.success ? String(result.stdout || '').trim() : '' };
  };
  const isSameRemoteUrl: API['isSameRemoteUrl'] = async (cwd, effective, url) => {
    if (url === effective) return true;
    const id = `openchamber-url-probe-${randomUUID()}`;
    const probe = await run(cwd, ['-c', `remote.${id}.url=${url}`, 'ls-remote', '--get-url', id]);
    return probe.success && String(probe.stdout || '').trim() === effective;
  };
  const ensureRemoteWithUrlUnlocked: API['ensureRemoteWithUrlUnlocked'] = async (cwd, remote, endpoint) => {
    const name = String(remote || '').trim();
    const url = String(endpoint || '').trim();
    if (!name || !url) return;
    const current = await run(cwd, ['remote', 'get-url', '--', name]);
    if (!current.success) {
      await checked(cwd, ['remote', 'add', '--', name, url], 'Failed to add git remote');
    } else if (!await isSameRemoteUrl(cwd, String(current.stdout || '').trim(), url)) {
      throw Object.assign(new Error(`Remote ${name} already exists with a different endpoint`),
        { code: 'CONTRIBUTOR_REMOTE_COLLISION', status: 409, remoteName: name });
    }
  };
  return {
    async networkRemoteName(cwd, name) {
      if (!name) return name;
      for (const flags of [[], ['--push']]) {
        const remote = await run(cwd, ['remote', 'get-url', ...flags, name]);
        if (remote.success && isDiskPathRemoteUrl(remote.stdout.trim())) return '';
      }
      return name;
    },
    withRemoteProvisioningQueue, isSameRemoteUrl, ensureRemoteWithUrlUnlocked,
    ensureRemoteWithUrl: (cwd, name, url) =>
      withRemoteProvisioningQueue(cwd, name, () => ensureRemoteWithUrlUnlocked(cwd, name, url)),
    captureRemoteUrl,
    async restoreProvisionedRemote(cwd, name, url, previous) {
      const current = await captureRemoteUrl(cwd, name);
      if (!current.exists && !previous.exists) return;
      if (!current.exists || !await isSameRemoteUrl(cwd, current.url, url)) {
        throw new Error(`Remote ${name} changed during worktree creation`);
      }
      if (!previous.exists) await checked(cwd, ['remote', 'remove', '--', name], 'Failed to remove provisioned git remote');
    },
  };
};
