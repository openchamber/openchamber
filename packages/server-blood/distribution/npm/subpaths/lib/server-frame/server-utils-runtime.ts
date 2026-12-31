import { binding } from '../../native.js';
import { holdSessionLocationDuringMove } from '../openchamber-sessions/session-location-gate.js';
import { mergePathValues, pathLooksUserConfigured } from '../opencode/path-utils.js';
import { registerOpenCodeProxy } from '../opencode/proxy.js';
import type * as API from '../../../contracts/lib/server-frame/server-utils-runtime.js';

type Options = Parameters<typeof API.createServerUtilsRuntime>[0];
const envValue = binding<(env: NodeJS.ProcessEnv, name: string) => string>('npmFrame.env');
const toolchain = binding<(env: NodeJS.ProcessEnv, home: string, path: Options['path'], fs: Options['fs']) => string>('npmFrame.toolchain');

export const createServerUtilsRuntime: typeof API.createServerUtilsRuntime = options => {
  const { os, path, process, getOpenCodePort, getLoginShellPath } = options;
  const currentPath = () => envValue(process.env || {}, 'PATH');
  return {
    setOpenCodePort(value) {
      if (!Number.isFinite(value) || value <= 0) return;
      const port = Math.trunc(value);
      if (getOpenCodePort() !== port) {
        options.setOpenCodePortState(port);
        options.syncToHmrState();
        console.log(`Detected OpenCode port: ${port}`);
        options.markOpenCodeNotReady();
        options.setOpenCodeNotReadySince(Date.now());
      }
      options.clearLastOpenCodeError();
    },
    async waitForOpenCodePort(timeoutMs = 15_000) {
      const deadline = Date.now() + timeoutMs;
      while (getOpenCodePort() === null && Date.now() < deadline) await new Promise(resolve => { setTimeout(resolve, 50); });
      const port = getOpenCodePort();
      if (port === null) throw new Error('Timed out waiting for OpenCode port');
      return port;
    },
    buildAugmentedPath() {
      const current = currentPath();
      const login = getLoginShellPath();
      const configured = pathLooksUserConfigured(current, os.homedir(), path.delimiter);
      return mergePathValues(configured ? current : login, configured ? login : current, path.delimiter);
    },
    buildManagedOpenCodePath() {
      const base = mergePathValues(getLoginShellPath() || '', currentPath(), path.delimiter);
      const managed = process.platform === 'win32' ? toolchain(process.env || {}, os.homedir(), path, options.fs) : '';
      return mergePathValues(base, managed, path.delimiter);
    },
    setupProxy(app) {
      app.use('/api', holdSessionLocationDuringMove);
      registerOpenCodeProxy(app, {
        fs: options.fs,
        OPEN_CODE_READY_GRACE_MS: options.openCodeReadyGraceMs,
        LONG_REQUEST_TIMEOUT_MS: options.longRequestTimeoutMs,
        getRuntime: options.getRuntime,
        getOpenCodeAuthHeaders: options.getOpenCodeAuthHeaders,
        buildOpenCodeUrl: options.buildOpenCodeUrl,
        getSseUpstreamStallTimeoutMs: options.getUpstreamStallTimeoutMs,
        getArchivedSessions: options.getArchivedSessions ?? null,
        getUnreadBaseline: options.getUnreadBaseline ?? null,
        getStoredSessionState: options.getStoredSessionState ?? null,
        ...(options.chatReplies && { chatReplies: options.chatReplies }),
        mergeSpaceSessionList: options.getMergeSpaceSessionList?.() ?? null,
        ...(options.machineAwareHostLimit && { machineAwareHostLimit: options.machineAwareHostLimit }),
        spaceEventHub: options.getSpaceEventHub?.() ?? null,
        hiddenSessions: options.hiddenSessions ?? null,
        openCodeTrust: options.openCodeTrust ?? null,
        mcpOAuthSignIn: options.mcpOAuthSignIn ?? null,
        registerAccountActivation: options.registerAccountActivation ?? null,
        readWorktreeBootstrapStatus: options.readWorktreeBootstrapStatus,
        chatsRoot: options.chatsRoot ?? null,
        getSessionDirectoryCanonicalizer: options.getSessionDirectoryCanonicalizer ?? null,
      });
    },
  };
};
