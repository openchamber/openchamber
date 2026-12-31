import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { mutateDesktopSettings, parseJsonFileText } from './settings-writer.mjs';
import { createDesktopMachines } from './desktop-machines.mjs';
import { SshConnectAttempts, abortableDelay, loginSender, reconnectAfterDrop, waitLocalForwardReady } from './ssh-connect-attempts.mjs';
import { runBoundedSshOutput, sshSessionChildren, sshShutdownLimits } from './ssh-command-runner.mjs';
import { sshAddressOf } from '../host-shared/lib/nodes/windows.js';
import { createServerWatch, isLocalTunnelReachable } from './ssh-server-watch.mjs';
import {
  installRemoteOpenChamber,
  listRemoteOpenChambers,
  parseVersionToken,
  remoteHasBundledOpenCode,
  resolveRemoteTool,
  shellQuote,
  startRemoteOpenChamber,
} from '../host-shared/lib/ssh/remote-openchamber.js';

const LOCAL_HOST_ID = 'local';
const DEFAULT_CONNECTION_TIMEOUT_SEC = 60;
const DEFAULT_LOCAL_BIND_HOST = '127.0.0.1';
const DEFAULT_CONTROL_PERSIST_SEC = 300;
const MAX_LOG_LINES_PER_INSTANCE = 1200;

const IDENTITY_ATTEMPTS = 10;
const DIFFERENT_SERVER = 'A different OpenChamber answers at this address now';
const UNNAMED_SERVER = 'No OpenChamber answered at this address';

class DifferentServerError extends Error {}

const MONITOR_INITIAL_POLL_MS = 2000;
const MONITOR_STEADY_POLL_MS = 10000;
const MONITOR_STABILIZE_TICKS = 5;
const SSH_STATUS_EVENT = 'openchamber:ssh-instance-status';
const MAX_PROCESS_ERROR_CHARS = 2000;
const MAX_PROCESS_ERROR_CAPTURE_CHARS = MAX_PROCESS_ERROR_CHARS * 2;
const childProcessDiagnostics = new WeakMap();

const nowMillis = () => Date.now();

const hasGlobWildcard = (value) => /[*?]/.test(value);

const expandSshIncludeToken = (token, baseDir) => {
  const trimmed = String(token || '').trim();
  if (!trimmed) return [];

  const expandedHome = trimmed.startsWith('~/')
    ? path.join(os.homedir(), trimmed.slice(2))
    : (trimmed === '~' ? os.homedir() : trimmed);
  const resolved = path.isAbsolute(expandedHome)
    ? expandedHome
    : path.resolve(baseDir, expandedHome);

  if (!hasGlobWildcard(resolved)) {
    return fs.existsSync(resolved) ? [resolved] : [];
  }

  const dir = path.dirname(resolved);
  const namePattern = path.basename(resolved);
  if (hasGlobWildcard(dir) || !fs.existsSync(dir)) {
    return [];
  }

  const matcher = new RegExp(`^${namePattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.')}$`);

  try {
    return fs.readdirSync(dir)
      .filter((name) => matcher.test(name))
      .map((name) => path.join(dir, name))
      .filter((candidate) => fs.existsSync(candidate))
      .sort((left, right) => left.localeCompare(right));
  } catch {
    return [];
  }
};

const readJsonRoot = (settingsFilePath) => {
  try {
    const parsed = parseJsonFileText(fs.readFileSync(settingsFilePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const sanitizeBindHost = (raw) => {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return DEFAULT_LOCAL_BIND_HOST;
  return ['127.0.0.1', 'localhost', '0.0.0.0'].includes(trimmed) ? trimmed : DEFAULT_LOCAL_BIND_HOST;
};

const splitShellWords = (input) => {
  const tokens = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  const chars = [...String(input)];

  for (let index = 0; index < chars.length; index += 1) {
    const ch = chars[index];
    if (ch === '\\' && !inSingle) {
      index += 1;
      if (index < chars.length) current += chars[index];
      continue;
    }
    if (ch === '\'' && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (/\s/.test(ch) && !inSingle && !inDouble) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (inSingle || inDouble) {
    throw new Error('Unclosed quote in SSH command');
  }
  if (current) tokens.push(current);
  return tokens;
};

const isDisallowedPrimaryFlag = (token) => {
  return ['-M', '-S', '-O', '-N', '-t', '-T', '-f', '-G', '-W', '-v', '-V', '-q', '-n', '-s', '-e', '-E', '-g'].includes(token);
};

const hasDisallowedOOption = (value) => {
  const lower = String(value).trim().toLowerCase();
  return ['controlmaster', 'controlpath', 'controlpersist', 'batchmode', 'proxycommand'].some((prefix) => lower.startsWith(prefix));
};

const parseSshCommand = (raw) => {
  const tokens = splitShellWords(raw);
  if (tokens.length === 0) {
    throw new Error('SSH command is empty');
  }

  if (tokens[0] === 'ssh') {
    tokens.shift();
  }

  if (tokens.length === 0) {
    throw new Error('SSH command must include destination');
  }

  const allowedFlags = new Set(['-4', '-6', '-A', '-a', '-C', '-K', '-k', '-X', '-x', '-Y', '-y']);
  const allowedWithValues = ['-B', '-b', '-c', '-D', '-F', '-I', '-i', '-J', '-l', '-m', '-o', '-P', '-p', '-R'];

  const args = [];
  let destination = null;
  for (let index = 0; index < tokens.length;) {
    const token = tokens[index];
    if (destination) {
      throw new Error(`SSH command has unsupported trailing argument: ${token}`);
    }

    if (!token.startsWith('-')) {
      destination = token.trim();
      index += 1;
      continue;
    }

    if (isDisallowedPrimaryFlag(token)) {
      throw new Error(`SSH option ${token} is not allowed`);
    }

    if (allowedFlags.has(token)) {
      args.push(token);
      index += 1;
      continue;
    }

    let matched = false;
    for (const option of allowedWithValues) {
      if (token === option) {
        const value = tokens[index + 1];
        if (!value) {
          throw new Error(`SSH option ${option} requires a value`);
        }
        if (option === '-o' && hasDisallowedOOption(value)) {
          throw new Error(`SSH option -o ${value} is not allowed`);
        }
        args.push(token, value);
        index += 2;
        matched = true;
        break;
      }

      if (token.startsWith(option) && token.length > option.length) {
        const value = token.slice(option.length);
        if (option === '-o' && hasDisallowedOOption(value)) {
          throw new Error(`SSH option -o ${value} is not allowed`);
        }
        args.push(token);
        index += 1;
        matched = true;
        break;
      }
    }

    if (!matched) {
      throw new Error(`Unsupported SSH option: ${token}`);
    }
  }

  if (!destination) {
    throw new Error('SSH command must include destination');
  }

  return { destination, args };
};

const buildSshArgs = (parsed, preDestinationArgs = [], remoteCommand = null) => {
  const args = [...parsed.args, ...preDestinationArgs, parsed.destination];
  if (remoteCommand) args.push(remoteCommand);
  return args;
};

const askpassScriptContent = () => `#!/bin/bash
PROMPT="$1"
PROMPT_LOWER="$(printf '%s' "$PROMPT" | tr '[:upper:]' '[:lower:]')"

# A one-time code prompt may say "password" too ("One-time password:"), and
# the stored SSH password never answers it.
is_one_time_prompt() {
  case "$PROMPT_LOWER" in
    *one-time*|*"one time"*|otp*|*" otp"*|*"(otp"*) return 0 ;;
  esac
  return 1
}

if [[ -n "$OPENCHAMBER_SSH_ASKPASS_VALUE" ]]; then
  if [[ "$PROMPT_LOWER" == *"passphrase"* ]] || { [[ "$PROMPT_LOWER" == *"password"* ]] && ! is_one_time_prompt; }; then
    printf '%s\\n' "$OPENCHAMBER_SSH_ASKPASS_VALUE"
    exit 0
  fi
fi

DEFAULT_ANSWER=""
HIDDEN_INPUT="true"

if [[ "$PROMPT" == *"yes/no"* ]]; then
  DEFAULT_ANSWER="yes"
  HIDDEN_INPUT="false"
fi

if command -v osascript >/dev/null 2>&1; then
  /usr/bin/osascript <<'APPLESCRIPT' "$PROMPT" "$DEFAULT_ANSWER" "$HIDDEN_INPUT"
on run argv
  set promptText to item 1 of argv
  set defaultAnswer to item 2 of argv
  set hiddenInput to item 3 of argv

  try
    if hiddenInput is "true" then
      set response to display dialog promptText default answer defaultAnswer with hidden answer buttons {"Cancel", "OK"} default button "OK"
    else
      set response to display dialog promptText default answer defaultAnswer buttons {"Cancel", "OK"} default button "OK"
    end if
    return text returned of response
  on error
    error number -128
  end try
end run
APPLESCRIPT
  exit $?
fi

# DISPLAY=1 is the placeholder older OpenSSH needs to call askpass at all. It
# names no X server, so a dialog program must not see it: on Wayland an X11
# toolkit would try to open it and fail instead of using the real session.
if [[ "$DISPLAY" == "1" ]]; then
  unset DISPLAY
fi

has_graphical_session() {
  [[ -n "$WAYLAND_DISPLAY" || -n "$DISPLAY" ]]
}

# OpenSSH looks a bare SSH_ASKPASS name up on PATH, so this does too.
USER_ASKPASS=""
if [[ -n "$OPENCHAMBER_SSH_ASKPASS_FALLBACK" ]]; then
  USER_ASKPASS="$(type -P -- "$OPENCHAMBER_SSH_ASKPASS_FALLBACK" 2>/dev/null)"
fi
if [[ -n "$USER_ASKPASS" ]]; then
  exec "$USER_ASKPASS" "$PROMPT"
fi

if has_graphical_session && command -v zenity >/dev/null 2>&1; then
  if [[ "$HIDDEN_INPUT" == "true" ]]; then
    zenity --entry --title="OpenChamber SSH" --text="$PROMPT" --hide-text
  else
    zenity --entry --title="OpenChamber SSH" --text="$PROMPT" --entry-text="$DEFAULT_ANSWER"
  fi
  exit $?
fi

if has_graphical_session && command -v kdialog >/dev/null 2>&1; then
  if [[ "$HIDDEN_INPUT" == "true" ]]; then
    kdialog --title "OpenChamber SSH" --password "$PROMPT"
  else
    kdialog --title "OpenChamber SSH" --inputbox "$PROMPT" "$DEFAULT_ANSWER"
  fi
  exit $?
fi

printf '%s\\n' "$DEFAULT_ANSWER"
`;

const writeAskpassScript = async (scriptPath) => {
  await fsp.writeFile(scriptPath, askpassScriptContent(), { mode: 0o700 });
  await fsp.chmod(scriptPath, 0o700);
};

const windowsAskpassScriptContent = () => `$value = [Environment]::GetEnvironmentVariable('OPENCHAMBER_SSH_ASKPASS_VALUE')
if ($null -ne $value) {
  [Console]::Out.WriteLine($value)
}
`;

const windowsAskpassWrapperContent = (scriptName) => `@echo off\r
"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0${scriptName}"\r
`;

const sanitizeProcessDiagnostic = (value, secret = '') => {
  let sanitized = String(value || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
  if (secret) sanitized = sanitized.split(secret).join('[redacted]');
  if (sanitized.length > MAX_PROCESS_ERROR_CHARS) {
    sanitized = `${sanitized.slice(0, MAX_PROCESS_ERROR_CHARS - 3)}...`;
  }
  return sanitized;
};

const randomPortCandidate = (seed) => {
  let hash = 0;
  const source = `${seed}:${Date.now()}`;
  for (let index = 0; index < source.length; index += 1) {
    hash = ((hash << 5) - hash + source.charCodeAt(index)) | 0;
  }
  const base = 20000;
  const span = 30000;
  return base + Math.abs(hash % span);
};

const pickUnusedLocalPort = async () => {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => error ? reject(error) : resolve(port));
    });
    server.on('error', reject);
  });
};

const isLocalPortAvailable = async (bindHost, port) => {
  return await new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, bindHost, () => {
      server.close(() => resolve(true));
    });
  });
};

const parseProbeStatusLine = (line, prefix) => {
  if (!line || !line.startsWith(prefix)) return null;
  const value = Number.parseInt(line.slice(prefix.length).trim(), 10);
  return Number.isFinite(value) ? value : null;
};

const isAuthHttpStatus = (status) => status === 401 || status === 403;
const isLivenessHttpStatus = (status) => (status >= 200 && status <= 299) || isAuthHttpStatus(status);

export class ElectronSshManager {
  constructor(options) {
    this.settingsFilePath = options.settingsFilePath;
    this.store = options.store || createDesktopMachines({ settingsFilePath: options.settingsFilePath, sanitizeSshInstance: (instance) => this.sanitizeInstance(instance) }).sshStore;
    this.appVersion = options.appVersion;
    this.emit = options.emit;
    this.onForwardReady = options.onForwardReady || (() => {});
    this.platform = options.platform || process.platform;
    this.spawnProcess = options.spawn || spawn;
    this.logs = new Map();
    this.statuses = new Map();
    this.sessions = new Map();
    this.disconnecting = new Set();
    this.monitorTimers = new Map();
    this.reconnectAttempts = new Map();
    this.connectAttempts = new Map();
    this.connecting = new SshConnectAttempts();
    this.sshAuth = new WeakMap();
  }

  usesControlMaster() {
    return this.platform !== 'win32';
  }

  hiddenSpawnOptions() {
    return this.platform === 'win32' ? { windowsHide: true } : {};
  }

  authEnvironment(parsed) {
    const auth = this.sshAuth.get(parsed);
    if (!auth) return process.env;
    const userAskpass = (process.env.SSH_ASKPASS || '').trim();
    const env = {
      ...process.env,
      SSH_ASKPASS_REQUIRE: 'force',
      SSH_ASKPASS: auth.askpassPath,
      DISPLAY: process.env.DISPLAY || '1',
      ...(auth.sshPassword ? { OPENCHAMBER_SSH_ASKPASS_VALUE: auth.sshPassword.trim() } : {}),
    };
    if (userAskpass && userAskpass !== auth.askpassPath) env.OPENCHAMBER_SSH_ASKPASS_FALLBACK = userAskpass;
    return env;
  }

  independentConnectionArgs() {
    return [
      '-o', 'ControlMaster=no',
      '-o', 'ControlPath=none',
      '-o', 'StrictHostKeyChecking=accept-new',
    ];
  }

  trackSshProcess(child, parsed) {
    const diagnostics = { stderr: '', error: null, parsed };
    childProcessDiagnostics.set(child, diagnostics);
    const auth = this.sshAuth.get(parsed);
    auth?.children.add(child);
    child.stderr?.on('data', (chunk) => {
      diagnostics.stderr = `${diagnostics.stderr}${chunk.toString()}`.slice(-MAX_PROCESS_ERROR_CAPTURE_CHARS);
    });
    child.on('error', (error) => {
      diagnostics.error = error;
    });
    child.on('close', () => {
      auth?.children.delete(child);
    });
    return child;
  }

  processErrorDetail(child, fallback) {
    const diagnostics = childProcessDiagnostics.get(child);
    const auth = diagnostics ? this.sshAuth.get(diagnostics.parsed) : null;
    const detail = sanitizeProcessDiagnostic(
      diagnostics?.error instanceof Error ? diagnostics.error.message : diagnostics?.stderr,
      auth?.sshPassword,
    );
    return detail || fallback;
  }

  spawnSsh(parsed, preDestinationArgs, options, remoteCommand = null) {
    const child = this.spawnProcess('ssh', buildSshArgs(parsed, preDestinationArgs, remoteCommand), {
      ...options,
      ...this.hiddenSpawnOptions(),
      env: this.authEnvironment(parsed),
    });
    return this.trackSshProcess(child, parsed);
  }

  async runSshOutput(parsed, preDestinationArgs, remoteCommand = null, { timeoutMs } = {}) {
    return runBoundedSshOutput({
      spawnChild: () => this.trackSshProcess(this.spawnProcess('ssh', buildSshArgs(parsed, preDestinationArgs, remoteCommand), {
        stdio: ['ignore', 'pipe', 'pipe'],
        ...this.hiddenSpawnOptions(),
        env: this.authEnvironment(parsed),
      }), parsed),
      getErrorDetail: (child) => this.processErrorDetail(child, 'Failed to start SSH process'),
      sanitizeStderr: (text) => sanitizeProcessDiagnostic(text, this.sshAuth.get(parsed)?.sshPassword),
      maxCaptureChars: MAX_PROCESS_ERROR_CAPTURE_CHARS,
      timeoutMs,
      onTimeout: (child) => this.sshAuth.get(parsed)?.children.delete(child),
    });
  }

  async runRemoteCommand(parsed, controlPath, script, timeoutSec = DEFAULT_CONNECTION_TIMEOUT_SEC, { commandTimeoutMs } = {}) {
    const connectionArgs = this.usesControlMaster()
      ? ['-o', 'ControlMaster=no', '-o', `ControlPath=${controlPath}`]
      : this.independentConnectionArgs();
    const { code, stdout, stderr } = await this.runSshOutput(parsed, [
      ...connectionArgs,
      '-o', `ConnectTimeout=${timeoutSec}`,
      '-T',
    ], `sh -lc ${shellQuote(script)}`, { timeoutMs: commandTimeoutMs });
    if (code !== 0) {
      const auth = this.sshAuth.get(parsed);
      throw new Error(sanitizeProcessDiagnostic(stderr || stdout, auth?.sshPassword) || 'Remote command failed');
    }
    return stdout;
  }

  remoteRunner(parsed, controlPath, signal) {
    return async (script) => {
      signal?.throwIfAborted();
      return this.runRemoteCommand(parsed, controlPath, script);
    };
  }

  async controlMasterOperation(parsed, controlPath, op, opArgs = [], { timeoutMs } = {}) {
    return await this.runSshOutput(parsed, [
      '-o', 'ControlMaster=no',
      '-o', `ControlPath=${controlPath}`,
      '-o', 'BatchMode=yes',
      '-o', 'ConnectTimeout=3',
      '-O', op,
      ...opArgs,
    ], null, { timeoutMs });
  }

  async isControlMasterAlive(parsed, controlPath) {
    const { code } = await this.controlMasterOperation(parsed, controlPath, 'check');
    return code === 0;
  }

  async stopControlMasterBestEffort(parsed, controlPath, { timeoutMs } = {}) {
    if (!this.usesControlMaster()) return;
    try {
      await this.controlMasterOperation(parsed, controlPath, 'exit', [], { timeoutMs });
    } catch {
    }
  }

  async writeAskpassFiles(sessionDir, attempt) {
    if (this.platform === 'win32') {
      const scriptPath = path.join(sessionDir, `askpass-${attempt}.ps1`);
      const wrapperPath = path.join(sessionDir, `askpass-${attempt}.cmd`);
      try {
        await fsp.writeFile(scriptPath, windowsAskpassScriptContent());
        await fsp.writeFile(wrapperPath, windowsAskpassWrapperContent(path.basename(scriptPath)));
      } catch (error) {
        await this.removeAskpassFiles([scriptPath, wrapperPath]);
        throw error;
      }
      return { askpassPath: wrapperPath, cleanupPaths: [wrapperPath, scriptPath] };
    }

    const askpassPath = path.join(sessionDir, `askpass-${attempt}.sh`);
    await writeAskpassScript(askpassPath);
    return { askpassPath, cleanupPaths: [askpassPath] };
  }

  async removeAskpassFiles(paths) {
    await Promise.allSettled(paths.map((filePath) => fsp.rm(filePath, { force: true })));
  }

  appendLogWithLevel(id, level, message) {
    const line = `[${nowMillis()}] [${level}] ${message}`;
    const current = this.logs.get(id) || [];
    current.push(line);
    if (current.length > MAX_LOG_LINES_PER_INSTANCE) {
      current.splice(0, current.length - MAX_LOG_LINES_PER_INSTANCE);
    }
    this.logs.set(id, current);
  }

  appendLog(id, message) {
    this.appendLogWithLevel(id, 'INFO', message);
  }

  appendAttemptSeparator(id, connectAttempt, retryAttempt) {
    const scope = retryAttempt > 0 ? `retry ${retryAttempt}` : 'manual';
    this.appendLogWithLevel(id, 'INFO', `---------------- attempt #${connectAttempt} (${scope}) ----------------`);
  }

  statusSnapshotForInstance(id) {
    return this.statuses.get(id) || {
      id,
      phase: 'idle',
      detail: null,
      localUrl: null,
      localPort: null,
      remotePort: null,
      startedByUs: false,
      retryAttempt: 0,
      requiresUserAction: false,
      updatedAtMs: nowMillis(),
    };
  }

  isForwardedApiUrl(url, instanceId = null) {
    if (!url) return false;
    try {
      const origin = new URL(url).origin;
      const matches = (status) => status?.phase === 'ready' && status.localUrl === origin;
      if (instanceId) return Boolean(matches(this.statuses.get(instanceId)));
      for (const status of this.statuses.values()) {
        if (matches(status)) return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  setStatus(id, phase, detail = null, localUrl = null, localPort = null, remotePort = null, startedByUs = false, retryAttempt = 0, requiresUserAction = false) {
    const level = phase === 'error' ? 'ERROR' : (phase === 'degraded' ? 'WARN' : 'INFO');
    this.appendLogWithLevel(
      id,
      level,
      `phase=${JSON.stringify(phase)} detail=${detail || ''} retry=${retryAttempt} requires_user_action=${requiresUserAction}`,
    );

    const status = {
      id,
      phase,
      detail,
      localUrl,
      localPort,
      remotePort,
      startedByUs,
      retryAttempt,
      requiresUserAction,
      updatedAtMs: nowMillis(),
    };
    const wasReady = this.statuses.get(id)?.phase === 'ready';
    this.statuses.set(id, status);
    this.emit(SSH_STATUS_EVENT, status);
    if (phase === 'ready' && !wasReady) this.onForwardReady(id);
  }

  clearRetryAttempt(id) {
    this.reconnectAttempts.delete(id);
  }

  nextRetryAttempt(id) {
    const next = (this.reconnectAttempts.get(id) || 0) + 1;
    this.reconnectAttempts.set(id, next);
    return next;
  }

  currentRetryAttempt(id) {
    return this.reconnectAttempts.get(id) || 0;
  }

  nextConnectAttempt(id) {
    const next = (this.connectAttempts.get(id) || 0) + 1;
    this.connectAttempts.set(id, next);
    return next;
  }

  logsForInstance(id, limit = 200) {
    const lines = [...(this.logs.get(id) || [])];
    return limit > 0 && lines.length > limit ? lines.slice(-limit) : lines;
  }

  diagnosticLogSnapshots() {
    const ids = [...new Set([...this.logs.keys(), ...this.statuses.keys()])];
    const entries = ids.slice(-20).map((id) => {
      const status = this.statuses.get(id);
      return {
        lines: this.logsForInstance(id),
        phase: status?.phase,
        updatedAtMs: status?.updatedAtMs,
        retryAttempt: status?.retryAttempt,
        requiresUserAction: status?.requiresUserAction,
      };
    });
    return { entries, omittedSources: Math.max(0, ids.length - entries.length) };
  }

  clearLogsForInstance(id) {
    this.logs.delete(id);
  }

  parseSshConfigCandidates(filePath, source, visited = new Set()) {
    const resolvedPath = path.resolve(filePath);
    if (visited.has(resolvedPath) || !fs.existsSync(resolvedPath)) return [];
    visited.add(resolvedPath);

    const content = fs.readFileSync(resolvedPath, 'utf8');
    const candidates = [];
    const baseDir = path.dirname(resolvedPath);
    for (const line of content.split(/\r?\n/)) {
      const trimmed = (line.split('#')[0] || '').trim();
      if (!trimmed) continue;

      if (/^include(?:\s|$)/i.test(trimmed)) {
        const includeExpr = trimmed.replace(/^include\s+/i, '').trim();
        if (!includeExpr) continue;
        let includeTokens = [];
        try {
          includeTokens = splitShellWords(includeExpr);
        } catch {
          includeTokens = includeExpr.split(/\s+/).filter(Boolean);
        }
        for (const includeToken of includeTokens) {
          const includePaths = expandSshIncludeToken(includeToken, baseDir);
          for (const includePath of includePaths) {
            candidates.push(...this.parseSshConfigCandidates(includePath, source, visited));
          }
        }
        continue;
      }

      if (!/^host(?:\s|$)/i.test(trimmed)) continue;
      const rest = trimmed.replace(/^host\s+/i, '').trim();
      if (!rest) continue;
      for (const token of rest.split(/\s+/)) {
        const host = token.trim();
        if (!host || host.startsWith('!') || host === '*') continue;
        candidates.push({
          host,
          pattern: /[*?]/.test(host),
          source,
          sshCommand: `ssh ${host}`,
        });
      }
    }
    return candidates;
  }

  async importHosts() {
    const candidates = [
      ...this.parseSshConfigCandidates(path.join(os.homedir(), '.ssh', 'config'), 'user'),
      ...this.parseSshConfigCandidates('/etc/ssh/ssh_config', 'global'),
    ];
    const seen = new Set();
    return candidates
      .filter((item) => !seen.has(item.host) && seen.add(item.host))
      .sort((left, right) => left.host.localeCompare(right.host));
  }

  readInstances() {
    return { instances: this.store.readInstances() };
  }

  async setInstances(config) {
    const instances = Array.isArray(config?.instances) ? config.instances.map((instance) => this.sanitizeInstance(instance)) : [];
    const previousSshIds = new Set(this.store.readInstances().map((entry) => entry.id));
    await this.store.setInstances(instances);
    const nextIds = new Set(instances.map((instance) => instance.id));
    const root = readJsonRoot(this.settingsFilePath);
    if (typeof root.desktopDefaultHostId === 'string' && previousSshIds.has(root.desktopDefaultHostId) && !nextIds.has(root.desktopDefaultHostId)) {
      await mutateDesktopSettings(this.settingsFilePath, (current) => {
        current.desktopDefaultHostId = LOCAL_HOST_ID;
      });
    }
  }

  sanitizeStoredSecret(secret) {
    if (!secret || typeof secret !== 'object') return undefined;
    return {
      enabled: Boolean(secret.enabled),
      store: secret.store === 'settings' ? 'settings' : 'never',
      ...(typeof secret.value === 'string' && secret.value.trim() ? { value: secret.value } : {}),
    };
  }

  sanitizeForward(forward) {
    const id = typeof forward?.id === 'string' ? forward.id.trim() : '';
    if (!id) return null;
    const type = forward?.type === 'remote' || forward?.type === 'dynamic' ? forward.type : 'local';
    const normalized = {
      id,
      enabled: forward?.enabled !== false,
      type,
      ...(forward?.localHost ? { localHost: sanitizeBindHost(forward.localHost) } : {}),
      ...(Number.isFinite(forward?.localPort) ? { localPort: Number(forward.localPort) } : {}),
      ...(forward?.remoteHost ? { remoteHost: String(forward.remoteHost).trim() || '127.0.0.1' } : {}),
      ...(Number.isFinite(forward?.remotePort) ? { remotePort: Number(forward.remotePort) } : {}),
    };

    if (type === 'local' || type === 'remote') {
      if (!normalized.localPort || !normalized.remotePort) return null;
      normalized.remoteHost = normalized.remoteHost || '127.0.0.1';
      normalized.localHost = normalized.localHost || '127.0.0.1';
    }
    if (type === 'dynamic' && !normalized.localPort) {
      return null;
    }
    return normalized;
  }

  sanitizeInstance(instance) {
    const id = typeof instance?.id === 'string' ? instance.id.trim() : '';
    const sshCommand = typeof instance?.sshCommand === 'string' ? instance.sshCommand.trim() : '';
    if (!id || id === LOCAL_HOST_ID) {
      throw new Error('SSH instance id is required');
    }
    if (!sshCommand) {
      throw new Error('SSH command is required');
    }

    const parsed = parseSshCommand(sshCommand);
    const seen = new Set();
    const portForwards = Array.isArray(instance?.portForwards)
      ? instance.portForwards
          .map((forward) => this.sanitizeForward(forward))
          .filter((forward) => forward && !seen.has(forward.id) && seen.add(forward.id))
      : [];

    return {
      id,
      ...(typeof instance?.nickname === 'string' && instance.nickname.trim() ? { nickname: instance.nickname.trim() } : {}),
      sshCommand,
      sshParsed: parsed,
      connectionTimeoutSec: Number.isFinite(instance?.connectionTimeoutSec) && Number(instance.connectionTimeoutSec) > 0
        ? Number(instance.connectionTimeoutSec)
        : DEFAULT_CONNECTION_TIMEOUT_SEC,
      remoteOpenchamber: {
        mode: instance?.remoteOpenchamber?.mode === 'external' ? 'external' : 'managed',
        keepRunning: instance?.remoteOpenchamber?.keepRunning !== false,
        ...(Number.isFinite(instance?.remoteOpenchamber?.preferredPort) ? { preferredPort: Number(instance.remoteOpenchamber.preferredPort) } : {}),
        installMethod: ['auto', 'npm', 'bun'].includes(instance?.remoteOpenchamber?.installMethod)
          ? instance.remoteOpenchamber.installMethod
          : 'auto',
        bindHost: instance?.remoteOpenchamber?.bindHost === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1',
        uploadBundleOverSsh: Boolean(instance?.remoteOpenchamber?.uploadBundleOverSsh),
      },
      localForward: {
        bindHost: sanitizeBindHost(instance?.localForward?.bindHost),
        ...(Number.isFinite(instance?.localForward?.preferredLocalPort) ? { preferredLocalPort: Number(instance.localForward.preferredLocalPort) } : {}),
      },
      auth: {
        ...(this.sanitizeStoredSecret(instance?.auth?.sshPassword) ? { sshPassword: this.sanitizeStoredSecret(instance.auth.sshPassword) } : {}),
        ...(this.sanitizeStoredSecret(instance?.auth?.openchamberPassword) ? { openchamberPassword: this.sanitizeStoredSecret(instance.auth.openchamberPassword) } : {}),
      },
      portForwards,
    };
  }

  async updateHostRuntime(instanceId, label, localUrl, clientToken = '', serverId = '') {
    await this.store.updateHostRuntime(instanceId, label, localUrl, typeof clientToken === 'string' ? clientToken : '', serverId);
  }

  async issueClientToken(localUrl, openchamberPassword, { serverId = '', signal = new AbortController().signal } = {}) {
    const password = typeof openchamberPassword === 'string' ? openchamberPassword.trim() : '';
    if (!password) return { token: '' };

    const send = await loginSender(serverId, signal);
    const loginResponse = await send(new URL('/auth/session', `${localUrl}/`).toString(), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        password,
        trustDevice: true,
        issueClientToken: true,
        clientLabel: 'OpenChamber Desktop SSH',
      }),
    });
    if (!loginResponse.ok) {
      throw new Error(`Configured OpenChamber UI password was rejected by forwarded server (status ${loginResponse.status})`);
    }

    const payload = await loginResponse.json().catch(() => null);
    const token = typeof payload?.clientToken === 'string' ? payload.clientToken.trim() : '';
    if (token) return { token, serverId: payload.serverId };

    const cookie = this.extractCookieHeader(loginResponse);
    if (!cookie) return { token: '' };

    const tokenResponse = await send(new URL('/api/client-auth/clients', `${localUrl}/`).toString(), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ label: 'OpenChamber Desktop SSH' }),
    });
    if (!tokenResponse.ok) return { token: '' };
    const tokenPayload = await tokenResponse.json().catch(() => null);
    return { token: typeof tokenPayload?.token === 'string' ? tokenPayload.token.trim() : '', serverId: tokenPayload?.serverId };
  }

  extractCookieHeader(response) {
    const getSetCookie = typeof response.headers?.getSetCookie === 'function'
      ? response.headers.getSetCookie.bind(response.headers)
      : null;
    const cookies = getSetCookie ? getSetCookie() : [];
    const rawCookies = cookies.length > 0
      ? cookies
      : String(response.headers?.get?.('set-cookie') || '').split(/,(?=\s*[^;,=]+=[^;,]+)/);
    return rawCookies
      .map((cookie) => String(cookie || '').split(';')[0].trim())
      .filter(Boolean)
      .join('; ');
  }

  async persistLocalPort(instanceId, localPort) {
    await this.store.persistLocalPort(instanceId, localPort);
  }

  async dumpSshConfig(destination, args) {
    const { code, stdout, stderr } = await this.runSshOutput({ destination, args }, ['-G']);
    if (code !== 0) {
      throw new Error(stderr.trim() || 'Failed to resolve SSH config');
    }
    return stdout;
  }

  connectedSshParsed(id) {
    return this.sessions.get(id)?.parsed ?? null;
  }

  ensureSessionDir(id) {
    const base = path.join(path.dirname(this.settingsFilePath), 'ssh', id);
    fs.mkdirSync(base, { recursive: true });
    return base;
  }

  controlPathForInstance(id, attempt) {
    let hash = 0;
    for (const char of id) {
      hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0;
    }
    return path.join(os.tmpdir(), `ocssh-${Math.abs(hash).toString(16)}-${attempt}.sock`);
  }

  async spawnMasterProcess(parsed, controlPath) {
    return this.spawnSsh(parsed, [
      '-o', 'ControlMaster=yes',
      '-o', `ControlPath=${controlPath}`,
      '-o', `ControlPersist=${DEFAULT_CONTROL_PERSIST_SEC}`,
      '-N',
    ], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  async waitForMasterReady(parsed, controlPath, timeoutSec, master, signal) {
    const deadline = Date.now() + (timeoutSec * 1000);
    let pollMs = 250;
    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      const { code } = await this.runSshOutput(parsed, [
        '-o', 'ControlMaster=no',
        '-o', `ControlPath=${controlPath}`,
        '-O', 'check',
      ]);
      if (code === 0) return;

      const exited = master.exitCode;
      if (typeof exited === 'number') {
        throw new Error(this.processErrorDetail(master, 'SSH master process exited before ready'));
      }
      const spawnError = childProcessDiagnostics.get(master)?.error;
      if (spawnError) throw new Error(this.processErrorDetail(master, 'Failed to start SSH master process'));
      await abortableDelay(pollMs, signal);
      pollMs = Math.min(pollMs * 2, 2000);
    }
    throw new Error('SSH ControlMaster connection timed out');
  }

  configuredOpenChamberPassword(instance) {
    const secret = instance?.auth?.openchamberPassword;
    return secret?.enabled && typeof secret.value === 'string' && secret.value.trim() ? secret.value.trim() : null;
  }

  async resolveRemoteTool(parsed, controlPath, commandName, extraCandidates = [], signal) {
    return resolveRemoteTool(this.remoteRunner(parsed, controlPath, signal), commandName, extraCandidates);
  }

  async remoteOpenChamberCandidates(parsed, controlPath, signal) {
    return listRemoteOpenChambers(this.remoteRunner(parsed, controlPath, signal));
  }

  async installOpenChamberManaged(parsed, controlPath, version, preferred, signal) {
    await installRemoteOpenChamber(
      this.remoteRunner(parsed, controlPath, signal),
      `@openchamber/web@${version}`,
      preferred,
      (name, extra) => this.resolveRemoteTool(parsed, controlPath, name, extra, signal),
    );
  }

  async probeRemoteSystemInfo(parsed, controlPath, port, openchamberPassword, signal, serverId = '') {
    return (await this.probeRemoteServer(parsed, controlPath, port, openchamberPassword, { signal, serverId })).info;
  }

  async probeRemoteServer(parsed, controlPath, port, openchamberPassword, { environmentPassword = false, signal, serverId = '' } = {}) {
    const authRequest = `curl -sS --max-time 3 -o /dev/null --write-out '%{http_code}' -c "$COOKIE_FILE"`;
    let authCommand = null;
    if (openchamberPassword) {
      authCommand = `${authRequest} -H 'content-type: application/json' --data ${shellQuote(JSON.stringify({ password: openchamberPassword }))} http://127.0.0.1:${port}/auth/session`;
    } else if (environmentPassword) {
      authCommand = `[ -n "$OPENCHAMBER_UI_PASSWORD" ] && printf '%s' "$OPENCHAMBER_UI_PASSWORD" | ${authRequest} --data-urlencode password@- http://127.0.0.1:${port}/auth/session`;
    }
    const checksIdentity = Boolean(serverId && authCommand);
    const readIdentity = checksIdentity
      ? `SERVER_ID=''; if command -v curl >/dev/null 2>&1; then TRIES=0; while [ $TRIES -lt ${IDENTITY_ATTEMPTS} ]; do HEALTH="$(curl -sS --max-time 10 http://127.0.0.1:${port}/health)" || break; SERVER_ID="$(printf '%s' "$HEALTH" | tr -d '\\n' | sed -n 's/.*"serverId"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p')"; [ -z "$SERVER_ID" ] || break; TRIES=$((TRIES+1)); sleep 1; done; else SERVER_ID=${shellQuote(serverId)}; fi; `
      : '';
    const authCondition = checksIdentity ? `[ "$SERVER_ID" = ${shellQuote(serverId)} ]` : `[ "${authCommand ? '1' : '0'}" = "1" ]`;
    const printIdentity = checksIdentity ? `printf 'SERVER_ID=%s\\n' "$SERVER_ID"; ` : '';
    const script = `${readIdentity}AUTH_STATUS=0; INFO_STATUS=0; HEALTH_STATUS=0; BODY_FILE="$(mktemp)"; COOKIE_FILE="$(mktemp)"; cleanup(){ rm -f "$BODY_FILE" "$COOKIE_FILE"; }; trap cleanup EXIT; if command -v curl >/dev/null 2>&1; then if ${authCondition}; then AUTH_STATUS="$(${authCommand || 'true'} || true)"; if [ "$AUTH_STATUS" = "200" ]; then INFO_STATUS="$(curl -sS --max-time 3 -b "$COOKIE_FILE" -o "$BODY_FILE" --write-out '%{http_code}' http://127.0.0.1:${port}/api/system/info || true)"; else INFO_STATUS="$(curl -sS --max-time 3 -o "$BODY_FILE" --write-out '%{http_code}' http://127.0.0.1:${port}/api/system/info || true)"; fi; else INFO_STATUS="$(curl -sS --max-time 3 -o "$BODY_FILE" --write-out '%{http_code}' http://127.0.0.1:${port}/api/system/info || true)"; fi; HEALTH_STATUS="$(curl -sS --max-time 3 -o /dev/null --write-out '%{http_code}' http://127.0.0.1:${port}/health || true)"; elif command -v wget >/dev/null 2>&1; then wget -qO "$BODY_FILE" http://127.0.0.1:${port}/api/system/info >/dev/null 2>&1; if [ $? -eq 0 ]; then INFO_STATUS=200; fi; wget -qO- http://127.0.0.1:${port}/health >/dev/null 2>&1; if [ $? -eq 0 ]; then HEALTH_STATUS=200; fi; else exit 127; fi; printf 'INFO_STATUS=%s\\nAUTH_STATUS=%s\\nHEALTH_STATUS=%s\\n' "$INFO_STATUS" "$AUTH_STATUS" "$HEALTH_STATUS"; ${printIdentity}cat "$BODY_FILE" 2>/dev/null || true`;
    const output = await this.remoteRunner(parsed, controlPath, signal)(script);
    const lines = output.split(/\r?\n/);
    const infoStatus = parseProbeStatusLine(lines[0], 'INFO_STATUS=') || 0;
    const authStatus = parseProbeStatusLine(lines[1], 'AUTH_STATUS=') || 0;
    const healthStatus = parseProbeStatusLine(lines[2], 'HEALTH_STATUS=') || 0;
    const answering = checksIdentity ? (lines[3] ?? '').replace(/^SERVER_ID=/, '').trim() : serverId;
    const body = lines.slice(checksIdentity ? 4 : 3).join('\n');
    const passwordAccepted = authStatus === 200;

    if (answering && answering !== serverId) throw new DifferentServerError(DIFFERENT_SERVER);
    if (checksIdentity && !answering && (isLivenessHttpStatus(infoStatus) || isLivenessHttpStatus(healthStatus))) throw new Error(UNNAMED_SERVER);

    if (isLivenessHttpStatus(infoStatus)) {
      if (isAuthHttpStatus(infoStatus)) {
        if (openchamberPassword && authStatus !== 200) {
          throw new Error(`Remote OpenChamber requires UI authentication and configured password was rejected (auth status ${authStatus})`);
        }
        if (isLivenessHttpStatus(healthStatus)) return { info: {}, passwordAccepted, authStatus };
        throw new Error('Remote OpenChamber requires UI authentication on /api/system/info; configure OpenChamber UI password');
      }
    } else if (isLivenessHttpStatus(healthStatus)) {
      return { info: {}, passwordAccepted, authStatus };
    } else {
      throw new Error(`Remote OpenChamber probe failed (info status ${infoStatus}, health status ${healthStatus})`);
    }

    try {
      return { info: JSON.parse(body), passwordAccepted, authStatus };
    } catch {
      return { info: {}, passwordAccepted, authStatus };
    }
  }

  async remoteServerRunning(parsed, controlPath, port, openchamberPassword, signal, serverId = '') {
    try {
      await this.probeRemoteSystemInfo(parsed, controlPath, port, openchamberPassword, signal, serverId);
      return true;
    } catch (error) {
      if (error instanceof DifferentServerError) throw error;
      return false;
    }
  }

  async remoteHasBundledOpenCode(parsed, controlPath, binPath, signal) {
    return remoteHasBundledOpenCode(this.remoteRunner(parsed, controlPath, signal), binPath);
  }

  async startRemoteServerManaged(parsed, controlPath, instance, desiredPort, binPath, signal) {
    return startRemoteOpenChamber(this.remoteRunner(parsed, controlPath, signal), {
      binPath,
      port: desiredPort,
      bindHost: instance.remoteOpenchamber?.bindHost === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1',
      password: this.configuredOpenChamberPassword(instance),
    }, {
      resolveTool: (name, extra) => this.resolveRemoteTool(parsed, controlPath, name, extra, signal),
      hasBundledOpenCode: (path) => this.remoteHasBundledOpenCode(parsed, controlPath, path, signal),
    });
  }

  async stopRemoteServerBestEffort(parsed, controlPath, remotePort, remoteBinPath, { timeoutMs } = {}) {
    if (!remoteBinPath || timeoutMs === 0) return;
    try {
      await this.runRemoteCommand(parsed, controlPath, `${shellQuote(remoteBinPath)} stop --port ${remotePort}`, timeoutMs && Math.ceil(timeoutMs / 1000), { commandTimeoutMs: timeoutMs });
    } catch {
    }
  }

  // external: #4132 ControlMaster owns the listener; -O forward reports forwarding status while a -N -L client can report an unrelated shell exit.
  async spawnMainForward(parsed, controlPath, bindHost, localPort, remotePort) {
    const forwardSpec = `${bindHost}:${localPort}:127.0.0.1:${remotePort}`;
    if (this.usesControlMaster()) {
      const { code, stdout, stderr } = await this.controlMasterOperation(parsed, controlPath, 'forward', ['-L', forwardSpec]);
      if (code !== 0) {
        throw new Error((stderr || stdout).trim() || `Failed to start main port forward (status: ${code})`);
      }
      return null;
    }
    return this.spawnSsh(parsed, [
      ...this.independentConnectionArgs(),
      '-o', 'ExitOnForwardFailure=yes',
      '-N',
      '-L', forwardSpec,
    ], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
  }

  async spawnExtraForward(parsed, controlPath, forward) {
    const args = this.usesControlMaster()
      ? ['-o', 'ControlMaster=no', '-o', `ControlPath=${controlPath}`, '-O', 'forward']
      : [...this.independentConnectionArgs(), '-o', 'ExitOnForwardFailure=yes', '-N'];
    if (forward.type === 'local') {
      args.push('-L', `${forward.localHost || '127.0.0.1'}:${forward.localPort}:${forward.remoteHost || '127.0.0.1'}:${forward.remotePort}`);
    } else if (forward.type === 'remote') {
      args.push('-R', `${forward.remoteHost || '127.0.0.1'}:${forward.remotePort}:${forward.localHost || '127.0.0.1'}:${forward.localPort}`);
    } else {
      args.push('-D', `${forward.localHost || '127.0.0.1'}:${forward.localPort}`);
    }
    if (!this.usesControlMaster()) {
      const child = this.spawnSsh(parsed, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (typeof child.exitCode === 'number' || childProcessDiagnostics.get(child)?.error) {
        throw new Error(this.processErrorDetail(child, `Failed to configure extra SSH forward ${forward.id}`));
      }
      return child;
    }

    const { code, stdout, stderr } = await this.runSshOutput(parsed, args);
    if (code !== 0) {
      throw new Error((stderr || stdout || `Failed to configure extra SSH forward ${forward.id}`).trim());
    }
    return null;
  }

  async listRemoteServers(parsed, controlPath, binPath) {
    const output = await this.runRemoteCommand(parsed, controlPath, `${shellQuote(binPath)} status --json`);
    const payload = JSON.parse(output.slice(output.indexOf('{')));
    return payload.instances
      .filter((entry) => entry.runtime === 'cli' && Number.isInteger(entry.port))
      .map((entry) => ({
        port: entry.port,
        launchMode: entry.launchMode,
        bindHost: entry.bindHost ?? null,
        passwordProtected: entry.passwordProtected ?? null,
      }));
  }

  async adoptRunningRemoteServer(instance, parsed, controlPath, binPath, signal) {
    const password = this.configuredOpenChamberPassword(instance);
    const preferredPort = instance.remoteOpenchamber.preferredPort || null;
    const wantsNetwork = instance.remoteOpenchamber.bindHost === '0.0.0.0';

    let servers = [];
    try {
      servers = await this.listRemoteServers(parsed, controlPath, binPath);
    } catch (error) {
      this.appendLogWithLevel(instance.id, 'WARN', `Could not list OpenChamber servers on the remote host; an already running one will not be reused: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (preferredPort) {
      servers = [servers.find((server) => server.port === preferredPort) || { port: preferredPort, launchMode: null, bindHost: null, passwordProtected: null }];
    }

    for (const server of servers) {
      const checksPassword = Boolean(password) || server.passwordProtected === true;
      let probe;
      try {
        probe = await this.probeRemoteServer(parsed, controlPath, server.port, password, { environmentPassword: !password && checksPassword, signal, serverId: instance.serverId });
        signal?.throwIfAborted();
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof DifferentServerError && server.port === preferredPort) throw error;
        this.appendLogWithLevel(instance.id, 'INFO', `Not reusing the server on remote port ${server.port}: ${sanitizeProcessDiagnostic(error instanceof Error ? error.message : String(error), password)}`);
        continue;
      }
      const passwordFits = checksPassword ? probe.passwordAccepted : true;
      if (!passwordFits) {
        this.appendLogWithLevel(instance.id, 'INFO', `Not reusing the server on remote port ${server.port}: it does not take this instance's UI password (auth status ${probe.authStatus})`);
        continue;
      }
      const { info } = probe;
      const adopted = { port: server.port, daemon: server.launchMode === 'daemon' };
      const runningVersion = parseVersionToken(info.openchamberVersion || '');
      const otherVersion = Boolean(runningVersion) && runningVersion !== this.appVersion;
      const bindFits = !server.bindHost || (wantsNetwork ? server.bindHost === '0.0.0.0' : ['127.0.0.1', '::1', 'localhost'].includes(server.bindHost));
      if (!otherVersion && bindFits) {
        return adopted;
      }
      if (!adopted.daemon) {
        if (server.port === preferredPort) return adopted;
        this.appendLogWithLevel(instance.id, 'INFO', `Not reusing the server on remote port ${server.port}: it runs in the foreground with another version or bind address and is left to its process manager`);
        continue;
      }
      this.appendLogWithLevel(instance.id, 'INFO', `Replacing the managed server on remote port ${server.port}: ${otherVersion ? `it runs OpenChamber ${runningVersion}` : `it is bound to ${server.bindHost}`}`);
      await this.stopRemoteServerBestEffort(parsed, controlPath, server.port, binPath);
      if (await this.remoteServerRunning(parsed, controlPath, server.port, password, signal, instance.serverId)) {
        this.appendLogWithLevel(instance.id, 'WARN', `The managed server on remote port ${server.port} did not stop and keeps running`);
        if (server.port === preferredPort) return adopted;
      }
    }
    return null;
  }

  async ensureRemoteServer(instance, parsed, controlPath, signal) {
    if (instance.remoteOpenchamber.mode === 'external') {
      if (!instance.remoteOpenchamber.preferredPort) {
        throw new Error('External mode requires a preferred remote OpenChamber port');
      }
      const port = instance.remoteOpenchamber.preferredPort;
      this.setStatus(instance.id, 'server_detecting', 'Probing external OpenChamber server', null, null, port, false, 0, false);
      await this.probeRemoteSystemInfo(parsed, controlPath, port, this.configuredOpenChamberPassword(instance), signal, instance.serverId);
      return { remotePort: port, startedByUs: false, ownsRemoteServer: false, remoteBinPath: null };
    }

    this.setStatus(instance.id, 'remote_probe', 'Checking remote OpenChamber installation');
    const installed = await this.remoteOpenChamberCandidates(parsed, controlPath, signal);
    let binary = installed.find((candidate) => candidate.version === this.appVersion) || null;
    signal?.throwIfAborted();

    if (!binary) {
      const existing = installed[0] || null;
      if (existing) {
        this.setStatus(instance.id, 'updating', `Updating remote OpenChamber from ${existing.version || 'unknown'} to ${this.appVersion}`);
      } else {
        this.setStatus(instance.id, 'installing', 'Installing OpenChamber on remote host');
      }
      await this.installOpenChamberManaged(parsed, controlPath, this.appVersion, instance.remoteOpenchamber.installMethod, signal);

      const afterInstall = await this.remoteOpenChamberCandidates(parsed, controlPath, signal);
      signal?.throwIfAborted();
      binary = afterInstall.find((candidate) => candidate.version === this.appVersion) || afterInstall[0] || existing;
      if (!binary) {
        throw new Error('OpenChamber was installed on the remote host but no openchamber binary could be found');
      }
    }

    this.setStatus(instance.id, 'server_detecting', 'Detecting managed OpenChamber server');
    const adopted = await this.adoptRunningRemoteServer(instance, parsed, controlPath, binary.binPath, signal);
    signal?.throwIfAborted();
    let remotePort = adopted?.port || null;
    let startedByUs = false;
    if (!remotePort) {
      this.setStatus(instance.id, 'server_starting', 'Starting managed OpenChamber server');
      const desiredPort = instance.remoteOpenchamber.preferredPort || randomPortCandidate(instance.id);
      remotePort = await this.startRemoteServerManaged(parsed, controlPath, instance, desiredPort, binary.binPath, signal);
      signal?.throwIfAborted();
      startedByUs = true;
    }
    if (!(await this.remoteServerRunning(parsed, controlPath, remotePort, this.configuredOpenChamberPassword(instance), signal, instance.serverId))) {
      throw new Error('Managed OpenChamber server failed to become reachable');
    }
    return { remotePort, startedByUs, ownsRemoteServer: startedByUs || adopted?.daemon === true, remoteBinPath: binary.binPath };
  }

  async disconnectInternal(id, reportIdle, { remoteStopDeadlineAt } = {}) {
    const timer = this.monitorTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.monitorTimers.delete(id);
    }

    const session = this.sessions.get(id);
    this.sessions.delete(id);

    if (session) {
      this.disconnecting.add(session);
      const limits = sshShutdownLimits(remoteStopDeadlineAt);
      if (session.ownsRemoteServer && session.remotePort && session.instance.remoteOpenchamber.mode === 'managed' && !session.instance.remoteOpenchamber.keepRunning) {
        await this.stopRemoteServerBestEffort(session.parsed, session.controlPath, session.remotePort, session.remoteBinPath, { timeoutMs: limits.remoteStop() });
      }
      await this.stopControlMasterBestEffort(session.parsed, session.controlPath, { timeoutMs: limits.masterExit() });
      for (const child of sshSessionChildren(session, this.sshAuth.get(session.parsed))) {
        try {
          child.kill('SIGTERM');
        } catch {
        }
      }
      try {
        await fsp.rm(session.controlPath, { force: true });
      } catch {
      }
      await this.removeAskpassFiles(session.askpassCleanupPaths);
      this.sshAuth.delete(session.parsed);
      this.disconnecting.delete(session);
    }

    this.clearRetryAttempt(id);
    if (reportIdle && !this.connecting.has(id) && !this.sessions.has(id)) {
      this.setStatus(id, 'idle', null, null, null, null, false, 0, false);
    }
  }

  async connectBlocking(instance, signal, attempt) {
    const id = instance.id;
    await this.disconnectInternal(id, false);
    signal.throwIfAborted();
    this.setStatus(id, 'config_resolved', 'Resolving SSH command');
    const parsed = instance.sshParsed;
    await this.dumpSshConfig(parsed.destination, parsed.args);
    signal.throwIfAborted();

    this.setStatus(id, 'auth_check', 'Checking SSH connectivity');
    const sessionDir = this.ensureSessionDir(id);
    const controlPath = this.controlPathForInstance(id, attempt);
    try { await fsp.rm(controlPath, { force: true }); } catch {}
    const { askpassPath, cleanupPaths: askpassCleanupPaths } = await this.writeAskpassFiles(sessionDir, attempt);
    if (signal.aborted) await this.removeAskpassFiles(askpassCleanupPaths);
    signal.throwIfAborted();
    const sshPassword = instance.auth?.sshPassword?.enabled ? instance.auth.sshPassword.value?.trim() : null;
    this.sshAuth.set(parsed, { askpassPath, sshPassword, children: new Set() });
    const session = {
      instance,
      parsed,
      controlPath,
      askpassCleanupPaths,
      localPort: null,
      remotePort: null,
      ownsRemoteServer: false,
      master: null,
      mainForward: null,
      extraForwards: [],
    };
    this.sessions.set(id, session);

    this.setStatus(id, 'master_connecting', this.usesControlMaster() ? 'Establishing SSH ControlMaster' : 'Checking SSH connectivity');
    if (this.usesControlMaster()) {
      session.master = await this.spawnMasterProcess(parsed, controlPath);
      await this.waitForMasterReady(parsed, controlPath, instance.connectionTimeoutSec, session.master, signal);
    }
    signal.throwIfAborted();

    this.setStatus(id, 'remote_probe', 'Probing remote platform');
    const remoteOs = (await this.runRemoteCommand(parsed, controlPath, 'uname -s', instance.connectionTimeoutSec)).trim().toLowerCase();
    signal.throwIfAborted();
    if (!['linux', 'darwin'].includes(remoteOs)) {
      throw new Error(`Unsupported remote OS: ${remoteOs}`);
    }

    const { remotePort, startedByUs, ownsRemoteServer, remoteBinPath } = await this.ensureRemoteServer(instance, parsed, controlPath, signal);
    signal.throwIfAborted();
    session.remotePort = remotePort;
    session.ownsRemoteServer = ownsRemoteServer;
    session.remoteBinPath = remoteBinPath;
    this.setStatus(id, 'forwarding', 'Setting up port forwards', null, null, remotePort, startedByUs, 0, false);

    const bindHost = sanitizeBindHost(instance.localForward?.bindHost);
    let localPort = Number(instance.localForward?.preferredLocalPort) || 0;
    if (!localPort) {
      localPort = await pickUnusedLocalPort();
    }
    if (!(await isLocalPortAvailable(bindHost, localPort))) {
      localPort = await pickUnusedLocalPort();
    }

    signal.throwIfAborted();
    const mainForward = await this.spawnMainForward(parsed, controlPath, bindHost, localPort, remotePort);
    session.mainForward = mainForward;
    if (mainForward) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (typeof mainForward.exitCode === 'number' || childProcessDiagnostics.get(mainForward)?.error) {
        throw new Error(this.processErrorDetail(mainForward, `Failed to start main port forward (status: ${mainForward.exitCode ?? 'spawn error'})`));
      }
    } else {
      this.appendLogWithLevel(id, 'INFO', 'Main tunnel forwarded through ControlMaster');
    }

    const extraErrors = [];
    for (const forward of instance.portForwards.filter((item) => item.enabled)) {
      signal.throwIfAborted();
      try {
        const extraForward = await this.spawnExtraForward(parsed, controlPath, forward);
        if (extraForward) session.extraForwards.push({ id: forward.id, child: extraForward });
        if (forward.type === 'local' && forward.localPort) {
          await abortableDelay(100, signal);
          if (!(await isLocalTunnelReachable(forward.localPort))) {
            extraErrors.push(`${forward.id}: local listener 127.0.0.1:${forward.localPort} is not reachable`);
          }
        }
      } catch (error) {
        extraErrors.push(`${forward.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    await waitLocalForwardReady(localPort, signal);
    signal.throwIfAborted();

    const localUrl = `http://127.0.0.1:${localPort}`;
    const label = instance.nickname?.trim() || parsed.destination || id;
    const issued = await this.issueClientToken(localUrl, this.configuredOpenChamberPassword(instance), { serverId: instance.serverId, signal });
    signal.throwIfAborted();
    if (this.addressChanged(instance)) throw new Error('The SSH address changed while connecting. Connect again');
    await this.updateHostRuntime(id, label, localUrl, issued.token, issued.serverId);
    signal.throwIfAborted();
    if (instance.localForward?.preferredLocalPort !== localPort) {
      await this.persistLocalPort(id, localPort);
    }
    signal.throwIfAborted();

    session.localPort = localPort;

    this.clearRetryAttempt(id);
    this.setStatus(
      id,
      'ready',
      extraErrors.length === 0 ? 'SSH instance is ready' : `SSH instance is ready with forward warnings: ${extraErrors.join('; ')}`,
      localUrl,
      localPort,
      remotePort,
      startedByUs,
      0,
      false,
    );
    this.spawnMonitor(id);
  }

  addressChanged(instance) {
    const saved = this.readInstances().instances.find((entry) => entry?.id === instance.id);
    return !saved || sshAddressOf(this.sanitizeInstance(saved)) !== sshAddressOf(instance);
  }

  spawnMonitor(id) {
    const existing = this.monitorTimers.get(id);
    if (existing) clearTimeout(existing);
    let healthyTicks = 0;
    const serverStopped = createServerWatch((...args) => this.runRemoteCommand(...args));
    const tick = async () => {
      const session = this.sessions.get(id);
      if (!session) {
        this.monitorTimers.delete(id);
        return;
      }

      let droppedReason = null;
      let detachedNotice = null;

      if (session.mainForward) {
        if (typeof session.mainForward.exitCode === 'number') {
          droppedReason = this.processErrorDetail(session.mainForward, `Main SSH forward exited (${session.mainForward.exitCode})`);
        } else if (childProcessDiagnostics.get(session.mainForward)?.error) {
          droppedReason = this.processErrorDetail(session.mainForward, 'Main SSH forward failed');
        }
      }

      if (!droppedReason) {
        const stoppedExtraForward = session.extraForwards.find(({ child }) => (
          typeof child.exitCode === 'number' || childProcessDiagnostics.get(child)?.error
        ));
        if (stoppedExtraForward) {
          droppedReason = this.processErrorDetail(
            stoppedExtraForward.child,
            `Extra SSH forward ${stoppedExtraForward.id} exited`,
          );
        }
      }

      if (!droppedReason) {
        if (!session.mainForward) {
          if (await isLocalTunnelReachable(session.localPort)) {
            // Tunnel alive — skip SSH check
          } else if (!await this.isControlMasterAlive(session.parsed, session.controlPath)) {
            droppedReason = 'SSH ControlMaster is not reachable';
          } else {
            detachedNotice = 'Local tunnel unreachable but ControlMaster is alive';
          }
        }
      }

      if (!droppedReason && await serverStopped(session)) {
        droppedReason = 'Remote OpenChamber server stopped';
      }

      if (this.sessions.get(id) !== session) return;
      if (detachedNotice) {
        this.appendLogWithLevel(id, 'INFO', detachedNotice);
      }
      if (!droppedReason) {
        healthyTicks++;
        const pollMs = healthyTicks >= MONITOR_STABILIZE_TICKS ? MONITOR_STEADY_POLL_MS : MONITOR_INITIAL_POLL_MS;
        this.monitorTimers.set(id, setTimeout(tick, pollMs));
        return;
      }

      await reconnectAfterDrop(this, id, droppedReason);
    };
    this.monitorTimers.set(id, setTimeout(tick, MONITOR_INITIAL_POLL_MS));
  }

  async connect(id) {
    const trimmed = String(id || '').trim();
    if (!trimmed || trimmed === LOCAL_HOST_ID) {
      throw new Error('SSH instance id is required');
    }

    if (this.connecting.has(trimmed)) {
      this.appendLogWithLevel(trimmed, 'INFO', 'Connection already in progress');
      return this.connecting.get(trimmed);
    }

    const instance = this.readInstances().instances.find((entry) => entry?.id === trimmed);
    if (!instance) {
      throw new Error('SSH instance not found');
    }

    const serverId = this.store.serverIdOf?.(trimmed) ?? '';

    const retryAttempt = this.currentRetryAttempt(trimmed);
    const connectAttempt = this.nextConnectAttempt(trimmed);
    this.appendAttemptSeparator(trimmed, connectAttempt, retryAttempt);
    this.appendLog(trimmed, 'Starting SSH connection');

    return this.connecting.start(
      trimmed,
      (signal) => this.connectBlocking({ ...this.sanitizeInstance(instance), serverId }, signal, connectAttempt),
      async (error) => {
        this.setStatus(trimmed, 'error', error instanceof Error ? error.message : String(error), null, null, null, false, 0, true);
        await this.disconnectInternal(trimmed, false);
      },
    );
  }

  readyForwardPort(id) {
    const status = this.statuses.get(id);
    return status?.phase === 'ready' && Number.isFinite(status.localPort) ? status.localPort : null;
  }

  async disconnect(id) {
    const trimmed = String(id || '').trim();
    if (!trimmed || trimmed === LOCAL_HOST_ID) {
      throw new Error('SSH instance id is required');
    }
    this.connecting.cancel(trimmed);
    await this.disconnectInternal(trimmed, true);
  }

  async statusesWithDefaults(id) {
    if (id) {
      return [this.statusSnapshotForInstance(id)];
    }
    return this.readInstances().instances
      .map((instance) => this.statusSnapshotForInstance(instance.id))
      .sort((left, right) => left.id.localeCompare(right.id));
  }

  async shutdownAll({ remoteBudgetMs } = {}) {
    const remoteStopDeadlineAt = remoteBudgetMs === undefined ? undefined : nowMillis() + remoteBudgetMs;
    const ids = [...new Set([...this.sessions.keys(), ...this.connecting.keys(), ...this.monitorTimers.keys()])];
    for (const id of ids) this.connecting.cancel(id);
    for (const id of ids) {
      this.connecting.cancel(id);
      await this.disconnectInternal(id, false, { remoteStopDeadlineAt });
    }
  }
}
