import os from 'node:os';
import { providerAccount, sameAuthority, type Auxiliary } from './git-network-audit.js';
import { failureOf, needed, stale, type Transport } from './git-network-transport.js';
import type { Files } from './git-network-files.js';
import type { Processes } from './git-network-process.js';
import { GIT_CREDENTIAL_NONCE_ENV } from './lib/git/credential-broker.js';
import { normalizeGitRemoteEndpoint } from './lib/git/credential-resolver.js';
import { managedEnvironment } from './lib/git/managed-transport.js';
import { scanLfsPublication } from './lib/git/lfs-publication-scan.js';
import { resolveLfsPushConfig, LFS_DISCOVERY_LIMITS } from './lib/git/lfs-discovery.js';
import { awaitPhase, awaitMutation, operationError, phaseError } from './lib/git/network-phase.js';
import { fingerprintRemoteUrl } from './lib/source-control/url-redaction.js';
import type { ExecutionControls, ExistingPlan, NetworkOperationsOptions, LeasedTransportContext, TransportPlan } from './lib/git/network-execution-contracts.js';
const messages = new Map([
  ['GIT_LFS_CLIENT_MISSING', 'Install git-lfs and retry this push; LFS objects must be uploaded before publishing Git refs'],
  ['AUTHENTICATION_REQUIRED', 'Grant the exact HTTPS LFS upload endpoint a stored credential, then retry this push'],
  ['INVALID_REQUEST', 'LFS publication discovery is invalid or incomplete; Git refs were not published'],
  ['CANCELLED', 'LFS upload was cancelled; Git refs were not published'],
  ['TIMEOUT', 'LFS upload timed out; Git refs were not published'],
  ['RUNTIME_UNSUPPORTED', 'This transport does not support repository URL rewrites; Git refs were not published'],
]);
function failed<T>(cause: T, controls: ExecutionControls, deadline: number) {
  const error = failureOf(cause);
  const stopped = phaseError(controls, deadline);
  let code = error.code || 'TRANSPORT_FAILED';
  if (stopped) code = stopped.code;
  else if (error.cancelled || error.timedOut) code = error.cancelled ? 'CANCELLED' : 'TIMEOUT';
  else if (code === 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED') code = 'AUTHENTICATION_REQUIRED';
  else if (code.includes('LFS') && code !== 'GIT_LFS_CLIENT_MISSING') code = 'INVALID_REQUEST';
  else if (!messages.has(code) && !['REMOTE_CHANGED', 'STALE_CONFIG', 'UNKNOWN'].includes(code)) code = 'TRANSPORT_FAILED';
  return operationError(code, messages.get(code) ?? 'LFS upload preparation or transfer failed; Git refs were not published', 409,
    { cancelled: code === 'CANCELLED', timedOut: code === 'TIMEOUT' });
}
const grant = () => operationError('AUTHENTICATION_REQUIRED', needed(messages.get('AUTHENTICATION_REQUIRED')), 409);
const missing = () => operationError('GIT_LFS_CLIENT_MISSING', 'Git LFS client is unavailable', 409);
const configSize = { maxOutputBytes: LFS_DISCOVERY_LIMITS.maxConfigBytes };
export function lfsPublication({ auditStore, runtimeIdentity, inheritedEnv = process.env }: NetworkOperationsOptions,
  { run, command }: Processes, { io, paths }: Files, access: Transport, auxiliary: Auxiliary) {
  const { localGit, platform } = access;
  return async (plan: ExistingPlan, controls: ExecutionControls, deadline: number, list: () => Promise<string>) => {
    if (plan.transportMode !== 'managed' || plan.target.operation !== 'push') return false;
    const operationId = `${plan.operationId}:lfs-upload`;
    const id = `git:${operationId}`;
    const { directory, target } = plan;
    let root: string | undefined;
    let lease: LeasedTransportContext | undefined;
    let audited = false;
    let uploaded = false;
    let failure: (Error & { code: string }) | undefined;
    try {
      const pointers = await scanLfsPublication(needed(plan.sourceSha), (args, input, maxOutputBytes) =>
        localGit(directory, args, controls, deadline, { input, maxOutputBytes, rawOutput: true }), list);
      if (!pointers.length) return false;
      const gitRemoteUrl = needed(plan.rawEndpoint);
      await access.transferConfig(plan, normalizeGitRemoteEndpoint(gitRemoteUrl).protocol, controls, deadline);
      const ref = `${plan.sourceSha}:.lfsconfig`;
      const object = await localGit(directory, ['cat-file', '--batch-check'], controls, deadline, { input: Buffer.from(`${ref}\n`) });
      let lfsConfigOutput = '';
      if (object !== `${ref} missing\n`) {
        if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})? blob [0-9]+\n$/.test(object)) throw operationError('INVALID_REQUEST', 'Committed LFS configuration is unavailable', 409);
        lfsConfigOutput = await localGit(directory, ['config', '--blob', ref, '--null', '--list'], controls, deadline, configSize);
      }
      const readConfig = () => localGit(directory, ['config', '--includes', '--null', '--get-regexp', '^(lfs\\.|filter\\.lfs\\.|remote\\..*\\.lfs(push)?url$)'],
        controls, deadline, { ...configSize, allowedCodes: [0, 1] });
      const effectiveConfigOutput = await readConfig();
      const { endpoint, storagePath } = resolveLfsPushConfig({ lfsConfigOutput, effectiveConfigOutput, gitRemoteName: target.remote.name, gitRemoteUrl });
      const version = await localGit(directory, ['lfs', 'version'], controls, deadline).catch(cause => {
        if (cause?.timedOut || cause?.cancelled) throw cause;
        throw missing();
      });
      if (!version.startsWith('git-lfs/')) throw missing();
      if (!endpoint) throw grant();
      const url = endpoint.endpoint;
      const { repositoryId, bindingRevision, configRevision } = target;
      const source = { directory, repositoryAuthority: { directory, repositoryId, bindingRevision, configRevision } };
      const read = () => auxiliary.current(source, 'lfs', url, controls, deadline);
      const authority = await read();
      if (authority.endpoint !== url || authority.endpointFingerprint !== fingerprintRemoteUrl(url) || authority.transportMode !== 'managed' || !authority.credentialId) throw grant();
      const common = (await localGit(directory, ['rev-parse', '--path-format=absolute', '--git-common-dir'], controls, deadline)).trim();
      if (!paths.isAbsolute(common) || /[\0\r\n]/.test(common)) throw operationError('INVALID_REQUEST', 'Git LFS storage location is invalid', 409);
      const storage = paths.resolve(common, storagePath ?? 'lfs');
      const cwd = await awaitMutation(() => io.mkdtemp(paths.join(os.tmpdir(), 'openchamber-lfs-upload-')), controls, deadline, dir => { root = dir; });
      const env = managedEnvironment(inheritedEnv, platform);
      for (const name of Object.keys(env)) if (/^(GIT_|LFS_|NETRC$)/.test(name)) delete env[name];
      Object.assign(env, { HOME: cwd, USERPROFILE: cwd, XDG_CONFIG_HOME: cwd, GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: platform === 'win32' ? 'NUL' : '/dev/null', GIT_TERMINAL_PROMPT: '0',
        GIT_ALLOW_PROTOCOL: 'https', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' });
      const init = await run({ cwd, args: ['init', '--bare', '--template=', '.'], env, controls, deadline });
      if (init.code !== 0 || init.cancelled || init.timedOut) throw operationError('TRANSPORT_FAILED', 'LFS upload preparation failed', 500, init);
      const upload: TransportPlan = { operationId, directory: cwd, rawEndpoint: url, transportMode: 'managed',
        credentialId: authority.credentialId, auxiliaryKind: 'lfs', target: { operation: 'clone' } };
      if (auditStore) {
        const claim = await awaitPhase(() => auditStore.plan({ id, initiator: 'user', executorKind: 'openchamber-server-git', runtime: needed(runtimeIdentity),
          repositoryId, providerAccountId: providerAccount(upload), transportReference: { kind: 'managed', credentialId: needed(authority.credentialId) },
          target: { kind: 'git-network', operation: 'push', remotes: [{ role: 'push', name: 'lfs-upload',
            endpointFingerprint: authority.endpointFingerprint, sourceRef: needed(target.sourceRef) }] } }), controls, deadline);
        if (claim.status === 'existing') throw operationError('UNKNOWN', 'LFS upload audit identity is already in use', 409);
        audited = true;
        await awaitPhase(() => auditStore.start(id), controls, deadline);
      }
      lease = await access.transport(upload, { ...controls, updateTransportMetadata: () => undefined }, deadline);
      if (lease.env.OPENCHAMBER_GIT_SSH_KEY) throw grant();
      lease.env = { ...env, [GIT_CREDENTIAL_NONCE_ENV]: lease.env[GIT_CREDENTIAL_NONCE_ENV] };
      if (await readConfig() !== effectiveConfigOutput) throw stale('LFS publication configuration changed');
      await access.revalidate(plan, controls, deadline);
      if (!sameAuthority(authority, await read())) throw operationError('REMOTE_CHANGED', 'LFS upload endpoint grant changed; retry with the current grant', 409);
      const blocked = phaseError(controls, deadline);
      if (blocked) throw blocked;
      const config = [`remote.openchamber-lfs.url=${url}`, `lfs.url=${url}`, `lfs.pushurl=${url}`, `lfs.${url}.access=basic`,
        `lfs.storage=${storage}`, 'lfs.basictransfersonly=true', 'lfs.allowincompletepush=false', 'lfs.locksverify=false'];
      await command(upload, controls, [...config.flatMap(value => ['-c', value]), 'lfs', 'push', '--object-id', 'openchamber-lfs',
        ...pointers.map(pointer => pointer.oid)], lease, deadline);
      uploaded = true;
    } catch (cause) { failure = failed(cause, controls, deadline); }
    finally {
      let cleanup = await access.safeRevoke(lease, operationId);
      if (root) {
        try { await awaitMutation(() => io.rm(needed(root), { recursive: true, force: true }), undefined, Date.now() + 5000); }
        catch { cleanup = true; }
      }
      if (cleanup) failure ??= operationError('UNKNOWN', 'LFS upload cleanup failed; Git refs were not published', 500);
      if (audited && auditStore) {
        try {
          await awaitPhase(() => auditStore.finish(id, { state: failure ? ['CANCELLED', 'TIMEOUT'].includes(failure.code) ? 'cancelled' : 'failed' : 'succeeded',
            errorCode: failure?.code ?? null, steps: uploaded ? ['validated', 'authenticated', 'transferred'] : ['validated'] }), undefined, Date.now() + 5000);
        } catch { failure ??= operationError('UNKNOWN', 'LFS upload audit completion failed; Git refs were not published', 500); }
      }
    }
    if (failure) throw failure;
    return uploaded;
  };
}
