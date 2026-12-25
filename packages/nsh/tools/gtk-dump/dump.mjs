import fs from "node:fs";
import path from "node:path";
import { displayOffsets, displayText, nativeRange, spanSelector } from "./native-text.mjs";
import { nestedSpan, ownSpan, pieceText, runsOf } from "./runs.mjs";

const args = (() => {
  const out = { scheme: "both", width: 1280, height: 800 };
  const argv = process.argv.slice(2);
  const flags = new Set(["text-lines"]);
  out["text-lines"] = true;
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index].replace(/^--/, "");
    if (name === "no-text-lines") {
      out["text-lines"] = false;
      continue;
    }
    if (flags.has(name)) {
      out[name] = !/^(0|false|no)$/.test(argv[index + 1] ?? "") || argv[index + 1] === undefined;
      if (argv[index + 1] !== undefined && !argv[index + 1].startsWith("--")) index += 1;
      continue;
    }
    out[name] = argv[index + 1];
    index += 1;
  }
  for (const required of ["unit", "app", "out"]) {
    if (!out[required]) throw new Error(`gtk-dump: --${required} is required`);
  }
  out.width = Number(out.width);
  out.height = Number(out.height);
  out.host ??= path.join(out.app, ".nsh/target/debug/nsh-app-openchamber-native-linux-host");
  return out;
})();

const built = path.join(args.app, ".nsh/layout-dump");
const steps = args.steps ? JSON.parse(fs.readFileSync(args.steps, "utf8")) : [];
const schemes = args.scheme === "both" ? ["light", "dark"] : [args.scheme];
const params = Object.fromEntries((args.params ?? "").split(",").filter(Boolean).map((pair) => pair.split("=")));
const started = Date.now();
const progress = (message) => process.stderr.write(`gtk-dump ${((Date.now() - started) / 1000).toFixed(1)}s ${message}\n`);

const MIXED = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;

async function session(scheme) {
  const capture = path.join(args.out, scheme);
  fs.mkdirSync(capture, { recursive: true });
  fs.rmSync(path.join(capture, "unavailable.json"), { force: true });
  const trace = [];
  const pending = new Map();
  const ready = Promise.withResolvers();
  let socket;
  let closed = false;
  let sequence = 0;
  const send = (message) => socket.send(JSON.stringify(message));
  const step = async (name, params = {}) => {
    const id = ++sequence;
    const result = Promise.withResolvers();
    pending.set(id, result);
    send({ type: "step", id, step: { step: name, ...params } });
    const outcome = await result.promise;
    if (outcome.outcome !== "done") throw new Error(`${name}: ${outcome.message}`);
    return outcome.value;
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request, runtime) {
      if (runtime.upgrade(request)) return;
      const asset = /^\/assets\/(.+)$/.exec(decodeURIComponent(new URL(request.url).pathname))?.[1];
      const file = asset && Bun.file(path.join(args.app, path.posix.normalize(`/${asset}`)));
      return file && await file.exists() ? new Response(file) : new Response(null, { status: 404 });
    },
    websocket: {
      message(ws, raw) {
        const message = JSON.parse(raw);
        if (message.type === "hello") {
          socket = ws;
          send({ type: "hello", protocol: message.protocol, session: 1, test: true });
          send({ type: "test_setup", trace: true, storage: [], environment: {
            host_params: { unit: args.unit, ...params }, locale: "en-US", languages: ["en-US"],
          } });
          send({ type: "bundle", version: 1, format: "bytecode", app_id: "dev.openchamber.nsh",
            capabilities: fs.readFileSync(path.join(built, "capabilities.json"), "utf8") });
          ws.send(fs.readFileSync(path.join(built, "bundle.nshc")));
          ready.resolve();
        } else if (message.type === "step_done") {
          pending.get(message.id)?.resolve(message.outcome);
          pending.delete(message.id);
        } else if (message.type === "trace") {
          trace.push(...message.items);
        } else if (message.type === "log") {
          fs.appendFileSync(path.join(capture, "console.log"), `${JSON.stringify(message)}\n`);
        }
      },
      close() {
        closed = true;
        for (const waiting of pending.values()) waiting.reject(new Error("GTK host disconnected"));
      },
    },
  });
  const data = path.join(capture, "app-data");
  fs.mkdirSync(data, { recursive: true });
  const host = Bun.spawn([args.host, "--dev-server", `ws://127.0.0.1:${server.port}/ws`,
    "--data-dir", data, "--background", "--window-size", `${args.width}x${args.height}`], {
    env: { ...Bun.env, NSH_DEV_APP_DIR: args.app },
    stdout: Bun.file(path.join(capture, "host.log")),
    stderr: "inherit",
  });
  const close = async () => {
    if (!closed) await Promise.race([step("quit").catch(() => {}), Bun.sleep(3000)]);
    server.stop(true);
    host.kill();
    await host.exited;
  };
  await Promise.race([ready.promise, host.exited.then((code) => { throw new Error(`GTK host exited ${code}`); })]);
  await step("ready", { timeout_ms: 12000 });
  await step("set_color_scheme", { dark: scheme === "dark" });
  await step("set_viewport", { width: args.width, height: args.height });
  await step("ready", { timeout_ms: 12000 });
  progress(`${scheme}: ready`);
  return { capture, trace, step, close };
}

async function play({ step }) {
  for (const { sleep, ...action } of steps) {
    if (sleep) await Bun.sleep(Number(sleep));
    if (!action.step) continue;
    const { step: name, ...params } = action;
    await step(name, params);
    progress(`step ${name} ${params.selector ?? ""}`);
  }
}

const rustString = (literal) => JSON.parse(literal.replace(/(?<!\\)((?:\\\\)*)\\u\{([0-9a-fA-F]+)\}/g, (_, escapes, hex) => `${escapes}\\u${hex.padStart(4, "0")}`.replace(/\\u([0-9a-fA-F]{5,6})$/, (__, wide) => {
  const code = Number.parseInt(wide, 16) - 0x10000;
  return `\\u${(0xd800 + (code >> 10)).toString(16)}\\u${(0xdc00 + (code & 0x3ff)).toString(16)}`;
})));

function treeOf(trace) {
  const tree = new Map();
  for (const raw of trace) {
    const line = raw.replaceAll(/NodeId\((\d+)\)/g, "$1");
    let match;
    if ((match = line.match(/^Create \{ id: (\d+), kind: (\w+)/))) {
      tree.set(Number(match[1]), { id: Number(match[1]), kind: match[2], parent: null, testID: null, radius: 0 });
    }
    if ((match = line.match(/^Insert \{ parent: (\d+), child: (\d+)/))) {
      const node = tree.get(Number(match[2]));
      if (node) node.parent = Number(match[1]);
    }
    if ((match = line.match(/^ViewProps \{ id: (\d+),.*?test_id: Some\(("(?:[^"\\]|\\.)*")\)/))) {
      const node = tree.get(Number(match[1]));
      if (node) node.testID = rustString(match[2]);
    }
    if ((match = line.match(/^ViewStyle \{ id: (\d+),/))) {
      const radius = line.match(/corner_radius: Corners \{ top_left: Some\((?:Points\()?([\d.]+)/) ??
        line.match(/border_radius: (?:Points\()?([\d.]+)/);
      const node = tree.get(Number(match[1]));
      if (radius && node) node.radius = Number(radius[1]);
    }
    if ((match = line.match(/^Text \{ id: (\d+), text: ("(?:[^"\\]|\\.)*")/))) {
      const node = tree.get(Number(match[1]));
      if (node) node.content = rustString(match[2]);
    }
    if ((match = line.match(/^Delete \{ id: (\d+)/))) tree.delete(Number(match[1]));
  }
  return tree;
}

const union = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};
const asBox = (value) => (value ? { x: value[0], y: value[1], width: value[2], height: value[3] } : null);

async function rangeLines(step, id, start, end, content, laid) {
  if (laid) {
    const lines = [];
    for (const line of laid) {
      const from = Math.max(start, line.start);
      const to = Math.min(end, line.end);
      if (from >= to) continue;
      const box = asBox(await step("scene", { query: { query: "text_bounds", id, start: from, end: to } }));
      if (box) lines.push({ start: from, end: to, box: await widen(step, id, from, to, content, box) });
    }
    return lines;
  }
  const first = async (from) => asBox(await step("scene", { query: { query: "text_bounds", id, start: from, end } }));
  const lines = [];
  let at = start;
  while (at < end) {
    const line = await first(at);
    if (!line) break;
    const below = (box) => !box || box.y > line.y + 0.5;
    let low = at;
    let high = end;
    if (end - at > 1 && !below(await first(end - 1))) {
      lines.push({ start: at, end, box: await widen(step, id, at, end, content, line) });
      break;
    }
    for (let span = 1; ; span *= 2) {
      const probe = low + span;
      if (probe >= end) break;
      if (below(await first(probe))) {
        high = probe;
        break;
      }
      low = probe;
    }
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (below(await first(middle))) high = middle;
      else low = middle;
    }
    lines.push({ start: at, end: high, box: await widen(step, id, at, high, content, line) });
    at = high;
  }
  return lines;
}

async function widen(step, id, start, end, content, line) {
  const piece = content.slice(start, end);
  if (!MIXED.test(piece) || !/[A-Za-z0-9]/.test(piece)) return line;
  let box = line;
  for (let index = start; index < end; index += 1) {
    box = union(box, asBox(await step("scene", { query: { query: "text_bounds", id, start: index, end: index + 1 } })));
  }
  return box;
}

const extentOf = (lines) => lines.reduce((box, line) => union(box, line.box), null);

async function displayBox(step, node, start, end, inline = false) {
  if (node.joinedParts) {
    let box = null;
    let offset = 0;
    for (const part of node.joinedParts) {
      const length = part.text.text.length;
      const from = Math.max(start, offset);
      const to = Math.min(end, offset + length);
      if (from < to) box = union(box, await displayBox(step, part, from - offset, to - offset, inline));
      offset += length;
    }
    return box;
  }
  const native = node.nativeText ?? node.text.text;
  const [from, to] = nativeRange(displayOffsets(native), start, end);
  const box = extentOf(await rangeLines(step, node.id, from, to, native, node.textLines));
  return box && inline ? inlineBox(box, node.textLines, from, to) : box;
}

const contentArea = (font) => {
  const ascent = Math.round(font.ascent);
  let descent = Math.round(font.descent);
  if (descent < font.descent) descent += 1;
  return { ascent, descent };
};

async function textLines(step, id) {
  if (!args["text-lines"]) return null;
  const lines = await step("scene", { query: { query: "text_lines", id } });
  return Array.isArray(lines) ? lines : null;
}

function inlineBox(box, lines, start, end) {
  if (!lines) return box;
  const covered = lines.filter((line) => line.start < end && start < line.end && line.runs.length);
  if (!covered.length) return box;
  let top = Infinity;
  let bottom = -Infinity;
  for (const line of covered) {
    const { ascent, descent } = contentArea(line.runs[0]);
    top = Math.min(top, line.baseline - ascent);
    bottom = Math.max(bottom, line.baseline + descent);
  }
  return { x: box.x, y: top, width: box.width, height: bottom - top };
}

async function fragments(step, reference, measured) {
  if (!reference || reference.format === "oc-layout/1") return [];
  const present = new Set(measured.map((node) => node.testID).filter(Boolean));
  const wanted = reference.nodes.filter((node) => node.text && !present.has(node.testID));
  const cursors = new Map();
  const texts = measured.filter((node) => node.text && !node.hidden);
  const found = [];
  for (const fragment of wanted) {
    const target = fragment.text.replace(/\n$/, "");
    if (!target.trim()) continue;
    for (const node of texts) {
      const from = cursors.get(node.id) ?? 0;
      const at = node.text.text.indexOf(target, from);
      if (at < 0 || node.text.text === target) continue;
      cursors.set(node.id, at + target.length);
      const box = await displayBox(step, node, at, at + target.length, true);
      if (!box) break;
      found.push({ id: `${node.id}:${at}`, parent: node.id, kind: "Fragment", testID: fragment.testID, bounds: box, textBounds: box,
        hidden: false, background: null, opacity: 1, effectiveOpacity: node.effectiveOpacity, radius: 0,
        text: pieceText(node, at, at + target.length, target, false) });
      break;
    }
  }
  return found;
}

function aggregates(reference, nodes) {
  if (!reference || reference.format === "oc-layout/1") return;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const holderOf = (node) => {
    for (let at = byId.get(node.parent); at; at = byId.get(at.parent)) {
      if (at.testID) return at;
    }
    return null;
  };
  const squash = (text) => text.replace(/\s+/g, " ").trim();
  for (const wanted of reference.nodes) {
    if (!wanted.text || !wanted.testID) continue;
    const holder = nodes.find((node) => node.testID === wanted.testID);
    if (!holder || holder.text) continue;
    const parts = nodes.filter((node) => node.text && !node.hidden && node.kind !== "Fragment" && holderOf(node) === holder);
    if (parts.length < 2 || parts.some((part) => squash(part.text.text) === squash(wanted.text))) continue;
    if (squash(parts.map((part) => part.text.text).join("")) !== squash(wanted.text)) continue;
    holder.text = { ...parts[0].text, text: parts.map((part) => part.text.text).join("") };
    holder.textBounds = parts.reduce((box, part) => union(box, part.textBounds ?? null), null);
    holder.textParts = parts.map((part) => part.id);
    for (const part of parts) {
      part.aggregated = part.text.text;
      delete part.text;
      delete part.textBounds;
    }
  }
}

function joinWrappedLines(reference, nodes) {
  if (reference?.format !== "oc-layout/1") return [];
  const joined = [];
  const byParent = new Map();
  for (const node of nodes) {
    if (node.kind !== "Text" || !node.text || node.hidden || !node.textLines?.length) continue;
    if (!byParent.has(node.parent)) byParent.set(node.parent, []);
    byParent.get(node.parent).push(node);
  }
  const parents = new Map(nodes.map((node) => [node.id, node]));
  for (const [parentId, texts] of byParent) {
    const parent = parents.get(parentId);
    if (!parent || texts.length < 2) continue;
    texts.sort((a, b) => a.bounds.y - b.bounds.y);
    const right = parent.bounds.x + parent.bounds.width;
    const follows = (a, b) => a.textLines.length === 1 && Math.abs(b.bounds.x - a.bounds.x) <= 1
      && Math.abs(b.bounds.y - (a.bounds.y + a.bounds.height)) <= 1
      && a.bounds.x + a.bounds.width >= right - 2 * (a.text.fontSize || 12);
    if (!texts.every((text, index) => index === 0 || follows(texts[index - 1], text))) continue;
    let offset = 0;
    const textLines = texts.flatMap((text) => {
      const lines = text.textLines.map((line) => ({ ...line, start: line.start + offset, end: line.end + offset,
        runs: line.runs.map((run) => ({ ...run, text_start: run.text_start + offset, text_end: run.text_end + offset })) }));
      offset += (text.nativeText ?? text.text.text).length;
      return lines;
    });
    const content = texts.map((text) => text.text.text).join("");
    const native = texts.map((text) => text.nativeText ?? text.text.text).join("");
    const node = { ...texts[0], id: `${parentId}:joined`, text: { ...texts[0].text, text: content }, textLines,
      nativeText: native === content ? undefined : native,
      bounds: texts.reduce((box, text) => union(box, text.bounds), null),
      textBounds: texts.reduce((box, text) => union(box, text.textBounds ?? text.bounds), null),
      textParts: texts.map((text) => text.id),
      joinedParts: texts.map((text) => ({ id: text.id, text: text.text, nativeText: text.nativeText, textLines: text.textLines })) };
    const runs = runsOf(native, textLines, node.text);
    if (runs.length > 1) node.text.runs = runs; else delete node.text.runs;
    for (const text of texts) {
      text.aggregated = text.text.text;
      delete text.text;
      delete text.textBounds;
    }
    joined.push(node);
  }
  return joined;
}

async function emptyBounds(step, node) {
  const drawn = asBox(await step("scene", { query: { query: "bounds", id: node.id } }));
  return drawn && (drawn.width === 0 || drawn.height === 0) ? { ...drawn, hidden: false, clipped: false, empty: true } : null;
}

const flatten = (node, out = []) => {
  if (!node) return out;
  out.push(node);
  for (const child of node.children ?? []) flatten(child, out);
  return out;
};

const ARIA_ROLE = { header: "heading" };

async function roles(step, nodes) {
  for (const node of nodes) {
    if (node.kind === "Fragment") continue;
    const own = await step("accessibility", { selector: `view:${node.id}` }).catch(() => null);
    if (own?.role) {
      node.role = ARIA_ROLE[own.role] ?? own.role;
      node.name = own.name;
    }
  }
}

async function namedSpans(step, reference, nodes, capture) {
  if (reference?.format !== "oc-layout/1") return [];
  const tree = await step("accessibility", {}).catch(() => null);
  if (capture) fs.writeFileSync(path.join(capture, "accessibility.json"), JSON.stringify(tree));
  const exposed = new Set(flatten(tree).filter((node) => node.role && node.name).map((node) => `${ARIA_ROLE[node.role] ?? node.role}[${node.name}]`));
  const present = new Set(nodes.filter((node) => node.role && node.name).map((node) => `${node.role}[${node.name}]`));
  const texts = nodes.filter((node) => node.text && !node.hidden && node.kind !== "Fragment");
  const found = [];
  const used = new Set();
  for (const wanted of reference.nodes) {
    const key = wanted.role && wanted.name ? `${String(wanted.role).toLowerCase()}[${wanted.name}]` : null;
    if (!key || wanted.testID || present.has(key) || !exposed.has(key)) continue;
    let best = null;
    for (const node of texts) {
      for (let at = node.text.text.indexOf(wanted.name); at >= 0; at = node.text.text.indexOf(wanted.name, at + 1)) {
        if (used.has(`${node.id}:${at}`)) continue;
        const box = await displayBox(step, node, at, at + wanted.name.length, true);
        if (!box) continue;
        const distance = Math.hypot(box.x - wanted.bounds[0], box.y - wanted.bounds[1]);
        if (!best || distance < best.distance) best = { node, at, box, distance };
      }
    }
    if (!best) continue;
    used.add(`${best.node.id}:${best.at}`);
    found.push({ id: `${best.node.id}:${best.at}:span`, parent: best.node.id, kind: "Span", role: String(wanted.role).toLowerCase(), name: wanted.name,
      bounds: best.box, hidden: false, background: null, opacity: 1, effectiveOpacity: best.node.effectiveOpacity, radius: 0 });
  }
  return found;
}

const squashText = (text) => text.replace(/\s+/g, " ").trim();

async function inlinePieces(step, reference, nodes) {
  if (reference?.format !== "oc-layout/1") return [];
  const texts = nodes.filter((node) => node.text && !node.hidden && node.kind !== "Fragment" && node.kind !== "Span");
  const whole = new Set(texts.map((node) => squashText(node.text.text)));
  const byId = new Map(reference.nodes.map((node) => [node.id, node]));
  const childrenOf = (id) => reference.nodes.filter((node) => node.text && byId.get(node.parent) && (node.parent === id || isInside(node, id)));
  const isInside = (node, id) => {
    for (let at = byId.get(node.parent); at; at = byId.get(at.parent)) if (at.id === id) return true;
    return false;
  };
  const found = [];
  const cursor = new Map();
  const range = async (node, at, length, content, partial) => {
    const box = await displayBox(step, node, at, at + length);
    if (!box) return;
    found.push({ id: `${node.id}:${at}:piece`, parent: node.id, kind: "Fragment", testID: null, bounds: box, textBounds: box,
      hidden: false, background: null, opacity: 1, effectiveOpacity: node.effectiveOpacity, radius: 0,
      text: pieceText(node, at, at + length, content, partial) });
  };
  const referenceWhole = new Set(reference.nodes.filter((node) => node.text?.content && !node.text.partial).map((node) => squashText(node.text.content)));
  const depth = (node) => {
    let n = 0;
    for (let at = byId.get(node.parent); at; at = byId.get(at.parent)) n += 1;
    return n;
  };
  const nearest = (wanted, candidates) => {
    const box = wanted.text.box ?? wanted.bounds;
    const middle = box ? box[1] + box[3] / 2 : 0;
    const distance = (node) => {
      const b = node.bounds;
      return Math.abs(b.y + b.height / 2 - middle);
    };
    return [...candidates].sort((a, b) => distance(a) - distance(b));
  };
  const cuttable = texts.filter((node) => !referenceWhole.has(squashText(node.text.text)));
  const wholeNear = (wanted) => {
    const box = wanted.text.box ?? wanted.bounds;
    const middle = box[1] + box[3] / 2;
    return texts.some((node) => squashText(node.text.text) === squashText(wanted.text.content)
      && Math.abs(node.bounds.y + node.bounds.height / 2 - middle) <= Math.max(box[3], node.bounds.height));
  };
  for (const wanted of reference.nodes) {
    if (!wanted.text?.content) continue;
    const content = wanted.text.content;
    if (whole.has(squashText(content)) && wholeNear(wanted)) continue;
    if (wanted.text.partial) {
      const inner = childrenOf(wanted.id).sort((a, b) => depth(b) - depth(a)).map((node) => node.text.content);
      let placed = false;
      for (const node of cuttable) {
        let rest = squashText(node.text.text);
        for (const piece of inner) rest = squashText(rest.replace(squashText(piece), " "));
        if (rest !== squashText(content)) continue;
        const inOrder = childrenOf(wanted.id).filter((child) => !childrenOf(wanted.id).some((outer) => outer !== child && isInside(child, outer.id)))
          .sort((a, b) => (a.text.box ?? a.bounds)[1] - (b.text.box ?? b.bounds)[1] || (a.text.box ?? a.bounds)[0] - (b.text.box ?? b.bounds)[0]).map((child) => child.text.content);
        const span = ownSpan(node.text.text, inOrder);
        if (!span) break;
        await range(node, span[0], span[1] - span[0], content, true);
        placed = true;
        break;
      }
      if (!placed) {
        for (const node of nearest(wanted, cuttable.filter((node) => inner.every((piece) => node.text.text.includes(piece))))) {
          const span = nestedSpan(node.text.text, content, inner);
          if (!span) continue;
          await range(node, span[0], span[1] - span[0], content, true);
          break;
        }
      }
      continue;
    }
    for (const node of nearest(wanted, cuttable.filter((node) => node.text.text.includes(content)))) {
      const from = cursor.get(node.id) ?? 0;
      const at = node.text.text.indexOf(content, from) >= 0 ? node.text.text.indexOf(content, from) : node.text.text.indexOf(content);
      if (at < 0 || node.text.text === content) continue;
      cursor.set(node.id, at + content.length);
      await range(node, at, content.length, content, false);
      break;
    }
  }
  return found;
}

async function dump(scheme) {
  const run = await session(scheme);
  const { step } = run;
  try {
    await play(run);
    const texts = await step("texts");
    const tree = treeOf(run.trace);
    const rgba = (value) => (value == null ? null : `#${value.toString(16).padStart(8, "0")}`);
    const nodes = [];
    const unavailable = [];
    progress(`${scheme}: measuring ${tree.size} views`);
    let count = 0;
    const named = new Map();
    for (const { testID } of tree.values()) named.set(testID, (named.get(testID) ?? 0) + 1);
    for (const node of tree.values()) {
      if (++count % 200 === 0) progress(`${scheme}: ${count} views`);
      const selector = node.testID && named.get(node.testID) === 1 ? `id:${node.testID}` : `view:${node.id}`;
      try {
        const bounds = await step("layout", { selector }) ?? await emptyBounds(step, node);
        if (!bounds) {
          unavailable.push({ ...node, selector, unavailable: "layout returned null" });
          continue;
        }
        const style = await step("view_style", { selector });
        const { content, ...entry } = node;
        const drawn = asBox(await step("scene", { query: { query: "bounds", id: node.id } }));
        const placed = drawn ? { ...bounds, x: drawn.x, y: drawn.y, width: drawn.width, height: drawn.height } : bounds;
        const result = { ...entry, bounds: placed, laidOut: bounds, hidden: bounds.hidden, background: rgba(style?.background_color),
          opacity: style?.opacity, effectiveOpacity: style?.effective_opacity };
        const shown = content === undefined ? "" : displayText(content);
        if (shown !== "") {
          const span = await step("span_style", { selector: spanSelector(node.id, content) });
          if (!span) throw new Error("no native span style");
          if (shown !== content) result.nativeText = content;
          result.text = { text: shown, color: rgba(span.color), fontSize: span.font_size,
            fontWeight: span.font_weight, lineHeight: span.line_height };
          if (!bounds.hidden && shown.trim()) {
            const laid = await textLines(step, node.id);
            if (laid) {
              result.textLines = laid;
              const runs = runsOf(content, laid, result.text);
              if (runs.length > 1) result.text.runs = runs;
            }
            const extent = await displayBox(step, result, 0, shown.length);
            if (extent) result.textBounds = extent;
          }
        }
        nodes.push(result);
      } catch (error) {
        unavailable.push({ ...node, selector, unavailable: String(error) });
      }
    }
    const reference = args.reference ? JSON.parse(fs.readFileSync(args.reference.replace("{scheme}", scheme), "utf8")) : null;
    await roles(step, nodes);
    nodes.push(...joinWrappedLines(reference, nodes));
    aggregates(reference, nodes);
    nodes.push(...await namedSpans(step, reference, nodes, run.capture));
    const pieces = await inlinePieces(step, reference, nodes);
    const cut = new Set(pieces.map((piece) => piece.parent));
    for (const node of nodes) {
      if (!cut.has(node.id) || !node.text) continue;
      node.fragmented = node.text.text;
      delete node.text;
      delete node.textBounds;
    }
    nodes.push(...pieces);
    const split = await fragments(step, reference, nodes);
    const holders = new Set(split.map((fragment) => fragment.parent));
    for (const node of nodes) {
      if (!holders.has(node.id)) continue;
      node.fragmented = node.text.text;
      delete node.text;
      delete node.textBounds;
    }
    nodes.push(...split);
    fs.writeFileSync(path.join(run.capture, "gtk.png"), Buffer.from(await step("screenshot"), "base64"));
    const expected = Object.values(texts).filter((text) => text !== "").sort();
    const actual = nodes.flatMap((node) => {
      if (node.fragmented) return [node.fragmented];
      if (node.aggregated) return [node.aggregated];
      return node.text && node.kind !== "Fragment" && !node.textParts ? [node.text.text] : [];
    }).sort();
    const missing = unavailable.filter((node) => node.testID || node.content !== undefined);
    if (missing.length) fs.writeFileSync(path.join(run.capture, "unavailable.json"), JSON.stringify({ missing }, null, 2));
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      fs.writeFileSync(path.join(run.capture, "unavailable.json"), JSON.stringify({ missing, expected, actual }, null, 2));
      throw new Error(`${args.unit} ${scheme}: a text on screen was not measured; see unavailable.json`);
    }
    fs.writeFileSync(path.join(run.capture, "gtk.layout.json"), JSON.stringify(
      { source: "nsh-gtk", unit: args.unit, scheme, viewport: { width: args.width, height: args.height }, nodes }, null, 2));
  } finally {
    await run.close();
  }
}

for (const scheme of schemes) await dump(scheme);
