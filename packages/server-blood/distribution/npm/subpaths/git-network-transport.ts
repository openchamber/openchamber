import fs from 'node:fs/promises';
import path from 'node:path';
import { binding } from './native.js';
import { createGitCredentialBroker } from './lib/git/credential-broker.js';
import { gitLfsCredentialEndpointAliases, normalizeGitRemoteEndpoint } from './lib/git/credential-resolver.js';
import { applyManagedSshKey, managedBaseConfigArgs, managedConfigKeysArgs, managedEnvironment, managedHttpsConfigArgs, managedTransferConfig } from './lib/git/managed-transport.js';
import { awaitPhase, operationError, phaseError } from './lib/git/network-phase.js';
import { isChangeReviewRemote } from './lib/git/network-operation-plan.js';
import { isRecord } from './lib/shared/guards.js';
import { SAFE_FILTERS } from './lib/git/lfs-discovery.js';
import type { Completion, ContributorPlan, ExecutionControls, ExistingPlan, LeasedTransportContext, LocalGitOptions, NetworkOperationsOptions,
  TransportContext, TransportPlan } from './lib/git/network-execution-contracts.js';
import type { Processes } from './git-network-process.js';

type Options = NetworkOperationsOptions;
type Source = Awaited<ReturnType<NonNullable<Options['resolveChangeRequestSource']>>>;
type Authority = Awaited<ReturnType<NonNullable<Options['validateGitTransportContext']>>>;
type Failure = { cancelled?: boolean; timedOut?: boolean; code?: string; status?: number; stderr?: string; stdout?: string; message?: string };
export function failureOf<T>(cause: T): Failure { return isRecord(cause) ? cause : {}; }
export const interrupted = (error: Failure) => error.cancelled || error.timedOut || error.code === 'CANCELLED' || error.code === 'TIMEOUT';
export const terminal = (state: string, code: string, message: string): Completion => ({ state, error: { code, message } });
export const stale = (message: string) => operationError('STALE_CONFIG', message, 409);
export const authorityCode = binding<(cause: unknown) => string>('git.authorityFailure');
const same = binding<(plan: ExistingPlan, authority: Authority) => boolean>('git.executionAuthority');
const sameSource = binding<(plan: ContributorPlan, source: Source) => boolean>('git.contributorSource');
export function needed<T>(value: T | undefined): T {
  if (value === undefined) throw new TypeError('Git network operation value is missing');
  return value;
}
export function cancellationResult<T>(plan: Pick<TransportPlan, 'target'>, controls: ExecutionControls, cause: T) {
  if (['push', 'delete-remote-branch'].includes(plan.target.operation) && controls.hasTransferStarted()) {
    return terminal('outcome-unknown', 'OUTCOME_UNKNOWN', 'Push was interrupted after it started; the remote outcome is unknown');
  }
  return failureOf(cause).timedOut ? terminal('cancelled', 'TIMEOUT', 'Git network operation timed out and the process exited') :
    terminal('cancelled', 'CANCELLED', 'Git network operation was cancelled');
}
const existing = (plan: TransportPlan): plan is TransportPlan & ExistingPlan => plan.target.operation !== 'clone';
const contributor = (plan: TransportPlan): plan is TransportPlan & ContributorPlan => plan.target.operation === 'contributor-fetch';
const authError = () => operationError('AUTHENTICATION_REQUIRED', 'Managed Git credential is unavailable', 409);
export type Transport = ReturnType<typeof networkTransport>;
export function networkTransport(options: Options, processIO: Processes) {
  const { validateGitTransportContext, credentialResolver, resolveChangeRequestSource, contributorProvenance, sourceControlProviders,
    fsImpl: io = fs, pathImpl: paths = path, inheritedEnv = process.env, platform = process.platform, trustedDirectoriesConfig } = options;
  const { resolveRef, resolveRemoteFetchMapping, resolveSymbolicRef, run } = processIO;
  const hooks = `core.hooksPath=${platform === 'win32' ? 'NUL' : '/dev/null'}`;
  let broker = options.credentialBroker;
  let starting: Promise<void> | undefined;
  const start = () => {
    broker ??= createGitCredentialBroker();
    starting ??= broker.start().catch(cause => { starting = undefined; throw cause; });
    return starting;
  };
  async function safeRevoke(context: LeasedTransportContext | undefined, id: string) {
    let failed = false;
    try { failed = await context?.revoke() === false; } catch { failed = true; }
    try { broker?.revoke(id); } catch { return failed; }
    return failed;
  }
  async function environment() {
    const env = managedEnvironment(inheritedEnv, platform);
    const trusted = await trustedDirectoriesConfig?.().catch(() => null);
    if (trusted) env.GIT_CONFIG_GLOBAL = trusted;
    return env;
  }
  async function current(plan: ExistingPlan, controls: ExecutionControls, deadline: number): Promise<Authority> {
    const { repositoryId, configRevision, bindingRevision, remote } = plan.target;
    try {
      return await awaitPhase(() => needed(validateGitTransportContext)({ directory: plan.directory, repositoryId, bindingRevision,
        configRevision, remote: remote.name, endpointKind: plan.endpointKind }), controls, deadline);
    } catch (cause) {
      const error = failureOf(cause);
      if (error.cancelled || error.timedOut) throw cause;
      throw operationError(authorityCode(cause), 'Git network operation authority changed', error.status ?? 409);
    }
  }
  async function revalidate(plan: ExistingPlan, controls: ExecutionControls, deadline: number) {
    const { directory, contributorAuthority: fork, target } = plan;
    if (fork) {
      const record = await awaitPhase(() => needed(contributorProvenance).read(directory), controls, deadline);
      if (record.worktreeId !== fork.worktreeId || record.revision !== fork.revision || record.provenance?.kind !== 'contributor-fork') {
        throw stale('Contributor worktree provenance changed');
      }
    }
    const authority = await current(plan, controls, deadline);
    if (!same(plan, authority)) throw operationError('REMOTE_CHANGED', 'Git remote or transport binding changed', 409);
    if (plan.changeReviewRemote && !isChangeReviewRemote(authority, sourceControlProviders)) {
      throw operationError('REMOTE_CHANGED', "The remote is no longer a change host's primary remote", 409);
    }
    if (plan.sourceSha) {
      const sha = await awaitPhase(() => resolveRef(directory, needed(target.sourceRef), { controls, deadline }), controls, deadline);
      if (String(sha).toLowerCase() !== plan.sourceSha) throw stale('Git source ref changed after planning');
    }
    if (target.operation === 'fetch' && target.fetchScope === 'remote') {
      const output = await awaitPhase(() => resolveRemoteFetchMapping(directory, target.remote.name, { controls, deadline }), controls, deadline);
      if (output !== `${plan.fetchRefspec}\0`) throw stale('Remote Fetch mapping changed after planning');
    }
  }
  async function checkHead(plan: Pick<ExistingPlan, 'directory' | 'destinationSha'> & { target: { destinationRef?: string } },
    controls: ExecutionControls, deadline: number) {
    const head = await awaitPhase(() => resolveSymbolicRef(plan.directory, { controls, deadline }), controls, deadline);
    const sha = await awaitPhase(() => resolveRef(plan.directory, needed(plan.target.destinationRef), { controls, deadline }), controls, deadline);
    if (head !== plan.target.destinationRef || String(sha).toLowerCase() !== plan.destinationSha) throw stale('Checked out branch changed after pull planning');
  }
  async function checkSource(plan: ContributorPlan, controls: ExecutionControls, deadline: number) {
    if (!resolveChangeRequestSource) throw operationError('RUNTIME_UNSUPPORTED', 'Contributor source resolution is unavailable', 501);
    const source = await awaitPhase(() => resolveChangeRequestSource(plan.sourceRequest), controls, deadline).catch(cause => {
      const error = failureOf(cause);
      if (error.status === 409 || /STALE|BINDING/.test(String(error.code))) throw stale('Change request source authority changed');
      if (error.code === 'MALFORMED_PROVIDER_RESPONSE') throw operationError('UNKNOWN', 'Change request source response was invalid', 502);
      throw cause;
    });
    if (!sameSource(plan, source)) throw stale('Change request source changed');
  }
  const hasMergeState = options.inspectMergeState ?? (async (directory: string) => {
    let root = paths.join(directory, '.git');
    if (!(await io.stat(root)).isDirectory()) {
      const match = /^gitdir: (.+)\s*$/.exec(await io.readFile(root, 'utf8'));
      if (!match) return false;
      root = paths.resolve(directory, needed(match[1]));
    }
    for (const marker of ['rebase-merge', 'rebase-apply', 'MERGE_HEAD']) {
      try { await io.stat(paths.join(root, marker)); return true; }
      catch (cause) { if (failureOf(cause).code !== 'ENOENT') throw cause; }
    }
    return false;
  });
  const keys = options.enumerateManagedConfigKeys ?? (async (plan, controls, deadline, env) => {
    const cwd = plan.directory ?? paths.dirname(needed(plan.destination));
    const result = await run({ cwd, args: managedConfigKeysArgs(), requireCompleteOutput: true, controls, deadline, env });
    if (result.code !== 0 && result.code !== 1) throw stale('Managed Git transport configuration is unavailable');
    return result.stdout.split(/\r?\n/).filter(Boolean);
  });
  async function transferConfig(plan: TransportPlan, protocol: string, controls: ExecutionControls, deadline: number) {
    return managedTransferConfig(await environment(), protocol, platform,
      source => awaitPhase(() => keys(plan, controls, deadline, source), controls, deadline));
  }
  async function transport(plan: TransportPlan, controls: ExecutionControls, deadline: number): Promise<LeasedTransportContext> {
    if (plan.transportMode === 'system') return { env: { ...inheritedEnv }, configArgs: [], secrets: [], revoke: async () => undefined };
    const anonymous = plan.transportMode === 'anonymous';
    if (anonymous && (plan.credentialId !== undefined || !['fetch', 'pull', 'clone'].includes(plan.target.operation))) {
      throw operationError('INVALID_REQUEST', 'Anonymous Git transport is read-only and credential-free', 400);
    }
    const url = needed(plan.rawEndpoint);
    const endpoint = normalizeGitRemoteEndpoint(url);
    if (anonymous && endpoint.protocol !== 'https') throw operationError('RUNTIME_UNSUPPORTED', 'Anonymous Git transport requires HTTPS', 501);
    const { env, configuredKeys } = await transferConfig(plan, endpoint.protocol, controls, deadline);
    const configArgs = managedBaseConfigArgs(platform);
    const credential = anonymous ? undefined : await awaitPhase(() => needed(credentialResolver).resolve({
      mode: 'managed', credentialId: plan.credentialId, endpoint, operationId: plan.operationId, deadline, controls,
    }), controls, deadline).catch(cause => {
      if (interrupted(failureOf(cause))) throw cause;
      throw authError();
    });
    if (credential && credential.mode !== 'managed') throw authError();
    if (credential?.transport === 'ssh') {
      const secrets = applyManagedSshKey(env, credential.key);
      controls.updateTransportMetadata({ fingerprint: credential.key.fingerprint }, plan.transportRole);
      return { env, configArgs, secrets, revoke: async () => {
        try { return await credential.key.cleanup?.() ?? true; } catch { return false; }
      } };
    }
    if (contributor(plan)) await checkSource(plan, controls, deadline);
    else if (existing(plan)) await revalidate(plan, controls, deadline);
    configArgs.push(...managedHttpsConfigArgs(url, configuredKeys));
    if (anonymous) {
      env.GIT_NO_LAZY_FETCH = '1';
      env.GIT_LFS_SKIP_SMUDGE = '1';
      return { env, configArgs, revoke: async () => true, secrets: [] };
    }
    if (credential?.transport !== 'https') throw authError();
    await awaitPhase(start, controls, deadline);
    const endpointAliases = plan.auxiliaryKind === 'lfs' ? gitLfsCredentialEndpointAliases(credential.allowedEndpoint, plan.lfsDerivedFromRemote) : [];
    const lease = needed(broker).issue({ operationId: plan.operationId, credential, endpointAliases });
    if (credential.actor) controls.updateTransportMetadata(credential.actor, plan.transportRole);
    configArgs.push(...lease.gitConfigArgs);
    Object.assign(env, lease.env);
    return { env, configArgs, secrets: [credential.password, ...lease.redactionSecrets ?? []], revoke: async () => {
      try { lease.revoke(); return true; } catch { return false; }
    } };
  }
  const offline = { GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_LFS_SKIP_SMUDGE: '1' };
  const filters = ['-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.required=false'];
  async function integration(cwd: string, controls: ExecutionControls, deadline: number): Promise<TransportContext> {
    const env = { ...await environment(), ...offline };
    const configArgs = ['-c', hooks, '-c', 'core.fsmonitor=false', '-c', 'submodule.recurse=false', '-c', 'merge.autoStash=false', ...filters];
    async function config(env: NodeJS.ProcessEnv, args: string[], label: string) {
      const result = await run({ cwd, env, controls, deadline, requireCompleteOutput: true, args: ['config', '--includes', '--null', ...args] });
      if (result.timedOut || result.cancelled) throw operationError(result.timedOut ? 'TIMEOUT' : 'CANCELLED', 'Local integration was interrupted', 409, result);
      if ((result.code !== 0 && result.code !== 1) || (result.stdout && !result.stdout.endsWith('\0'))) throw stale(`${label} is unavailable`);
      return result.stdout.split('\0').filter(Boolean);
    }
    const blocked = phaseError(controls, deadline);
    if (blocked) throw blocked;
    const filterKeys = await config(env, ['--name-only', '--get-regexp', '^filter\\..*\\.(process|smudge|clean|required)$'], 'Local Git filter configuration');
    for (const key of filterKeys) {
      if (!/^filter\.[^\0\r\n=]+\.(process|smudge|clean|required)$/i.test(key)) throw stale('Local Git filter configuration is invalid');
      configArgs.push('-c', `${key}=${key.toLowerCase().endsWith('.required') ? 'false' : ''}`);
    }
    const pattern = '^(core\\.(autocrlf|eol|safecrlf|attributesfile)|filter\\.lfs\\.clean|lfs\\.extension\\..*)$';
    const lines = await config({ ...inheritedEnv, GIT_CONFIG: undefined }, ['--get-regexp', pattern], 'Git configuration');
    let clean;
    let extension = false;
    for (const line of lines) {
      const key = line.split('\n', 1)[0];
      if (key === 'filter.lfs.clean') clean = line.slice(key.length + 1);
      else if (key?.startsWith('lfs.extension.')) extension = true;
      else configArgs.push('-c', line.replace('\n', '='));
    }
    if (clean === SAFE_FILTERS['filter.lfs.clean'] && !extension && !filterKeys.includes('filter.lfs.process')) configArgs.push('-c', `filter.lfs.clean=${clean}`);
    else configArgs.push('-c', 'filter.lfs.process=', '-c', 'filter.lfs.clean=');
    return { env, configArgs, secrets: [] };
  }
  function localGit(cwd: string, args: string[], controls: ExecutionControls | undefined, deadline: number, extra: LocalGitOptions & { rawOutput: true }): Promise<Buffer>;
  function localGit(cwd: string, args: string[], controls: ExecutionControls | undefined, deadline: number, extra?: LocalGitOptions & { rawOutput?: false }): Promise<string>;
  async function localGit(cwd: string, args: string[], controls: ExecutionControls | undefined, deadline: number, extra: LocalGitOptions = {}) {
    const blocked = phaseError(controls, deadline);
    if (blocked) throw blocked;
    const { disableLfsFilters, allowedCodes = [0], ...rest } = extra;
    const config = disableLfsFilters ? ['-c', 'filter.lfs.process=', ...filters] : [];
    const env = { ...inheritedEnv, GIT_TERMINAL_PROMPT: '0', ...offline };
    const result = await run({ cwd, args: ['-c', hooks, ...config, ...args], controls, deadline, env, ...rest, requireCompleteOutput: !extra.onStdout });
    if (result.timedOut || result.cancelled) throw operationError(result.timedOut ? 'TIMEOUT' : 'CANCELLED',
      'Checkout hydration was interrupted', result.timedOut ? 408 : 499, result);
    if (!allowedCodes.includes(result.code)) throw operationError('TRANSPORT_FAILED', 'Checkout hydration Git query failed', 500, result);
    return result.stdout;
  }
  return { environment, transport, safeRevoke, current, revalidate, checkHead, checkSource, hasMergeState, integration, localGit, hooks, platform, transferConfig };
}
