import type { Server } from '../../stand.ts';
import type { Json } from '../types.ts';
import { isObject, parseJson } from './json.ts';

const sleep = (ms: number) => Bun.sleep(ms);

export type EventItem = { seq: number; value: Json };

export class Events {
  events: EventItem[] = [];
  private seq = 0;
  private abort = new AbortController();
  private readyPromise: Promise<void>;
  private resolveReady = () => {};
  private stopped = false;
  constructor(private server: Server) {
    this.readyPromise = new Promise((resolve) => { this.resolveReady = resolve; });
    void this.connect();
  }
  async connect() {
    while (!this.stopped) {
      try {
        const response = await fetch(`${this.server.url}/api/openchamber/events`, {
          headers: { cookie: this.server.cookie, accept: 'text/event-stream', origin: this.server.url, 'sec-fetch-site': 'same-origin', 'accept-encoding': 'identity' },
          signal: this.abort.signal,
        });
        if (!response.ok || !response.body) throw new Error(`events ${response.status}`);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let sawReady = false;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let cut = buffer.indexOf('\n\n');
          while (cut >= 0) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            cut = buffer.indexOf('\n\n');
            const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
            if (!data) continue;
            let parsed: Json;
            try { parsed = parseJson(data); } catch { continue; }
            const type = isObject(parsed) ? parsed.type : undefined;
            if (type === 'openchamber:event-stream-ready') { if (!sawReady) { sawReady = true; this.resolveReady(); } continue; }
            if (type === 'openchamber:heartbeat') continue;
            if (type !== 'openchamber:worktree-changed') continue;
            this.seq += 1;
            this.events.push({ seq: this.seq, value: parsed });
          }
        }
      } catch {
        if (this.stopped) break;
        await sleep(200);
      }
      if (!this.stopped) await sleep(150);
    }
  }
  async ready() {
    await Promise.race([this.readyPromise, sleep(3000)]);
  }
  stop() {
    this.stopped = true;
    this.abort.abort();
  }
}

export const drainStub = async (server: Server): Promise<Array<Record<string, Json>>> => {
  if (!server.stub) return [];
  try {
    const response = await fetch(server.stub);
    if (!response.ok) return [];
    const value: Json = await response.json();
    return Array.isArray(value) ? value.filter((item) => isObject(item)) : [];
  } catch { return []; }
};
