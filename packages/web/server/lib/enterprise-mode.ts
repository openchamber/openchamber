import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { PERMISSION_MODES, isPermissionMode } from './permission-auto-accept/modes.js';
import type { PermissionMode } from './permission-auto-accept/modes.js';

export type EnterprisePolicySource = 'policy-file' | 'environment';

export const WORKFLOW_AUTO_APPROVE_VALUES = ['never', 'leads', 'always'] as const;
export type WorkflowAutoApprove = (typeof WORKFLOW_AUTO_APPROVE_VALUES)[number];

export interface WorkflowPolicy {
  enabled: boolean;
  autoApprove: WorkflowAutoApprove | null;
  webhooksReadOnly: boolean;
}

export interface EnterprisePolicyOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  readFile?: (filePath: string) => string;
}

export interface EnterprisePolicy {
  enterpriseMode: boolean;
  source: EnterprisePolicySource | null;
  organization: string | null;
  policyError: string | null;
  relayUrl: string | null;
  jev: { url: string; model: string | null; apiKey: string | null; format: string | null } | null;
  allowNetworkAccess: boolean;
  allowWebhooks: boolean;
  remoteMachines: boolean;
  remoteMachineFiles: boolean;
  allowedExtensions: string[];
  allowLocalExtensions: boolean;
  opencodeBinary: string | null;
  hideBuiltinSkillCatalogs: boolean;
  desktopBackgroundServer: boolean;
  permissionModes: PermissionMode[] | null;
  permissionDefaultMode: PermissionMode | null;
  workflows: WorkflowPolicy;
  accountSync: boolean;
  accountSyncSecrets: boolean;
}

export type PublicEnterprisePolicy = Pick<EnterprisePolicy, 'enterpriseMode' | 'source' | 'organization' | 'policyError' | 'opencodeBinary' | 'permissionModes' | 'permissionDefaultMode' | 'workflows' | 'remoteMachines' | 'remoteMachineFiles'> & { networkAccessBlocked: boolean; devicesBlocked: boolean; relayBlocked: boolean };

const hasErrorDetails = (value: unknown): value is { code?: unknown; message?: unknown } =>
  value !== null && (typeof value === 'object' || typeof value === 'function');

const WINDOWS_PROGRAM_DATA = 'C:\\ProgramData';

export const policyFilePaths = ({ platform = process.platform, env = process.env }: Pick<EnterprisePolicyOptions, 'platform' | 'env'> = {}) => {
  if (platform === 'darwin') return ['/Library/Application Support/OpenChamber/policy.json'];
  if (platform === 'win32') {
    const fixed = path.win32.join(WINDOWS_PROGRAM_DATA, 'OpenChamber', 'policy.json');
    const programData = (env.ProgramData ?? '').trim();
    const fromEnv = programData ? path.win32.join(programData, 'OpenChamber', 'policy.json') : null;
    return fromEnv && fromEnv.toLowerCase() !== fixed.toLowerCase() ? [fixed, fromEnv] : [fixed];
  }
  return ['/etc/openchamber/policy.json'];
};

const optionalText = z.string().trim().transform((value) => value || undefined).optional();

const policyFileSchema = z.object({
  enterpriseMode: z.boolean().optional(),
  organization: optionalText,
  relayUrl: optionalText,
  allowNetworkAccess: z.boolean().optional(),
  allowWebhooks: z.boolean().optional(),
  remoteMachines: z.boolean().optional(),
  remoteMachineFiles: z.boolean().optional(),
  allowedExtensions: z.array(z.string().trim().min(1)).max(200).optional(),
  allowLocalExtensions: z.boolean().optional(),
  jev: z.object({ url: optionalText, model: optionalText, apiKey: optionalText, format: optionalText }).optional(),
  opencodeBinary: optionalText,
  hideBuiltinSkillCatalogs: z.boolean().optional(),
  desktopBackgroundServer: z.boolean().optional(),
  accountSync: z.boolean().optional(),
  accountSyncSecrets: z.boolean().optional(),
  permissionModes: z.array(z.enum(PERMISSION_MODES)).min(1).optional(),
  permissionDefaultMode: z.enum(PERMISSION_MODES).optional(),
  workflows: z.object({
    enabled: z.boolean().optional(),
    autoApprove: z.enum(WORKFLOW_AUTO_APPROVE_VALUES).optional(),
    webhooksReadOnly: z.boolean().optional(),
  }).optional(),
}).refine((policy) => !policy.jev || policy.jev.url || (!policy.jev.model && !policy.jev.apiKey && !policy.jev.format), {
  message: '"jev" needs a "url"',
  path: ['jev'],
}).refine((policy) => !policy.permissionDefaultMode || policy.permissionDefaultMode === 'ask' || !policy.permissionModes || policy.permissionModes.includes(policy.permissionDefaultMode), {
  message: 'must be one of "permissionModes"',
  path: ['permissionDefaultMode'],
});

const withAsk = (modes: PermissionMode[]): PermissionMode[] => PERMISSION_MODES.filter((mode) => mode === 'ask' || modes.includes(mode));

const NO_WORKFLOW_POLICY: WorkflowPolicy = { enabled: true, autoApprove: null, webhooksReadOnly: false };
const CLOSED_WORKFLOW_POLICY: WorkflowPolicy = { enabled: false, autoApprove: 'never', webhooksReadOnly: true };

const parsePolicyFile = (text: string) => {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`not valid JSON (${hasErrorDetails(error) ? error.message : undefined})`);
  }
  const parsed = policyFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    if (!issue) throw parsed.error;
    const field = issue.path.length > 0 ? `"${issue.path.join('.')}": ` : '';
    throw new Error(`${field}${issue.message}`);
  }
  const { enterpriseMode, organization, relayUrl, allowNetworkAccess, allowWebhooks, remoteMachines, remoteMachineFiles, allowedExtensions, allowLocalExtensions, jev, opencodeBinary, hideBuiltinSkillCatalogs, desktopBackgroundServer, accountSync, accountSyncSecrets, permissionModes, permissionDefaultMode, workflows } = parsed.data;
  return {
    enterpriseMode: enterpriseMode === true,
    organization: organization ?? null,
    relayUrl,
    allowNetworkAccess,
    allowWebhooks,
    remoteMachines,
    remoteMachineFiles,
    allowedExtensions,
    allowLocalExtensions,
    jev: jev?.url ? { url: jev.url, model: jev.model ?? null, apiKey: jev.apiKey ?? null, format: jev.format ?? null } : undefined,
    opencodeBinary: opencodeBinary ?? null,
    hideBuiltinSkillCatalogs: hideBuiltinSkillCatalogs === true,
    desktopBackgroundServer,
    accountSync,
    accountSyncSecrets,
    permissionModes: permissionModes ? withAsk(permissionModes) : null,
    permissionDefaultMode: permissionDefaultMode ?? null,
    workflows: {
      enabled: workflows?.enabled !== false,
      autoApprove: workflows?.autoApprove ?? null,
      webhooksReadOnly: workflows?.webhooksReadOnly === true,
    },
  };
};

const defaultReadFile = (filePath: string) => fs.readFileSync(filePath, 'utf8');

let lastWarning: string | null = null;
const warnOnce = (message: string) => {
  if (message === lastWarning) return;
  lastWarning = message;
  console.warn(`[enterprise] ${message}`);
};

type PolicyFileRead =
  | { status: 'invalid'; path: string; error: string }
  | { status: 'ok'; path: string; policy: ReturnType<typeof parsePolicyFile> }
  | { status: 'absent' };

const readPolicyFile = ({ platform = process.platform, env = process.env, readFile = defaultReadFile }: EnterprisePolicyOptions = {}): PolicyFileRead => {
  for (const filePath of policyFilePaths({ platform, env })) {
    let text;
    try {
      text = readFile(filePath);
    } catch (error) {
      if (hasErrorDetails(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) continue;
      const message = `cannot read ${filePath}: ${hasErrorDetails(error) ? error.message || error : error}`;
      warnOnce(`${message}; enterprise mode stays on`);
      return { status: 'invalid', path: filePath, error: message };
    }
    try {
      return { status: 'ok', path: filePath, policy: parsePolicyFile(text) };
    } catch (error) {
      const message = `${filePath}: ${hasErrorDetails(error) ? error.message : undefined}`;
      warnOnce(`${message}; enterprise mode stays on`);
      return { status: 'invalid', path: filePath, error: message };
    }
  }
  return { status: 'absent' };
};

const envFlag = (env: NodeJS.ProcessEnv, name: string) => {
  const value = (env[name] ?? '').trim().toLowerCase();
  return value === '1' || value === 'true';
};

const envString = (env: NodeJS.ProcessEnv, name: string) => (env[name] ?? '').trim() || null;

const envList = (env: NodeJS.ProcessEnv, name: string) => (env[name] ?? '').split(',').map((entry) => entry.trim()).filter(Boolean);

export const watchEnterprisePolicy = ({ onChange, intervalMs = 15_000, read = readEnterprisePolicy }: {
  onChange: () => void;
  intervalMs?: number;
  read?: () => EnterprisePolicy;
}) => {
  let last = JSON.stringify(read());
  const timer = setInterval(() => {
    const next = JSON.stringify(read());
    if (next === last) return;
    last = next;
    onChange();
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
};

export const readEnterprisePolicy = (options: EnterprisePolicyOptions = {}): EnterprisePolicy => {
  const env = options.env ?? process.env;
  const file = readPolicyFile(options);

  if (file.status === 'invalid') {
    return {
      enterpriseMode: true,
      source: 'policy-file',
      organization: null,
      policyError: file.error,
      relayUrl: null,
      jev: null,
      allowNetworkAccess: false,
      allowWebhooks: false,
      remoteMachines: false,
      remoteMachineFiles: false,
      allowedExtensions: [],
      allowLocalExtensions: false,
      opencodeBinary: null,
      hideBuiltinSkillCatalogs: true,
      desktopBackgroundServer: false,
      permissionModes: ['ask'],
      permissionDefaultMode: 'ask',
      workflows: CLOSED_WORKFLOW_POLICY,
      accountSync: false,
      accountSyncSecrets: false,
    };
  }

  const fromFile = file.status === 'ok' ? file.policy : null;
  const fileGoverns = fromFile?.enterpriseMode === true;
  const enterpriseMode = fileGoverns || envFlag(env, 'OPENCHAMBER_ENTERPRISE_MODE');

  const envJevUrl = fileGoverns ? null : envString(env, 'OPENCHAMBER_JEV_URL');
  const jev = fromFile?.jev
    ?? (envJevUrl
      ? {
        url: envJevUrl,
        model: envString(env, 'OPENCHAMBER_JEV_MODEL'),
        apiKey: envString(env, 'OPENCHAMBER_JEV_API_KEY'),
        format: envString(env, 'OPENCHAMBER_JEV_FORMAT'),
      }
      : null);
  const relayUrl = fromFile?.relayUrl ?? (fileGoverns ? null : envString(env, 'OPENCHAMBER_RELAY_URL'));
  const allowNetworkAccess = fromFile?.allowNetworkAccess
    ?? (fileGoverns ? false : envFlag(env, 'OPENCHAMBER_ALLOW_NETWORK_ACCESS'));
  const allowWebhooks = fromFile?.allowWebhooks
    ?? (fileGoverns ? false : envFlag(env, 'OPENCHAMBER_ALLOW_WEBHOOKS'));
  const remoteMachines = fromFile?.remoteMachines
    ?? (fileGoverns ? false : !enterpriseMode || envFlag(env, 'OPENCHAMBER_ALLOW_REMOTE_MACHINES'));
  const remoteMachineFiles = remoteMachines && (fromFile?.remoteMachineFiles
    ?? (fileGoverns ? false : !enterpriseMode || envFlag(env, 'OPENCHAMBER_ALLOW_REMOTE_MACHINE_FILES')));
  const allowedExtensions = fromFile?.allowedExtensions
    ?? (fileGoverns ? [] : envList(env, 'OPENCHAMBER_ALLOWED_EXTENSIONS'));
  const allowLocalExtensions = fromFile?.allowLocalExtensions
    ?? (fileGoverns ? false : envFlag(env, 'OPENCHAMBER_ALLOW_LOCAL_EXTENSIONS'));

  return {
    enterpriseMode,
    source: fileGoverns ? 'policy-file' : enterpriseMode ? 'environment' : null,
    organization: fromFile?.organization ?? null,
    policyError: null,
    relayUrl,
    jev,
    allowNetworkAccess,
    allowWebhooks,
    remoteMachines,
    remoteMachineFiles,
    allowedExtensions,
    allowLocalExtensions,
    opencodeBinary: fromFile?.opencodeBinary ?? null,
    hideBuiltinSkillCatalogs: fromFile?.hideBuiltinSkillCatalogs === true,
    desktopBackgroundServer: fromFile?.desktopBackgroundServer !== false,
    permissionModes: fromFile?.permissionModes ?? null,
    permissionDefaultMode: fromFile?.permissionDefaultMode ?? null,
    workflows: fromFile?.workflows ?? NO_WORKFLOW_POLICY,
    accountSync: fromFile?.accountSync ?? (fileGoverns ? false : enterpriseMode ? envFlag(env, 'OPENCHAMBER_ALLOW_ACCOUNT_SYNC') : true),
    accountSyncSecrets: fromFile?.accountSyncSecrets ?? (fileGoverns ? false : enterpriseMode ? envFlag(env, 'OPENCHAMBER_ALLOW_ACCOUNT_SYNC_SECRETS') : true),
  };
};

export const allowedPermissionMode = (mode: PermissionMode, allowed: readonly PermissionMode[] | null): PermissionMode => (
  !allowed || allowed.includes(mode) ? mode : 'ask'
);

interface AgentPolicySettings {
  permissionDefaultMode?: unknown;
  agentWorkflowToolEnabled?: unknown;
  agentWorkflowAutoApprove?: unknown;
  agentWorkflowAutoApproveLeads?: unknown;
}

export const withAgentPolicy = <T extends AgentPolicySettings>(settings: T, policy: EnterprisePolicy = readEnterprisePolicy()): T => {
  const overrides: AgentPolicySettings = {};
  if (policy.permissionDefaultMode) overrides.permissionDefaultMode = policy.permissionDefaultMode;
  else if (isPermissionMode(settings.permissionDefaultMode)) overrides.permissionDefaultMode = allowedPermissionMode(settings.permissionDefaultMode, policy.permissionModes);
  if (!policy.workflows.enabled) overrides.agentWorkflowToolEnabled = false;
  const { autoApprove } = policy.workflows;
  if (autoApprove) {
    overrides.agentWorkflowAutoApprove = autoApprove === 'always';
    overrides.agentWorkflowAutoApproveLeads = autoApprove !== 'never';
  }
  return { ...settings, ...overrides };
};

export const isEnterpriseMode = (options?: EnterprisePolicyOptions) => readEnterprisePolicy(options).enterpriseMode;

export const isNetworkAccessBlocked = (options?: EnterprisePolicyOptions) => {
  const policy = readEnterprisePolicy(options);
  return policy.enterpriseMode && !policy.allowNetworkAccess;
};

export const areWebhooksBlocked = (options?: EnterprisePolicyOptions) => {
  const policy = readEnterprisePolicy(options);
  return policy.enterpriseMode && !policy.allowWebhooks;
};

export const pinnedRelayUrlOf = (policy: Pick<EnterprisePolicy, 'relayUrl'>) => {
  const raw = policy.relayUrl?.trim();
  if (!raw) return null;
  try {
    const { protocol } = new URL(raw);
    return protocol === 'ws:' || protocol === 'wss:' ? raw : null;
  } catch {
    return null;
  }
};

const relayBlockedBy = (policy: EnterprisePolicy) => policy.enterpriseMode && pinnedRelayUrlOf(policy) === null;

const devicesBlockedBy = (policy: EnterprisePolicy) => relayBlockedBy(policy) && !policy.allowNetworkAccess;

export const areDevicesBlocked = (options?: EnterprisePolicyOptions) => devicesBlockedBy(readEnterprisePolicy(options));

export const DEVICES_BLOCKED_ERROR = "Your organization's policy keeps OpenChamber on this computer: no phone or other device can connect to it.";

export const areRemoteMachinesBlocked = (options?: EnterprisePolicyOptions) => !readEnterprisePolicy(options).remoteMachines;

export const areRemoteMachineFilesBlocked = (options?: EnterprisePolicyOptions) => !readEnterprisePolicy(options).remoteMachineFiles;

export const REMOTE_MACHINE_FILES_BLOCKED_ERROR = 'The administrator turned off sending project files to other machines: files that git ignores stay on the computer they are on.';

export const REMOTE_MACHINES_BLOCKED_ERROR = 'The administrator turned off other machines for this computer: it does not connect to other OpenChamber servers and they do not connect to it as a hub.';

export const NETWORK_ACCESS_BLOCKED_ERROR = 'Enterprise mode keeps OpenChamber on this machine: it does not listen on a network address. '
  + 'An administrator can allow it with "allowNetworkAccess": true in the policy file, or OPENCHAMBER_ALLOW_NETWORK_ACCESS=1 where the environment turns enterprise mode on.';

export const publicEnterprisePolicy = (options?: EnterprisePolicyOptions): PublicEnterprisePolicy => {
  const policy = readEnterprisePolicy(options);
  const { enterpriseMode, source, organization, policyError, allowNetworkAccess, opencodeBinary, permissionModes, permissionDefaultMode, workflows, remoteMachines, remoteMachineFiles } = policy;
  return { enterpriseMode, source, organization, policyError, networkAccessBlocked: enterpriseMode && !allowNetworkAccess, devicesBlocked: devicesBlockedBy(policy), relayBlocked: relayBlockedBy(policy), opencodeBinary, permissionModes, permissionDefaultMode, workflows, remoteMachines, remoteMachineFiles };
};

const MCP_INTEGRATION_ID = /^mcp_[0-9a-f]{16}$/;
const ATTEMPT_ID = /^[A-Za-z0-9_-]+$/;

export const routeSegments = (requestPath: string) => {
  const [pathOnly = ''] = String(requestPath).split(/[?#;]/, 1);
  const segments = [];
  for (const raw of pathOnly.split(/[\\/]/)) {
    if (!raw) continue;
    let segment;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (segment === '.' || segment === '..') return null;
    segments.push(segment);
  }
  return segments;
};

const isMcpSignIn = (integrationId: string | undefined, rest: string[]) => (
  MCP_INTEGRATION_ID.test(String(integrationId))
  && rest[0]?.toLowerCase() === 'oauth'
  && (rest.length === 1 || (rest.length === 3 && ATTEMPT_ID.test(String(rest[1])) && rest[2]?.toLowerCase() === 'complete'))
);

export const isProviderConnectRequest = (method: string, requestPath: string) => {
  if (String(method).toUpperCase() !== 'POST') return false;
  const segments = routeSegments(requestPath);
  if (segments === null) return true;
  const [api, group, ...tail] = segments.map((segment) => segment.toLowerCase());
  if (api !== 'api') return false;
  if (group === 'credential') return tail.length === 0;
  if (group === 'experimental') return tail[0] === 'integration' && tail[1] === 'wellknown';
  if (group !== 'integration' || tail[1] !== 'connect') return false;
  return !isMcpSignIn(segments[2], segments.slice(4));
};

export const ENTERPRISE_MODE_ERROR = 'Not available in enterprise mode: this server keeps conversations with the model providers configured in OpenCode.';

export const isCredentialListRequest = (method: string, requestPath: string) => {
  const upper = String(method).toUpperCase();
  if (upper !== 'GET' && upper !== 'HEAD') return false;
  const segments = routeSegments(requestPath);
  if (segments === null) return /^[\\/]*api(?:[\\/?#;]|$)/i.test(String(requestPath));
  return segments.length === 2 && segments[0]?.toLowerCase() === 'api' && segments[1]?.toLowerCase() === 'credential';
};

export const CREDENTIAL_LIST_ERROR = 'OpenChamber does not hand stored provider keys to clients.';
