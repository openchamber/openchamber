import https from 'node:https';
import { setTimeout as pause } from 'node:timers/promises';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-control/action-readiness.js';
export type * from '../../../contracts/lib/openchamber-control/action-readiness.js';

const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g');
const preview = /(?:➜\s*(?:Local|Network):)|\b(?:local|network|loopback|serving|listening|available|ready|started|running|server|vite|webpack|next\.js|astro|sveltekit|nuxt)\b/i;
const loopback = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[(?:::1|::)\])(?::\d{2,5})?(?:\/[^\s<>'"`]*)?/gi;
const privateHost = /^(?:(?:10\.\d+|172\.(?:1[6-9]|2\d|3[01])|192\.168|169\.254)\.\d+\.\d+$|\[?(?:f[cd][0-9a-f]{2}:|fe80:))/;
const parse = (input: string) => {
  try { return new URL(input); } catch { return null; }
};
type Announcement = string | string[];
const choose = binding<(groups: Announcement[], links: string[], proxied: Set<string>, parseUrl: typeof parse,
  privateNetwork: RegExp) => string | null>('core.previewUrl');
const waiting = binding<(hostname: string, status: number) => boolean>('core.previewWaiting');
export const extractRunUrl: typeof API.extractRunUrl = output => {
  const text = output.replace(ansi, '');
  const groups: Announcement[] = [];
  const ports = new Set<string>();
  const server = Number(/Serving HTTP on .*? port (\d{2,5})/i.exec(text)?.[1]);
  if (server > 0 && server <= 65535) groups.push(`http://127.0.0.1:${server}/`);
  for (const line of text.split('\n')) {
    const port = Number(/^--\s+Using port (\d{2,5})\b/.exec(line.trim())?.[1]);
    if (port > 0 && port <= 65535) ports.add(String(port));
    const named = /^\s*->\s+(https?:\/\/[^\s<>'"`]+)\s*$/.exec(line)?.[1];
    if (named) groups.push(named);
    else if (preview.test(line)) groups.push(line.match(loopback) ?? []);
  }
  return choose(groups, text.match(/https?:\/\/[^\s<>'"`]+/gi) ?? [], ports, parse, privateHost);
};
export const configuredAddress: typeof API.configuredAddress = input => {
  const raw = input?.trim();
  if (!raw) return null;
  const address = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
  const protocol = parse(address)?.protocol;
  return protocol === 'http:' || protocol === 'https:' ? address : null;
};

type Reply = { status: number; location: string | null };
async function request(url: URL, signal: AbortSignal): Promise<Reply> {
  if (url.protocol === 'https:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    return new Promise((resolve, reject) => {
      https.get(url, { signal, rejectUnauthorized: false }, res => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, location: res.headers.location ?? null });
      }).once('error', reject);
    });
  }
  const reply = await fetch(url, { redirect: 'manual', signal });
  await reply.body?.cancel().catch(() => undefined);
  return { status: reply.status, location: reply.headers.get('location') };
}
export const probeUrl: API.ProbeUrl = async (address, signal) => {
  const timeout = AbortSignal.timeout(2000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    let url = new URL(address);
    for (let hop = 0; ; hop++) {
      const { status, location } = await request(url, stop);
      if (status < 300 || status >= 400 || !location) return status;
      const next = new URL(location, url);
      if (next.origin !== url.origin || hop >= 3) return status;
      url = next;
    }
  } catch { return null; }
};

export const waitForRun: typeof API.waitForRun = async ({ readTerminal, probe, limitMs, pollMs }, id, options) => {
  const deadline = Date.now() + limitMs;
  const configured = configuredAddress(options.url);
  const { signal } = options;
  let url = configured;
  let httpStatus: number | null = null;
  while (!signal?.aborted) {
    const run = readTerminal(id, { maxBytes: 262144 });
    const inferred = !configured && run ? extractRunUrl(run.text) : null;
    if (inferred && inferred !== url) {
      url = inferred;
      httpStatus = null;
    }
    const ended = run?.status !== 'running';
    const exitCode = run?.exitCode ?? null;
    if (ended && (!url || exitCode !== 0)) return { state: 'exited', url, httpStatus, exitCode };
    if (url) {
      const status = await probe(url, signal);
      if (signal?.aborted) return null;
      if (status !== null) {
        httpStatus = status;
        if (!waiting(parse(url)?.hostname ?? '', status)) {
          const current = readTerminal(id, { maxBytes: 1 });
          if (current?.status === 'running' || current?.exitCode === 0) return { state: 'ready', url, httpStatus };
        }
      }
    } else if (!options.waitForExit) return { state: 'no-address' };
    if (Date.now() >= deadline) return ended ? { state: 'exited', url, httpStatus, exitCode } : { state: 'starting', url, httpStatus };
    await pause(Math.min(pollMs, deadline - Date.now()), undefined, { signal }).catch(error => {
      if (!signal?.aborted) throw error;
    });
  }
  return null;
};
