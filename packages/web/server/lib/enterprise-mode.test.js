import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  allowedPermissionMode,
  areDevicesBlocked,
  areRemoteMachinesBlocked,
  areRemoteMachineFilesBlocked,
  areWebhooksBlocked,
  isCredentialListRequest,
  isEnterpriseMode,
  isNetworkAccessBlocked,
  isProviderConnectRequest,
  policyFilePaths,
  publicEnterprisePolicy,
  readEnterprisePolicy,
  watchEnterprisePolicy,
  withAgentPolicy,
} from './enterprise-mode.js';

const missing = () => {
  throw Object.assign(new Error('no such file'), { code: 'ENOENT' });
};

/** A machine with `files` (path → content) and nothing else. */
const machine = (files, { platform = 'linux', env = {} } = {}) => ({
  platform,
  env,
  readFile: (filePath) => {
    if (!(filePath in files)) missing();
    const content = files[filePath];
    if (content instanceof Error) throw content;
    return content;
  },
});

const LINUX_POLICY = '/etc/openchamber/policy.json';

describe('enterprise policy', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a watch calls back once the policy in effect changes, and stays quiet while it does not', () => {
    vi.useFakeTimers();
    const policies = [{ enterpriseMode: false }, { enterpriseMode: false }, { enterpriseMode: true, allowedExtensions: [] }, { enterpriseMode: true, allowedExtensions: [] }];
    let reads = 0;
    const onChange = vi.fn();
    const stop = watchEnterprisePolicy({ onChange, intervalMs: 1000, read: () => policies[Math.min(reads++, policies.length - 1)] });
    vi.advanceTimersByTime(1000);
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3000);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    vi.advanceTimersByTime(5000);
    expect(reads).toBe(6);
  });

  it('is off with no policy file and no environment variable', () => {
    expect(readEnterprisePolicy(machine({}))).toEqual({
      enterpriseMode: false,
      source: null,
      organization: null,
      policyError: null,
      relayUrl: null,
      jev: null,
      allowNetworkAccess: false,
      allowWebhooks: false,
      remoteMachines: true,
      remoteMachineFiles: true,
      allowedExtensions: [],
      allowLocalExtensions: false,
      opencodeBinary: null,
      hideBuiltinSkillCatalogs: false,
      desktopBackgroundServer: true,
      permissionModes: null,
      permissionDefaultMode: null,
      workflows: { enabled: true, autoApprove: null, webhooksReadOnly: false },
      accountSync: true,
      accountSyncSecrets: true,
    });
  });

  it('turns on from the environment variable alone', () => {
    const options = machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: 'true' } });
    expect(isEnterpriseMode(options)).toBe(true);
    expect(readEnterprisePolicy(options).source).toBe('environment');
  });

  it('turns on from the policy file and carries its organization and pins', () => {
    const policy = readEnterprisePolicy(machine({
      [LINUX_POLICY]: JSON.stringify({
        enterpriseMode: true,
        organization: 'Acme',
        relayUrl: 'wss://relay.acme.test/ws',
        jev: { url: 'https://llm.acme.test/v1', model: 'acme-jev', apiKey: 'k', format: 'decisions' },
      }),
    }));
    expect(policy).toEqual({
      enterpriseMode: true,
      source: 'policy-file',
      organization: 'Acme',
      policyError: null,
      relayUrl: 'wss://relay.acme.test/ws',
      jev: { url: 'https://llm.acme.test/v1', model: 'acme-jev', apiKey: 'k', format: 'decisions' },
      allowNetworkAccess: false,
      allowWebhooks: false,
      remoteMachines: false,
      remoteMachineFiles: false,
      allowedExtensions: [],
      allowLocalExtensions: false,
      opencodeBinary: null,
      hideBuiltinSkillCatalogs: false,
      desktopBackgroundServer: true,
      permissionModes: null,
      permissionDefaultMode: null,
      workflows: { enabled: true, autoApprove: null, webhooksReadOnly: false },
      accountSync: false,
      accountSyncSecrets: false,
    });
  });

  describe('account sync', () => {
    it('is on outside enterprise mode and off inside it unless the policy allows it', () => {
      expect(readEnterprisePolicy(machine({})).accountSync).toBe(true);
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }))).toMatchObject({ accountSync: false, accountSyncSecrets: false });
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "accountSync": true}' }))).toMatchObject({ accountSync: true, accountSyncSecrets: false });
      expect(readEnterprisePolicy(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_ALLOW_ACCOUNT_SYNC: '1' } }))).toMatchObject({ accountSync: true, accountSyncSecrets: false });
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "accountSync": true}' }, { env: { OPENCHAMBER_ALLOW_ACCOUNT_SYNC_SECRETS: '1' } }))).toMatchObject({ accountSync: true, accountSyncSecrets: false });
    });

    it('is off when the policy file is broken', () => {
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{not json' }))).toMatchObject({ accountSync: false, accountSyncSecrets: false });
    });
  });

  describe('the desktop background server', () => {
    it('is allowed unless the policy file turns it off, with or without enterprise mode', () => {
      expect(readEnterprisePolicy(machine({})).desktopBackgroundServer).toBe(true);
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"desktopBackgroundServer": false}' })).desktopBackgroundServer).toBe(false);
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' })).desktopBackgroundServer).toBe(true);
    });

    it('is never taken from the environment, and a broken file turns it off', () => {
      expect(readEnterprisePolicy(machine({}, { env: { OPENCHAMBER_DESKTOP_BACKGROUND_SERVER: '0' } })).desktopBackgroundServer).toBe(true);
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{not json' })).desktopBackgroundServer).toBe(false);
    });
  });

  describe('hidden built-in skill catalogs', () => {
    it('comes from the file with or without enterprise mode', () => {
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"hideBuiltinSkillCatalogs": true}' })))
        .toMatchObject({ enterpriseMode: false, hideBuiltinSkillCatalogs: true });
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "hideBuiltinSkillCatalogs": true}' })).hideBuiltinSkillCatalogs)
        .toBe(true);
    });

    it('is never taken from the environment', () => {
      expect(readEnterprisePolicy(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_HIDE_BUILTIN_SKILL_CATALOGS: '1' } })).hideBuiltinSkillCatalogs)
        .toBe(false);
    });

    it('hides them when the file is broken', () => {
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"hideBuiltinSkillCatalogs": "yes"}' })).hideBuiltinSkillCatalogs).toBe(true);
    });
  });

  describe('agent limits', () => {
    const LOCKED = '{"organization": "Acme", "permissionModes": ["safety"], "permissionDefaultMode": "safety", "workflows": {"enabled": true, "autoApprove": "never", "webhooksReadOnly": true}}';

    it('come from the file with or without enterprise mode, Ask always among the allowed modes, and are shown to clients', () => {
      const options = machine({ [LINUX_POLICY]: LOCKED });
      expect(readEnterprisePolicy(options)).toMatchObject({
        enterpriseMode: false,
        permissionModes: ['ask', 'safety'],
        permissionDefaultMode: 'safety',
        workflows: { enabled: true, autoApprove: 'never', webhooksReadOnly: true },
      });
      expect(publicEnterprisePolicy(options)).toMatchObject({ permissionModes: ['ask', 'safety'], permissionDefaultMode: 'safety', workflows: { autoApprove: 'never' } });
    });

    it('fall back to the most restrictive values when the file is broken, including a default outside the allowed modes', () => {
      for (const text of ['{"permissionModes": ["ask"], "permissionDefaultMode": "auto"}', '{"permissionModes": []}', '{"workflows": {"autoApprove": "sometimes"}}', '{"jev": {"model": "x"}}']) {
        expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: text }))).toMatchObject({
          permissionModes: ['ask'],
          permissionDefaultMode: 'ask',
          workflows: { enabled: false, autoApprove: 'never', webhooksReadOnly: true },
        });
      }
    });

    it('override the stored settings readers see, and leave them alone without a policy', () => {
      const stored = { permissionDefaultMode: 'auto', agentWorkflowToolEnabled: true, agentWorkflowAutoApprove: true, agentWorkflowAutoApproveLeads: false, other: 1 };
      expect(withAgentPolicy(stored, readEnterprisePolicy(machine({})))).toEqual(stored);
      expect(withAgentPolicy(stored, readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"permissionModes": ["ask", "safety"], "workflows": {"enabled": false, "autoApprove": "leads"}}' })))).toEqual({
        permissionDefaultMode: 'ask',
        agentWorkflowToolEnabled: false,
        agentWorkflowAutoApprove: false,
        agentWorkflowAutoApproveLeads: true,
        other: 1,
      });
      expect(withAgentPolicy({}, readEnterprisePolicy(machine({ [LINUX_POLICY]: LOCKED })))).toEqual({
        permissionDefaultMode: 'safety',
        agentWorkflowAutoApprove: false,
        agentWorkflowAutoApproveLeads: false,
      });
    });

    it('run a mode outside the allowed set as Ask', () => {
      expect(allowedPermissionMode('auto', ['ask', 'safety'])).toBe('ask');
      expect(allowedPermissionMode('safety', ['ask', 'safety'])).toBe('safety');
      expect(allowedPermissionMode('auto', null)).toBe('auto');
    });
  });

  describe('pinned OpenCode binary', () => {
    const env = { OPENCODE_BINARY: '/home/me/opencode' };

    it('comes from the file with or without enterprise mode', () => {
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"opencodeBinary": "/opt/acme/opencode"}' }, { env })))
        .toMatchObject({ enterpriseMode: false, opencodeBinary: '/opt/acme/opencode' });
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "opencodeBinary": " /opt/acme/opencode "}' })).opencodeBinary)
        .toBe('/opt/acme/opencode');
    });

    it('is never taken from the environment', () => {
      expect(readEnterprisePolicy(machine({}, { env: { ...env, OPENCHAMBER_ENTERPRISE_MODE: '1' } })).opencodeBinary).toBeNull();
    });

    it('pins nothing when blank or when the file is broken', () => {
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"opencodeBinary": "  "}' })).opencodeBinary).toBeNull();
      expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"opencodeBinary": 42}' })).opencodeBinary).toBeNull();
    });

    it('is shown to clients', () => {
      expect(publicEnterprisePolicy(machine({ [LINUX_POLICY]: '{"opencodeBinary": "/opt/acme/opencode"}' })).opencodeBinary)
        .toBe('/opt/acme/opencode');
    });
  });

  it('ignores the environment\'s pins and network allowance once the file turns enterprise mode on', () => {
    const policy = readEnterprisePolicy(machine(
      { [LINUX_POLICY]: '{"enterpriseMode": true}' },
      { env: {
        OPENCHAMBER_RELAY_URL: 'wss://my-relay.test/ws',
        OPENCHAMBER_JEV_URL: 'https://my-endpoint.test',
        OPENCHAMBER_ALLOW_NETWORK_ACCESS: '1',
      } },
    ));
    expect(policy.relayUrl).toBeNull();
    expect(policy.jev).toBeNull();
    expect(policy.allowNetworkAccess).toBe(false);
  });

  it('takes the pins and network allowance from the environment when the environment turns it on', () => {
    const policy = readEnterprisePolicy(machine({}, { env: {
      OPENCHAMBER_ENTERPRISE_MODE: '1',
      OPENCHAMBER_RELAY_URL: 'wss://relay.acme.test/ws',
      OPENCHAMBER_ALLOW_NETWORK_ACCESS: 'true',
    } }));
    expect(policy.relayUrl).toBe('wss://relay.acme.test/ws');
    expect(policy.allowNetworkAccess).toBe(true);
  });

  it('takes allowed extension repositories from the file, or from the environment only when the file does not govern', () => {
    const env = { OPENCHAMBER_ALLOWED_EXTENSIONS: 'https://github.com/me/ext, https://github.com/me/other' };
    expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }, { env })).allowedExtensions).toEqual([]);
    expect(readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "allowedExtensions": ["https://github.com/acme/ext"]}' }, { env })).allowedExtensions)
      .toEqual(['https://github.com/acme/ext']);
    expect(readEnterprisePolicy(machine({}, { env: { ...env, OPENCHAMBER_ENTERPRISE_MODE: '1' } })).allowedExtensions)
      .toEqual(['https://github.com/me/ext', 'https://github.com/me/other']);
  });

  describe('other machines', () => {
    it('are allowed outside enterprise mode, off in enterprise mode unless allowed, and off wherever the policy file says so', () => {
      expect(areRemoteMachinesBlocked(machine({}))).toBe(false);
      expect(areRemoteMachinesBlocked(machine({ [LINUX_POLICY]: '{"remoteMachines": false}' }))).toBe(true);
      expect(areRemoteMachinesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }))).toBe(true);
      expect(areRemoteMachinesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "remoteMachines": true}' }))).toBe(false);
      expect(areRemoteMachinesBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } }))).toBe(true);
      expect(areRemoteMachinesBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_ALLOW_REMOTE_MACHINES: '1' } }))).toBe(false);
      expect(areRemoteMachinesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }, { env: { OPENCHAMBER_ALLOW_REMOTE_MACHINES: '1' } }))).toBe(true);
    });

    it('stay off when the policy file is broken', () => {
      expect(areRemoteMachinesBlocked(machine({ [LINUX_POLICY]: '{"remoteMachines": true' }))).toBe(true);
    });

    it('take project files only where the machines are allowed and the policy does not forbid files', () => {
      expect(areRemoteMachineFilesBlocked(machine({}))).toBe(false);
      expect(areRemoteMachineFilesBlocked(machine({ [LINUX_POLICY]: '{"remoteMachineFiles": false}' }))).toBe(true);
      expect(areRemoteMachineFilesBlocked(machine({ [LINUX_POLICY]: '{"remoteMachines": false, "remoteMachineFiles": true}' }))).toBe(true);
      expect(areRemoteMachineFilesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "remoteMachines": true}' }))).toBe(true);
      expect(areRemoteMachineFilesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "remoteMachines": true, "remoteMachineFiles": true}' }))).toBe(false);
      expect(areRemoteMachineFilesBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_ALLOW_REMOTE_MACHINES: '1' } }))).toBe(true);
      expect(areRemoteMachineFilesBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_ALLOW_REMOTE_MACHINES: '1', OPENCHAMBER_ALLOW_REMOTE_MACHINE_FILES: '1' } }))).toBe(false);
      expect(areRemoteMachineFilesBlocked(machine({ [LINUX_POLICY]: '{"remoteMachineFiles": true' }))).toBe(true);
    });
  });

  describe('phones and other devices', () => {
    it('have no way in only in enterprise mode with neither network access nor a usable relay pin', () => {
      expect(areDevicesBlocked(machine({}))).toBe(false);
      expect(areDevicesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }))).toBe(true);
      expect(areDevicesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "allowNetworkAccess": true}' }))).toBe(false);
      expect(areDevicesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "relayUrl": "wss://relay.acme.test/ws"}' }))).toBe(false);
      expect(areDevicesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "relayUrl": "https://relay.acme.test"}' }))).toBe(true);
      expect(areDevicesBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } }))).toBe(true);
      expect(areDevicesBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_RELAY_URL: 'wss://relay.acme.test/ws' } }))).toBe(false);
      expect(areDevicesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }, { env: { OPENCHAMBER_ALLOW_NETWORK_ACCESS: '1' } }))).toBe(true);
      expect(areDevicesBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "allowNetworkAccess": true' }))).toBe(true);
    });
  });

  describe('webhooks', () => {
    it('are blocked in enterprise mode unless the policy file or, without a governing file, the environment allows them', () => {
      expect(areWebhooksBlocked(machine({}))).toBe(false);
      expect(areWebhooksBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }))).toBe(true);
      expect(areWebhooksBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "allowWebhooks": true}' }))).toBe(false);
      expect(areWebhooksBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } }))).toBe(true);
      expect(areWebhooksBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_ALLOW_WEBHOOKS: '1' } }))).toBe(false);
      expect(areWebhooksBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }, { env: { OPENCHAMBER_ALLOW_WEBHOOKS: '1' } }))).toBe(true);
    });

    it('stay blocked when the policy file is broken', () => {
      expect(areWebhooksBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "allowWebhooks": true' }))).toBe(true);
    });
  });

  describe('network access', () => {
    it('is blocked in enterprise mode unless allowed', () => {
      expect(isNetworkAccessBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true}' }))).toBe(true);
      expect(isNetworkAccessBlocked(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "allowNetworkAccess": true}' }))).toBe(false);
      expect(isNetworkAccessBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } }))).toBe(true);
      expect(isNetworkAccessBlocked(machine({}, { env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_ALLOW_NETWORK_ACCESS: '1' } }))).toBe(false);
    });

    it('is never blocked outside enterprise mode', () => {
      expect(isNetworkAccessBlocked(machine({}))).toBe(false);
    });

    it('stays blocked when the policy file is broken', () => {
      expect(isNetworkAccessBlocked(machine({ [LINUX_POLICY]: '{"allowNetworkAccess": tru' }))).toBe(true);
    });
  });

  it('cannot be turned off by the environment once the file turns it on', () => {
    const options = machine(
      { [LINUX_POLICY]: '{"enterpriseMode": true}' },
      { env: { OPENCHAMBER_ENTERPRISE_MODE: '0' } },
    );
    expect(isEnterpriseMode(options)).toBe(true);
  });

  it('lets the environment turn it on when the file leaves it off', () => {
    const options = machine(
      { [LINUX_POLICY]: '{"enterpriseMode": false}' },
      { env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } },
    );
    expect(readEnterprisePolicy(options).source).toBe('environment');
  });

  it('prefers values from the file over their environment variables, and fills the gaps from the environment', () => {
    const env = {
      OPENCHAMBER_RELAY_URL: 'wss://env-relay.test/ws',
      OPENCHAMBER_JEV_URL: 'https://env-jev.test',
      OPENCHAMBER_JEV_MODEL: 'env-model',
      OPENCHAMBER_JEV_FORMAT: 'decisions',
    };
    const fileRelayOnly = readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"relayUrl": "wss://file-relay.test/ws"}' }, { env }));
    expect(fileRelayOnly.relayUrl).toBe('wss://file-relay.test/ws');
    expect(fileRelayOnly.jev).toEqual({ url: 'https://env-jev.test', model: 'env-model', apiKey: null, format: 'decisions' });

    const fileJev = readEnterprisePolicy(machine({ [LINUX_POLICY]: '{"jev": {"url": "https://file-jev.test"}}' }, { env }));
    // The file's endpoint comes whole: the environment's model does not mix into it.
    expect(fileJev.jev).toEqual({ url: 'https://file-jev.test', model: null, apiKey: null, format: null });
  });

  it.each([
    ['not JSON', '{enterpriseMode: true'],
    ['not an object', '[true]'],
    ['a non-boolean switch', '{"enterpriseMode": "yes"}'],
    ['a non-string relay', '{"relayUrl": 42}'],
    ['a Jev model without a URL', '{"jev": {"model": "m"}}'],
    ['a Jev format without a URL', '{"jev": {"format": "decisions"}}'],
    ['a non-string Jev format', '{"jev": {"url": "https://x.test", "format": 42}}'],
  ])('keeps enterprise mode on and pins nothing when the file is %s', (_label, content) => {
    const policy = readEnterprisePolicy(machine(
      { [LINUX_POLICY]: content },
      { env: { OPENCHAMBER_RELAY_URL: 'wss://env-relay.test/ws', OPENCHAMBER_JEV_URL: 'https://env-jev.test' } },
    ));
    expect(policy.enterpriseMode).toBe(true);
    expect(policy.source).toBe('policy-file');
    expect(policy.policyError).toContain(LINUX_POLICY);
    expect(policy.relayUrl).toBeNull();
    expect(policy.jev).toBeNull();
  });

  it('keeps enterprise mode on when the file exists but cannot be read', () => {
    const denied = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    const policy = readEnterprisePolicy(machine({ [LINUX_POLICY]: denied }));
    expect(policy.enterpriseMode).toBe(true);
    expect(policy.policyError).toContain('permission denied');
  });

  it('reads a file saved with a byte-order mark', () => {
    const policy = readEnterprisePolicy(machine({ [LINUX_POLICY]: '\uFEFF{"enterpriseMode": true, "organization": "Acme"}' }));
    expect(policy.policyError).toBeNull();
    expect(policy.organization).toBe('Acme');
  });

  it('ignores unknown keys so newer policy files still apply', () => {
    expect(isEnterpriseMode(machine({ [LINUX_POLICY]: '{"enterpriseMode": true, "future": 1}' }))).toBe(true);
  });

  it('never exposes pinned endpoints or keys to clients', () => {
    const policy = publicEnterprisePolicy(machine({
      [LINUX_POLICY]: '{"enterpriseMode": true, "organization": "Acme", "jev": {"url": "https://x.test", "apiKey": "secret"}}',
    }));
    expect(policy).toEqual({
      enterpriseMode: true, source: 'policy-file', organization: 'Acme', policyError: null, networkAccessBlocked: true, devicesBlocked: true, relayBlocked: true, opencodeBinary: null,
      permissionModes: null, permissionDefaultMode: null, workflows: { enabled: true, autoApprove: null, webhooksReadOnly: false }, remoteMachines: false, remoteMachineFiles: false,
    });
  });

  it('tells clients whether the relay is off, which a pinned relay of the organization is not', () => {
    const relayBlocked = (policy) => publicEnterprisePolicy(machine({ [LINUX_POLICY]: JSON.stringify(policy) })).relayBlocked;
    expect(relayBlocked({ enterpriseMode: true, allowNetworkAccess: true })).toBe(true);
    expect(relayBlocked({ enterpriseMode: true, relayUrl: 'wss://relay.acme.test/ws' })).toBe(false);
    expect(relayBlocked({ enterpriseMode: false })).toBe(false);
  });

  describe('file location', () => {
    it('is fixed per platform', () => {
      expect(policyFilePaths({ platform: 'darwin', env: {} })).toEqual(['/Library/Application Support/OpenChamber/policy.json']);
      expect(policyFilePaths({ platform: 'linux', env: {} })).toEqual([LINUX_POLICY]);
      expect(policyFilePaths({ platform: 'win32', env: {} })).toEqual(['C:\\ProgramData\\OpenChamber\\policy.json']);
    });

    it('on Windows reads C:\\ProgramData first, so redirecting ProgramData cannot hide the policy', () => {
      const env = { ProgramData: 'D:\\Elsewhere' };
      expect(policyFilePaths({ platform: 'win32', env })).toEqual([
        'C:\\ProgramData\\OpenChamber\\policy.json',
        'D:\\Elsewhere\\OpenChamber\\policy.json',
      ]);
      const options = machine({
        'C:\\ProgramData\\OpenChamber\\policy.json': '{"enterpriseMode": true}',
        'D:\\Elsewhere\\OpenChamber\\policy.json': '{"enterpriseMode": false}',
      }, { platform: 'win32', env });
      expect(isEnterpriseMode(options)).toBe(true);
    });

    it('on Windows falls back to the ProgramData folder when the system drive is not C:', () => {
      const options = machine(
        { 'D:\\ProgramData\\OpenChamber\\policy.json': '{"enterpriseMode": true}' },
        { platform: 'win32', env: { ProgramData: 'D:\\ProgramData' } },
      );
      expect(isEnterpriseMode(options)).toBe(true);
    });
  });

  describe('provider-connect requests', () => {
    it.each([
      '/api/integration/openai/connect/key',
      '/api/integration/openai/connect/key?directory=%2Fp',
      '/api/integration/anthropic/connect/oauth',
      '/api/integration/anthropic/connect/oauth/att_1/complete',
      '/api/integration/github-copilot/connect/command',
      '/api/integration/amazon-bedrock/connect/external',
      '/api/experimental/integration/wellknown',
      '/api/integration/openai/connect',
      '/api/integration/openai/connect/key/',
      '/api/credential',
      '/api/credential/',
      '/API//credential;x',
    ])('refuses POST %s', (requestPath) => {
      expect(isProviderConnectRequest('POST', requestPath)).toBe(true);
    });

    // OpenCode routes all of these to the provider connect handlers.
    it.each([
      '/API/integration/openai/connect/key',
      '/api/Integration/openai/Connect/Key',
      '/api//integration/openai/connect/key',
      '/api/integration//openai/connect/key',
      '/api/integration/openai/%63onnect/key',
      '/api/%65xperimental/integration/wellknown',
      '/api/integration/%6Dcp_0123456789abcdef/connect/key',
      '/api/integration\\openai\\connect\\key',
      '/api/integration/openai\\connect/key',
      '/api/Experimental/integration\\wellknown',
      '/api/experimental/integration/wellknown;x',
      '/api/integration/openai/connect/key;x',
    ])('refuses POST %s written another way', (requestPath) => {
      expect(isProviderConnectRequest('POST', requestPath)).toBe(true);
    });

    it.each([
      '/api/integration/openai/connect/../connect/key',
      '/api/integration/mcp_0123456789abcdef/connect/oauth/../../../openai/connect/key',
      '/api/integration/openai/connect/%E0%A4%A',
    ])('refuses POST %s, which cannot be read safely', (requestPath) => {
      expect(isProviderConnectRequest('POST', requestPath)).toBe(true);
    });

    it.each([
      '/api/integration/mcp_0123456789abcdef/connect/oauth',
      '/api/integration/mcp_0123456789abcdef/connect/oauth?location=%2Fp',
      '/api/integration/mcp_0123456789abcdef/connect/OAuth/',
      '/api/integration/mcp_0123456789abcdef/connect/oauth/att_1/complete',
      '/api/integration\\mcp_0123456789abcdef\\connect\\oauth',
      '/api/integration/mcp_0123456789abcdef/connect/oauth;/../../../openai/connect/key',
    ])('lets POST %s sign in to an MCP server', (requestPath) => {
      expect(isProviderConnectRequest('POST', requestPath)).toBe(false);
    });

    it.each([
      '/api/integration/mcp_0123456789abcdef/connect/key',
      '/api/integration/mcp_0123456789abcdef/connect/command',
      '/api/integration/mcp_0123456789abcdef/connect/oauth/att_1/complete/extra',
      '/api/integration/mcp_0123456789abcdef/connect/oauth/att%2F1/complete',
      '/api/integration/MCP_0123456789ABCDEF/connect/oauth',
      '/api/integration/mcp_evil/connect/oauth',
      '/api/integration/mcp_0123456789abcdef%2F..%2Fopenai/connect/oauth',
    ])('refuses POST %s, which is not an MCP sign-in', (requestPath) => {
      expect(isProviderConnectRequest('POST', requestPath)).toBe(true);
    });

    it.each([
      ['GET', '/api/integration/anthropic/connect/oauth/att_1'],
      ['DELETE', '/api/integration/anthropic/connect/oauth/att_1'],
      ['GET', '/api/integration'],
      ['POST', '/api/session'],
      ['POST', '/api/integration/openai/connectors'],
      ['POST', '/health'],
      ['DELETE', '/api/credential/cred_1'],
      ['POST', '/api/credential/cred_1/activate'],
      ['PATCH', '/api/credential/cred_1'],
      ['GET', '/api/credential'],
    ])('leaves %s %s alone', (method, requestPath) => {
      expect(isProviderConnectRequest(method, requestPath)).toBe(false);
    });
  });

  describe('credential list requests', () => {
    // OpenCode routes all of these to the handler that returns every key.
    it.each([
      ['GET', '/api/credential'],
      ['GET', '/api/credential/'],
      ['GET', '/api/credential?directory=%2Fp'],
      ['HEAD', '/api/credential'],
      ['get', '/API/Credential'],
      ['GET', '//api//credential'],
      ['GET', '/api\\credential'],
      ['GET', '/api/%63redential'],
      ['GET', '/api/credential;x'],
    ])('refuses %s %s', (method, requestPath) => {
      expect(isCredentialListRequest(method, requestPath)).toBe(true);
    });

    it.each([
      '/api/x/../credential',
      '/api/%E0%A4%A',
      '/API/%zz',
    ])('refuses GET %s, which cannot be read safely', (requestPath) => {
      expect(isCredentialListRequest('GET', requestPath)).toBe(true);
    });

    it.each([
      '/assets/a%zz.js',
      '/docs/../index.html',
      '/apikeys/%zz',
    ])('leaves GET %s alone, which never reaches OpenCode', (requestPath) => {
      expect(isCredentialListRequest('GET', requestPath)).toBe(false);
    });

    // OpenCode 2.0.20 matches before decoding a separator: these reach its web
    // app page (200 HTML), 404 or 405, never the credential handler.
    it.each([
      '/api%2fcredential',
      '/api%2Fcredential',
      '/api%5ccredential',
    ])('leaves GET %s alone, which OpenCode does not route to the list', (requestPath) => {
      expect(isCredentialListRequest('GET', requestPath)).toBe(false);
    });

    it.each([
      ['POST', '/api/credential'],
      ['PATCH', '/api/credential/cred_1'],
      ['DELETE', '/api/credential/cred_1'],
      ['POST', '/api/credential/cred_1/activate'],
      ['GET', '/api/credentials'],
      ['GET', '/api/integration'],
      ['GET', '/credential'],
    ])('leaves %s %s alone', (method, requestPath) => {
      expect(isCredentialListRequest(method, requestPath)).toBe(false);
    });
  });
});
