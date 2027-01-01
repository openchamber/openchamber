// Writes what the old server said to the requests of the scenes that need no second connection, for the daily check.
// A scene is taken up to its first step that needs one: a socket, a stream, two requests at once, an upload, which takes its connection over.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fixture, type Ask, type Content, type Scene, type Step } from './scenes.ts';

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const LARGE = 200_000;
// The same words as Side.reset in run.ts, for a shell. Nothing when a file is too large to keep here.
const script = (files: Record<string, Content>): string | undefined => {
  const lines: string[] = [];
  for (const [name, what] of Object.entries(files)) {
    const at = quote(name.replace(/\/$/, ''));
    lines.push(`rm -rf ${at}`);
    if (what === null) continue;
    if (name.endsWith('/')) { lines.push(`mkdir -p ${at}; chmod 755 ${at}`); continue; }
    lines.push(`mkdir -p "$(dirname ${at})"`);
    if (typeof what === 'object' && 'link' in what) { lines.push(`ln -s ${quote(what.link)} ${at}`); continue; }
    const data = typeof what === 'string' ? Buffer.from(what) : 'base64' in what ? Buffer.from(what.base64, 'base64') : what.make();
    if (data.length > LARGE) return undefined;
    lines.push(`echo ${data.toString('base64')} | base64 -d > ${at}; chmod 644 ${at}`);
  }
  return lines.join('\n');
};

// What lies on disk, one line per name. The daily check runs the same words.
export const TREE = `cd /p; for part in project out data/chats data/kept.json home/inside; do [ -e "$part" ] || [ -L "$part" ] || continue
find "$part" -name .git -prune -o -type l -printf '%p link %l\\n' -o -type d -printf '%p folder %m\\n' -o -type f -printf '%p file %m %n %s\\n' 2>/dev/null || :
find "$part" -name .git -prune -o -type f -exec sha256sum {} + 2>/dev/null || :; done | LC_ALL=C sort`;

export type Said = { status: number; headers: Record<string, string>; body: Buffer; cut?: boolean };
type View = { port: number; echo: number; sh: (script: string) => string; calm: (text: string) => string };

// What the daily check cannot repeat: answers of OpenCode, of the machine it was recorded on, and spellings its requests in memory cannot carry.
const elsewhere = (step: Ask, reply: Said) => (reply.headers['content-type'] === 'application/json;charset=utf-8' && reply.status !== 401) || step.path.length > 8000 || /\/(\.\.|%2e%2e)\//i.test(step.path.split('?')[0] ?? '')
  || step.path.includes('etc%2Fhostname') || step.path.startsWith('/api/terminal/shells') || (step.path.startsWith('/api/fs/reveal') && reply.status === 500);

export class Recorder {
  scenes: unknown[] = [];
  steps: Record<string, unknown>[] = [];
  before = new Set<string>();
  open = false;
  asked = 0;
  constructor(readonly side: View) {}
  tree() { return new Set(this.side.sh(TREE).split('\n').filter(Boolean)); }
  begin(scene: Scene) {
    const files = script(scene.files ?? {});
    this.steps = [];
    // Images of a message ask OpenCode for the message.
    this.open = files !== undefined && scene.id !== 'dev-servers' && !scene.id.startsWith('images');
    if (!this.open) return;
    const modes = Object.entries(scene.modes ?? {}).map(([name, mode]) => `chmod ${mode.toString(8)} ${quote(name)}`);
    this.scenes.push({ id: scene.id, setup: [files, ...modes, ...(scene.git ? ['cd /p/project; git init -q -b main .; git add -A; git commit -qm first'] : []), ...(scene.sh ? [`cd /p/project; ${scene.sh}`] : [])].filter(Boolean).join('\n'), steps: this.steps });
    this.before = this.tree();
  }
  step(step: Step, reply: Said | undefined) {
    if (!this.open) return;
    if ('sh' in step) { this.steps.push({ sh: step.sh }); this.before = this.tree(); return; }
    if ('sleep' in step) { this.steps.push({ sleep: step.sleep }); return; }
    const text = JSON.stringify(step);
    if (!('path' in step) || !reply || (step.method === 'POST' && step.path.startsWith('/api/fs/upload')) || reply.cut || step.later || step.leave || step.stopAfter || text.includes('{{echo}}') || text.includes('{{closed port}}')) { this.open = false; return; }
    if (elsewhere(step, reply)) return;
    const out = this.one(step, reply);
    if (!out) { this.open = false; return; }
    this.steps.push(out); this.asked += 1;
  }
  one(step: Ask, reply: Said): Record<string, unknown> | undefined {
    const body = step.raw !== undefined ? Buffer.from(step.raw, 'latin1') : step.bytes ? step.bytes() : step.body === undefined ? undefined : Buffer.from(JSON.stringify(step.body));
    if (body && body.length > LARGE) return undefined;
    const method = step.method ?? (body ? 'POST' : 'GET');
    const out: Record<string, unknown> = { method, path: step.path, ...(step.as ? { as: step.as } : {}), ...(step.headers ? { headers: step.headers } : {}) };
    const type = step.type ?? (body ? 'application/json' : '');
    if (type) out.type = type;
    if (body) { const plain = body.toString('latin1'); if (/^[\x01-\x7e]*$/.test(plain)) out.body = plain; else out.base64 = body.toString('base64'); }
    if (step.keep) out.keep = step.keep;
    out.status = reply.status;
    const said = reply.body.toString('utf8');
    const own = said.replaceAll(new RegExp(`(?<!\\d)${this.side.port}(?!\\d)`, 'g'), '4321');
    const moving = this.side.calm(said) !== said && this.side.calm(own) !== own;
    const error = /^<!doctype/i.test(said) && reply.status >= 400 && said.includes('<pre>');
    const binary = !Buffer.from(said).equals(reply.body) || reply.body.length > 20_000;
    if (error) out.page = true;
    else if (binary) { if (!moving || !Buffer.from(said).equals(reply.body)) out.sha = createHash('sha256').update(reply.body).digest('hex'); }
    else out.text = own;
    // A date, an id or a number of this machine: only the names and kinds are compared.
    if (moving || step.loose) out.shape = true;
    if (step.sorted) out.sorted = true;
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(reply.headers)) {
      if (['date', 'connection', 'keep-alive', 'x-powered-by', 'transfer-encoding', 'content-length', 'set-cookie'].includes(name)) continue;
      if (name === 'etag' && (moving || step.loose || step.sorted || own !== said)) continue;
      if (this.side.calm(value) !== value) continue;
      headers[name] = value;
    }
    out.answered = headers;
    if (method !== 'GET') {
      const now = this.tree();
      const gone = [...this.before].filter((line) => !now.has(line));
      const made = [...now].filter((line) => !this.before.has(line));
      this.before = now;
      if (made.some((line) => this.side.calm(line) !== line)) return undefined;
      out.gone = gone; out.made = made;
    }
    return out;
  }
  end(scene: Scene) {
    if (this.steps.some((step) => String(step.path).startsWith('/api/terminal'))) this.steps.push({ method: 'POST', path: '/api/terminal/force-kill', type: 'application/json', body: '{}', status: 200, shape: true });
    if (!this.steps.some((step) => 'path' in step) && (this.scenes.at(-1) as { id?: string } | undefined)?.id === scene.id) this.scenes.pop();
  }
  save(file: string) {
    writeFileSync(file, `${[{ fixture: script(fixture), tree: TREE }, ...this.scenes].map((item) => JSON.stringify(item)).join('\n')}\n`);
    console.log(`${this.asked} requests in ${this.scenes.length} scenes recorded in ${file}`);
  }
}
