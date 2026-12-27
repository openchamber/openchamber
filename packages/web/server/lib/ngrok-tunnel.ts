import { spawn, spawnSync } from 'child_process';
import type { TunnelAvailability } from './tunnel-process-contracts.js';
import { checkTunnelApiReachability, interruptTunnelProcess } from './tunnel-process-contracts.js';
import {
  createExecutableSearchEnv,
  resolveExecutableLaunchTarget,
} from './tunnels/executable-search.js';
import { getTunnelDependencyInstallInfo } from './tunnels/install-help.js';
import { TUNNEL_PROVIDER_NGROK } from './tunnels/types.js';

const DEFAULT_STARTUP_TIMEOUT_MS = 30000;
const NGROK_API_URL = 'http://127.0.0.1:4040/api/tunnels';
const NGROK_PUBLIC_URL_REGEX = /https:\/\/[^\s"']+/i;
const NGROK_AUTHTOKEN_HELP = 'Run: ngrok config add-authtoken <your-ngrok-token>';
const getNgrokInstallInfo = () => getTunnelDependencyInstallInfo(TUNNEL_PROVIDER_NGROK);

interface NgrokLog {
  url?: unknown;
  public_url?: unknown;
  lvl?: unknown;
  err?: unknown;
  msg?: unknown;
}

interface NgrokTunnel {
  proto?: unknown;
  public_url?: unknown;
  config?: unknown;
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isNgrokLog = (value: unknown): value is NgrokLog =>
  value !== null && typeof value === 'object';
const isNgrokTunnel = (value: unknown): value is NgrokTunnel =>
  value !== null && typeof value === 'object';
const hasTunnels = (value: unknown): value is { tunnels?: unknown } =>
  value !== null && typeof value === 'object';

const readNgrokLog = (text: string) => {
  try {
    const parsed: unknown = JSON.parse(text);
    return isNgrokLog(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export async function checkNgrokAvailable(): Promise<TunnelAvailability> {
  const target = resolveExecutableLaunchTarget('ngrok');
  if (target) {
    try {
      const result = spawnSync(target.command, ['version'], {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: target.env,
      });
      if (result.status === 0) {
        return { available: true, path: target.command, version: result.stdout.trim() || result.stderr.trim() };
      }
    } catch {
      return { available: false, path: null, version: null };
    }
  }
  return { available: false, path: null, version: null };
}

export async function checkNgrokAuthtokenConfigured(ngrokPath: string | null = null) {
  if (process.env.NGROK_AUTHTOKEN !== undefined && process.env.NGROK_AUTHTOKEN.trim().length > 0) {
    return { configured: true, detail: 'NGROK_AUTHTOKEN is set.' };
  }

  const target = ngrokPath
    ? { command: ngrokPath, env: createExecutableSearchEnv() }
    : resolveExecutableLaunchTarget('ngrok');
  if (!target) {
    return { configured: false, detail: getNgrokInstallInfo().message };
  }

  try {
    const result = spawnSync(target.command, ['config', 'check'], {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: target.env,
    });
    const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
    if (result.status === 0) {
      return { configured: true, detail: output || 'ngrok config is valid.' };
    }
    return { configured: false, detail: output || NGROK_AUTHTOKEN_HELP };
  } catch (error) {
    return {
      configured: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export const checkNgrokApiReachability = () => checkTunnelApiReachability('https://api.ngrok.com/');

const spawnNgrok = (args: string[], resolvedBinaryPath = 'ngrok') => spawn(resolvedBinaryPath, args, {
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
  env: createExecutableSearchEnv(),
  killSignal: 'SIGINT',
});

const normalizeNgrokPublicUrl = (value: string | null | undefined) => {
  if (!isText(value) || value.trim().length === 0) {
    return null;
  }
  const trimmed = value.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && parsed.hostname.includes('ngrok')) {
      return parsed.toString().replace(/\/$/, '');
    }
  } catch {
    return null;
  }
  return null;
};

export function extractNgrokPublicUrlFromText(text: string) {
  if (text.trim().length === 0) {
    return null;
  }

  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const line of lines) {
    const parsed = readNgrokLog(line);
    const parsedUrl = parsed
      ? normalizeNgrokPublicUrl(isText(parsed.url) ? parsed.url : undefined)
        || normalizeNgrokPublicUrl(isText(parsed.public_url) ? parsed.public_url : undefined)
      : null;
    if (parsedUrl) {
      return parsedUrl;
    }

    const match = line.match(NGROK_PUBLIC_URL_REGEX);
    const matchedUrl = normalizeNgrokPublicUrl(match?.[0]);
    if (matchedUrl) {
      return matchedUrl;
    }
  }

  return null;
}

const normalizeNgrokDiagnosticText = (value: string) => {
  return value
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export const summarizeNgrokOutput = (lines: string[]) => {
  const nonEmptyLines = Array.isArray(lines)
    ? lines.map((line) => String(line || '').trim()).filter(Boolean)
    : [];
  if (nonEmptyLines.length === 0) {
    return '';
  }

  for (const line of [...nonEmptyLines].reverse()) {
    const parsed = readNgrokLog(line);
    if (!parsed) continue;
    const level = isText(parsed.lvl) ? parsed.lvl.toLowerCase() : '';
    if (level !== 'eror' && level !== 'error' && level !== 'crit') {
      continue;
    }
    const err = isText(parsed.err) ? normalizeNgrokDiagnosticText(parsed.err) : '';
    if (err && err !== '<nil>') {
      return err;
    }
  }

  for (const line of [...nonEmptyLines].reverse()) {
    const parsed = readNgrokLog(line);
    if (!parsed) continue;
    const err = isText(parsed.err) ? normalizeNgrokDiagnosticText(parsed.err) : '';
    if (err && err !== '<nil>' && !/context canceled/i.test(err)) {
      return err;
    }
    const msg = isText(parsed.msg) ? normalizeNgrokDiagnosticText(parsed.msg) : '';
    if (msg && /failed|error|invalid|auth/i.test(msg)) {
      return msg;
    }
  }

  const errorLines = nonEmptyLines
    .filter((line) => /^ERROR:/i.test(line))
    .map((line) => normalizeNgrokDiagnosticText(line.replace(/^ERROR:\s*/i, '')))
    .filter(Boolean);
  if (errorLines.length > 0) {
    return errorLines.slice(0, 4).join(' ');
  }

  const lastLine = [...nonEmptyLines].reverse().find((line) => line.trim().length > 0);
  if (!lastLine) {
    return '';
  }
  const parsed = readNgrokLog(lastLine);
  if (parsed && isText(parsed.err) && parsed.err.trim().length > 0) {
    return normalizeNgrokDiagnosticText(parsed.err);
  }
  if (parsed && isText(parsed.msg) && parsed.msg.trim().length > 0) {
    return normalizeNgrokDiagnosticText(parsed.msg);
  }
  return normalizeNgrokDiagnosticText(lastLine);
};

const appendNgrokOutputSummary = (message: string, lines: string[]) => {
  const summary = summarizeNgrokOutput(lines);
  return summary ? `${message}: ${summary}` : message;
};

const hasAddress = (value: unknown): value is { addr: string } => value !== null && typeof value === 'object'
  && 'addr' in value && isText(value.addr);

export const ngrokPublicUrlFor = (tunnels: NgrokTunnel[], port: number) => {
  const own = tunnels.filter(({ config }) => hasAddress(config) && config.addr.endsWith(`:${port}`));
  const urls = own.toSorted((left, right) => Number(right.proto === 'https') - Number(left.proto === 'https'))
    .map(({ public_url: url }) => normalizeNgrokPublicUrl(isText(url) ? url : undefined));
  return urls.find(Boolean) ?? null;
};

async function fetchNgrokPublicUrl(port: number) {
  try {
    const response = await fetch(NGROK_API_URL, { method: 'GET' });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    const tunnels: unknown[] = hasTunnels(payload) && Array.isArray(payload.tunnels) ? payload.tunnels : [];
    return ngrokPublicUrlFor(tunnels.filter(isNgrokTunnel), port);
  } catch {
    return null;
  }
}

export async function startNgrokQuickTunnel({ port }: { port?: number | null | undefined }) {
  const ngrokCheck = await checkNgrokAvailable();
  if (!ngrokCheck.available) {
    throw new Error(getNgrokInstallInfo().message);
  }

  const authtokenCheck = await checkNgrokAuthtokenConfigured(ngrokCheck.path);
  if (!authtokenCheck.configured) {
    throw new Error(`ngrok authtoken is not configured. ${authtokenCheck.detail || NGROK_AUTHTOKEN_HELP}`);
  }

  if (!port) {
    throw new Error('A local port is required to start an ngrok tunnel');
  }

  const child = spawnNgrok(['http', '--log=stdout', '--log-format=json', `127.0.0.1:${port}`], ngrokCheck.path);
  let publicUrl: string | null = null;
  const recentOutput: string[] = [];

  const captureOutput = (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    const parsedUrl = extractNgrokPublicUrlFromText(text);
    if (parsedUrl) {
      publicUrl = parsedUrl;
    }

    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      recentOutput.push(trimmed);
      if (recentOutput.length > 200) {
        recentOutput.shift();
      }
    }
    return text;
  };

  child.stdout.on('data', (chunk) => {
    captureOutput(chunk);
  });

  child.stderr.on('data', (chunk) => {
    const text = captureOutput(chunk);
    process.stderr.write(text);
  });

  await new Promise<null>((resolve, reject) => {
    let settled = false;
    const finish = <T>(handler: (value: T) => void, value: T) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      clearInterval(checkReady);
      child.off('error', onError);
      child.off('exit', onExit);
      handler(value);
    };

    const timeout = setTimeout(() => {
      interruptTunnelProcess(child);
      finish(reject, new Error(appendNgrokOutputSummary('Ngrok tunnel URL not received within 30 seconds', recentOutput)));
    }, DEFAULT_STARTUP_TIMEOUT_MS);

    const checkReady = setInterval(async () => {
      const found = publicUrl ?? await fetchNgrokPublicUrl(port);
      publicUrl ??= found;
      if (publicUrl) {
        finish(resolve, null);
      }
    }, 250);

    const onError = (error: Error) => {
      finish(reject, new Error(`Ngrok failed to start: ${error.message}`));
    };

    const onExit = (code: number | null) => {
      finish(reject, new Error(appendNgrokOutputSummary(`Ngrok exited while starting (code ${code ?? 'unknown'})`, recentOutput)));
    };

    child.once('error', onError);
    child.once('exit', onExit);
  });

  return {
    mode: 'quick',
    stop: () => {
      interruptTunnelProcess(child);
    },
    getPublicUrl: () => publicUrl,
  };
}
