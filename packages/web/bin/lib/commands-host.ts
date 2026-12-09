import { isEnterpriseMode } from '../../server/lib/enterprise-mode.js';
import { resolveAccountApiUrl } from '../../server/lib/openchamber-account/endpoint.js';
import { provisionWithAccount, ProvisionError, type ProvisionOptions, type ProvisionProgress } from '../../server/lib/machine-work/provision.js';
import type { JsonObject } from '../../server/lib/shared/json-values.js';
import type { CliOptions } from './cli-args.js';
import { EXIT_CODE, TunnelCliError } from './cli-errors.js';
import { isServerHealthReady, requestJson, waitForServerHealth } from './cli-http.js';
import { discoverRunningInstances } from './cli-lifecycle.js';
import { enableStartupService, getStartupStatus } from './cli-startup.js';
import type { createServeCommand } from './commands-serve.js';
import {
  canPrompt,
  confirm,
  createSpinner,
  intro as clackIntro,
  isCancel,
  isJsonMode,
  isQuietMode,
  log as clackLog,
  logStatus,
  note,
  outro as clackOutro,
  printJson,
} from '../cli-output.js';

export type HostOptions = Pick<Partial<CliOptions>, 'port' | 'explicitPort' | 'host' | 'uiPassword' | 'json' | 'quiet' | 'invite' | 'firstSync' | 'startup'>;

export interface HostDependencies {
  serveCommand: ReturnType<typeof createServeCommand>;
  startupStatus?: typeof getStartupStatus;
  enableStartup?: typeof enableStartupService;
  checkOpenCode?: () => Promise<string | undefined>;
}

const INVITE_CODE = /^[0-9A-Za-z -]{12,20}$/;

export const inviteCodeOf = (value: string | undefined): string | null => {
  const raw = value?.trim();
  if (!raw) return null;
  if (raw.startsWith('openchamber://')) {
    const parsed = URL.parse(raw);
    const code = parsed?.host === 'join-account' ? parsed.searchParams.get('c') : null;
    if (!code) throw new TunnelCliError('Use a link from "Add a device to this account" on the Account page.', EXIT_CODE.USAGE_ERROR);
    return code;
  }
  if (!INVITE_CODE.test(raw)) throw new TunnelCliError('The invitation is 12 letters and digits, or the link shown with it.', EXIT_CODE.USAGE_ERROR);
  return raw;
};

const showQr = async (text: string) => {
  await import('qrcode-terminal').then((qrcode) => qrcode.default.generate(text, { small: true })).catch(() => undefined);
};

const LOGIN_NAMES = new Map([
  ['github', 'GitHub'], ['gitlab', 'GitLab'], ['gitea', 'Gitea'], ['forgejo', 'Forgejo'], ['linear', 'Linear'],
  ['chatgpt', 'ChatGPT'], ['openai', 'OpenAI'], ['xai', 'xAI'], ['opencode', 'OpenCode'], ['claude-code', 'Claude'],
]);

export function createHostCommand({ serveCommand, startupStatus = getStartupStatus, enableStartup = enableStartupService, checkOpenCode = async () => undefined }: HostDependencies) {
  return async function hostCommand(options: HostOptions = {}) {
    if (!resolveAccountApiUrl(process.env)) {
      throw new TunnelCliError("Unknown command 'host'.", EXIT_CODE.USAGE_ERROR);
    }
    if (isEnterpriseMode()) {
      throw new TunnelCliError("Your organization's policy turns off OpenChamber accounts on this computer, so it can't join an account as a machine.", EXIT_CODE.USAGE_ERROR);
    }
    const invite = inviteCodeOf(options.invite);
    const firstSync = options.firstSync ?? 'account';
    const human = !isJsonMode(options) && !isQuietMode(options);
    const emit = (event: JsonObject) => {
      if (isJsonMode(options)) process.stdout.write(`${JSON.stringify(event)}\n`);
    };

    if (human) clackIntro('OpenChamber host');
    const server = await ensureServer(options);
    emit({ event: 'server', port: server.port, started: server.started, startup: server.startup });
    if (human) {
      if (server.startup === 'enabled') logStatus('success', `OpenChamber runs on port ${server.port} and starts with this computer`);
      else if (server.started) logStatus('success', `Started OpenChamber on port ${server.port}`);
      else logStatus('info', `Using the OpenChamber already running on port ${server.port}`);
      if (server.startupMessage) logStatus('warning', '[STARTUP]', server.startupMessage);
    } else if (isQuietMode(options)) {
      process.stdout.write(`port ${server.port}\n`);
    }

    const spin = createSpinner(options);
    let spinning = false;
    const stopSpinner = () => {
      if (spinning) spin?.clear();
      spinning = false;
    };
    const startSpinner = (text: string) => {
      stopSpinner();
      spin?.start(text);
      spinning = Boolean(spin);
    };

    const onProgress = (progress: ProvisionProgress) => {
      if (progress.step !== 'done') emit({ ...progress, event: progress.step });
      if (isQuietMode(options)) {
        if (progress.step === 'sign-in') process.stdout.write(`sign-in ${progress.verificationUriComplete ?? progress.verificationUri} ${progress.userCode}\n`);
        if (progress.step === 'enrolment') process.stdout.write(progress.match ? `match ${progress.match}\n` : `enrol ${progress.code} ${progress.link}${progress.check ? ` ${progress.check}` : ''}\n`);
        return;
      }
      if (!human) return;
      switch (progress.step) {
        case 'sign-in':
          stopSpinner();
          note([
            `Open ${progress.verificationUriComplete ?? progress.verificationUri}`,
            `and confirm the code ${progress.userCode}.`,
            'Any browser works, a phone too: scan the code below.',
          ].join('\n'), 'Sign in to your account');
          void showQr(progress.verificationUriComplete ?? progress.verificationUri);
          startSpinner('Waiting for the sign-in to be approved');
          break;
        case 'signed-in':
          stopSpinner();
          logStatus('success', `Signed in as ${progress.email}`);
          startSpinner("Checking your account's synced data");
          break;
        case 'storage-not-set-up':
          stopSpinner();
          logStatus('warning', '[STORAGE]', 'Sync is not set up for this account yet. Set it up in Settings › Account on a computer you use. This command will wait.');
          startSpinner("Waiting for your account's synced data");
          break;
        case 'enrolment':
          stopSpinner();
          if (progress.match) {
            logStatus('info', `Pick ${progress.match.slice(0, 3)} ${progress.match.slice(3)} on the other device.`);
            if (!canPrompt(options)) logStatus('info', `Then confirm it here: open this machine's OpenChamber › Settings › Account and choose "I picked this code there", or run \`openchamber host\` in an interactive terminal to confirm in the terminal.`);
          } else if (invite) {
            logStatus('info', 'Asked to join with the invitation; the device that made it approves on its own.');
          } else {
            note([
              'Approve it on a device already in your account:',
              `  on a computer, paste ${progress.code} into its request in Settings › Account;`,
              '  on a phone, scan the code below with the camera or the OpenChamber app.',
              ...(progress.check ? [`A phone that opens the scan shows ${progress.check.slice(0, 3)} ${progress.check.slice(3)}, the same as here.`] : []),
            ].join('\n'), "Give this machine access to your account's synced data");
            void showQr(progress.link);
          }
          startSpinner('Waiting for approval');
          break;
        case 'keys-ready':
          stopSpinner();
          logStatus('success', 'This machine can read your synced data');
          startSpinner('Syncing settings, library and keys');
          break;
        case 'synced': {
          stopSpinner();
          const summary = progress.kinds.length > 0 ? 'Synced your settings, library and keys' : 'Nothing was synced to this machine';
          logStatus('success', `${summary}${progress.held > 0 ? `; ${progress.held} items wait for a project or a sign-in here` : ''}`);
          break;
        }
        case 'done':
          stopSpinner();
          break;
      }
    };

    const controller = new AbortController();
    const onSignal = () => controller.abort();
    process.once('SIGINT', onSignal);
    try {
      const provisionOptions: ProvisionOptions = {
        call: async (method, path, body) => {
          const request: Parameters<typeof requestJson>[2] = { method, timeoutMs: path.endsWith('/sync/now') ? 10 * 60_000 : 30_000, uiPassword: options.uiPassword };
          if (body) request.body = JSON.stringify(body);
          const { response, body: answer } = await requestJson(server.port, path, request);
          return { status: response.status, body: answer };
        },
        invitationFor: async () => invite,
        firstSync,
        signal: controller.signal,
        onProgress,
      };
      if (canPrompt(options)) {
        provisionOptions.confirmMatch = async (match: string) => {
          stopSpinner();
          const picked = await confirm({ message: `Did you pick ${match.slice(0, 3)} ${match.slice(3)} on the other device?` });
          if (isCancel(picked) || picked !== true) throw new ProvisionError('cancelled', 'Cancelled');
          startSpinner('Waiting for approval');
        };
      }
      const result = await provisionWithAccount(provisionOptions);
      stopSpinner();
      if (isJsonMode(options)) {
        printJson({ status: 'ok', port: server.port, accountId: result.accountId, email: result.email, logins: result.logins, syncOff: result.syncOff });
        return;
      }
      if (isQuietMode(options)) {
        for (const login of result.logins) process.stdout.write(`sign-in-here ${login.provider} ${login.label}\n`);
        process.stdout.write(`ready ${result.email}\n`);
        return;
      }
      if (result.syncOff) logStatus('warning', '[SYNC_OFF]', 'Account sync is turned off on this machine; nothing was copied.');
      if (result.logins.length > 0) {
        note([
          'These logins are not copied between machines. Sign in to them here too:',
          ...result.logins.map((login) => `  ${LOGIN_NAMES.get(login.provider) ?? login.provider}: ${login.label}`),
          `Open this machine's OpenChamber › Settings, or use My machines on another device.`,
        ].join('\n'), 'Sign in here too');
      }
      clackOutro(server.startup === 'off' && server.started
        ? 'Ready. This machine shows in My machines on your other devices. OpenChamber is running now but won\'t start by itself after a restart.'
        : 'Ready. This machine shows in My machines on your other devices.');
    } catch (error) {
      stopSpinner();
      if (error instanceof ProvisionError) {
        throw new TunnelCliError(error.message, EXIT_CODE.GENERAL_ERROR);
      }
      throw error;
    } finally {
      process.off('SIGINT', onSignal);
    }
  };

  async function ensureServer(options: HostOptions): Promise<{ port: number; started: boolean; startup: 'enabled' | 'already' | 'off'; startupMessage: string | null }> {
    const port = options.port ?? 3000;
    const running = await discoverRunningInstances();
    const existing = options.explicitPort ? running.find((entry) => entry.port === port) ?? null : running[0] ?? null;
    if (existing && await isServerHealthReady(existing.port, 2_000)) {
      return { port: existing.port, started: false, startup: 'off', startupMessage: startupTip() };
    }
    await checkOpenCode().catch(() => {
      throw new TunnelCliError('OpenCode is required on this machine. Install it and run `openchamber host` again; if it is installed, set OPENCODE_BINARY to its full path.', EXIT_CODE.GENERAL_ERROR);
    });
    if (options.startup !== false) {
      try {
        const status = startupStatus();
        if (status.supported && !status.enabled) {
          const enabled = enableStartup({ port, host: options.host, uiPassword: options.uiPassword });
          if (await waitForServerHealth(port, { timeoutMs: 60_000 })) {
            const linger = 'lingerEnabled' in enabled && enabled.lingerEnabled === false
              ? `User lingering is off; the service stops after logout. Run \`sudo loginctl enable-linger ${'lingerUser' in enabled && enabled.lingerUser ? enabled.lingerUser : '"$USER"'}\` to keep it running.`
              : null;
            return { port, started: true, startup: 'enabled', startupMessage: linger };
          }
        }
      } catch (error) {
        if (!isJsonMode(options) && !isQuietMode(options)) {
          clackLog.warn(`OpenChamber could not be set to start with this machine, so it runs now but won't come back after a restart (${error instanceof Error ? error.message : String(error)}).`);
        }
      }
    }
    await serveCommand({
      port,
      explicitPort: true,
      host: options.host,
      uiPassword: options.uiPassword,
      suppressUnsafePortWarning: true,
      suppressUiPasswordWarning: true,
      suppressStartupSummary: true,
      suppressQuietOutput: true,
    });
    if (!await waitForServerHealth(port, { timeoutMs: 60_000 })) {
      throw new TunnelCliError(`OpenChamber did not answer on port ${port}. See \`openchamber logs\`.`, EXIT_CODE.GENERAL_ERROR);
    }
    return { port, started: true, startup: 'off', startupMessage: options.startup === false ? null : startupTip() };
  }

  function startupTip() {
    try {
      const status = startupStatus();
      return status.supported && !status.enabled ? 'Run `openchamber startup enable` so this machine comes back after a restart.' : null;
    } catch {
      return null;
    }
  }
}
