// Requests exactly as written. A usual HTTP client tidies `..` and encoded
// slashes away, and these are what the scenes of this group are about.
import { createHash, randomBytes } from 'node:crypto';
import net from 'node:net';
import { gunzipSync } from 'node:zlib';

export type Reply = { status: number; headers: Record<string, string>; body: Buffer; cut: boolean };
const splitHead = (data: Buffer) => {
  const at = data.indexOf('\r\n\r\n');
  if (at < 0) return null;
  const [first = '', ...lines] = data.subarray(0, at).toString('latin1').split('\r\n');
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const colon = line.indexOf(':');
    const name = line.slice(0, colon).toLowerCase();
    headers[name] = name in headers ? `${headers[name]}, ${line.slice(colon + 1).trim()}` : line.slice(colon + 1).trim();
  }
  return { status: Number(first.split(' ')[1] ?? 0), first, headers, rest: data.subarray(at + 4) };
};
const dechunk = (data: Buffer) => {
  const parts: Buffer[] = [];
  for (let at = 0; ;) {
    const end = data.indexOf('\r\n', at);
    if (end < 0) return { body: Buffer.concat(parts), whole: false };
    const size = Number.parseInt(data.subarray(at, end).toString('latin1'), 16);
    if (size === 0) return { body: Buffer.concat(parts), whole: true };
    if (!Number.isFinite(size) || end + 2 + size > data.length) return { body: Buffer.concat(parts), whole: false };
    parts.push(data.subarray(end + 2, end + 2 + size));
    at = end + 4 + size;
  }
};

// `pieces` go out one by one as HTTP chunks. `leave` closes the connection after the last one without ending the body.
export function ask(port: number, method: string, target: string, headers: Record<string, string>, body?: Buffer, how: { pieces?: Buffer[]; leave?: boolean; stopAfter?: number; ms?: number } = {}): Promise<Reply> {
  return new Promise((done) => {
    const got: Buffer[] = [];
    let size = 0;
    const socket = net.connect(port, '127.0.0.1');
    socket.setNoDelay(true);
    let finished = false;
    const finish = (late = false) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      const head = splitHead(Buffer.concat(got));
      if (!head) { done({ status: late ? -1 : 0, headers: {}, body: Buffer.alloc(0), cut: true }); return; }
      const chunked = head.headers['transfer-encoding'] === 'chunked';
      const { body: text, whole } = chunked ? dechunk(head.rest) : { body: head.rest, whole: method === 'HEAD' || head.headers['content-length'] === undefined || Number(head.headers['content-length']) === head.rest.length };
      done({ status: head.status, headers: head.headers, body: head.headers['content-encoding'] === 'gzip' && whole ? gunzipSync(text) : text, cut: !whole });
    };
    const timer = setTimeout(() => { finish(true); }, how.ms ?? 15_000);
    socket.on('data', (piece) => { got.push(piece); size += piece.length; if (how.stopAfter !== undefined && size >= how.stopAfter) finish(); });
    socket.on('error', () => { finish(); });
    socket.on('close', () => { finish(); });
    const all: Record<string, string> = { host: `127.0.0.1:${port}`, connection: 'close', ...headers };
    if (how.pieces) all['transfer-encoding'] = 'chunked';
    else if (body && !('content-length' in all)) all['content-length'] = String(body.length);
    socket.write(`${method} ${target} HTTP/1.1\r\n${Object.entries(all).map(([name, value]) => `${name}: ${value}\r\n`).join('')}\r\n`, 'latin1');
    if (body) socket.write(body);
    void (async () => {
      for (const piece of how.pieces ?? []) {
        if (finished) return;
        socket.write(`${piece.length.toString(16)}\r\n`); socket.write(piece); socket.write('\r\n');
        await new Promise((next) => { setTimeout(next, 3); });
      }
      if (how.leave) { setTimeout(() => { finish(); }, 60); return; }
      if (how.pieces && !finished) socket.write('0\r\n\r\n');
    })();
  });
}

// A socket whose refusals are visible: status line and text before any frame.
export class Line {
  frames: { kind: 'text' | 'binary' | 'close' | 'end'; data: Buffer }[] = [];
  refused: Reply | undefined;
  opened = false;
  private rest = Buffer.alloc(0);
  private socket: net.Socket;
  private parts: Buffer[] = [];
  private first = 0;
  readonly ready: Promise<void>;
  constructor(port: number, target: string, headers: Record<string, string>) {
    const key = randomBytes(16).toString('base64');
    this.socket = net.connect(port, '127.0.0.1');
    const all = { host: `127.0.0.1:${port}`, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': key, ...headers };
    this.socket.write(`GET ${target} HTTP/1.1\r\n${Object.entries(all).map(([name, value]) => `${name}: ${value}\r\n`).join('')}\r\n`, 'latin1');
    this.ready = new Promise((done) => {
      const refuse = () => {
        if (this.opened || this.refused) return;
        const head = splitHead(this.rest);
        this.refused = head ? { status: head.status, headers: head.headers, body: head.rest, cut: false } : { status: 0, headers: {}, body: Buffer.alloc(0), cut: true };
        done();
      };
      this.socket.on('data', (piece) => {
        this.rest = Buffer.concat([this.rest, piece]);
        if (!this.opened) {
          const head = splitHead(this.rest);
          if (!head) return;
          if (head.status !== 101) return;
          const want = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
          if (head.headers['sec-websocket-accept'] !== want) { this.socket.destroy(); return; }
          this.opened = true;
          this.rest = Buffer.from(head.rest);
          done();
        }
        this.read();
      });
      this.socket.on('error', refuse);
      this.socket.on('close', () => { refuse(); if (this.opened) this.frames.push({ kind: 'end', data: Buffer.alloc(0) }); });
      setTimeout(refuse, 8000);
    });
  }
  private read() {
    for (;;) {
      if (this.rest.length < 2) return;
      const code = (this.rest[0] as number) & 15;
      const last = ((this.rest[0] as number) & 128) !== 0;
      let size = (this.rest[1] as number) & 127;
      let at = 2;
      if (size === 126) { if (this.rest.length < 4) return; size = this.rest.readUInt16BE(2); at = 4; } else if (size === 127) { if (this.rest.length < 10) return; size = Number(this.rest.readBigUInt64BE(2)); at = 10; }
      if (this.rest.length < at + size) return;
      const data = Buffer.from(this.rest.subarray(at, at + size));
      this.rest = this.rest.subarray(at + size);
      if (code === 9) { this.send(data, 10); continue; }
      if (code === 10) continue;
      if (code === 8) { this.frames.push({ kind: 'close', data }); this.socket.end(); continue; }
      if (code !== 0) this.first = code;
      this.parts.push(data);
      if (last) { this.frames.push({ kind: this.first === 1 ? 'text' : 'binary', data: Buffer.concat(this.parts) }); this.parts = []; }
    }
  }
  send(data: Buffer, code: number) {
    const mask = randomBytes(4);
    const head = data.length < 126 ? Buffer.from([128 | code, 128 | data.length]) : data.length < 65536 ? Buffer.from([128 | code, 254, data.length >> 8, data.length & 255]) : Buffer.concat([Buffer.from([128 | code, 255]), (() => { const long = Buffer.alloc(8); long.writeBigUInt64BE(BigInt(data.length)); return long; })()]);
    const out = Buffer.from(data);
    for (let i = 0; i < out.length; i += 1) out[i] = (out[i] as number) ^ (mask[i & 3] as number);
    this.socket.write(Buffer.concat([head, mask, out]));
  }
  // `rude` drops the line as a phone does that lost its network.
  close(rude = false) { if (rude) this.socket.destroy(); else { this.send(Buffer.from([3, 232]), 8); setTimeout(() => { this.socket.destroy(); }, 200); } }
}

// An event stream over HTTP. Its events are the data lines.
export class Stream {
  events: string[] = [];
  status = 0;
  ended = false;
  readonly ready: Promise<void>;
  private rest = '';
  private socket: net.Socket;
  constructor(port: number, target: string, headers: Record<string, string>) {
    this.socket = net.connect(port, '127.0.0.1');
    this.socket.write(`GET ${target} HTTP/1.1\r\n${Object.entries({ host: `127.0.0.1:${port}`, accept: 'text/event-stream', ...headers }).map(([name, value]) => `${name}: ${value}\r\n`).join('')}\r\n`, 'latin1');
    this.ready = new Promise((done) => {
      this.socket.on('data', (piece) => {
        this.rest += piece.toString();
        this.status ||= Number(/^HTTP\/1\.1 (\d+)/.exec(this.rest)?.[1] ?? 0);
        if (this.status) done();
        for (let end = this.rest.indexOf('\n\n'); end >= 0; end = this.rest.indexOf('\n\n')) {
          const data = /(?:^|\n)data: (.*)/.exec(this.rest.slice(0, end))?.[1];
          if (data) this.events.push(data);
          this.rest = this.rest.slice(end + 2);
        }
      });
      this.socket.on('error', () => { done(); });
      this.socket.on('close', () => { this.ended = true; done(); });
      setTimeout(done, 5000);
    });
  }
  async next(type: string | undefined, ms: number): Promise<Record<string, unknown> | undefined> {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(10)) {
      while (this.events.length > 0) {
        const event = JSON.parse(this.events.shift() as string) as Record<string, unknown>;
        if (event.type !== 'openchamber:heartbeat' && (!type || event.type === type)) return event;
      }
    }
    return undefined;
  }
  close() { this.socket.destroy(); }
}
