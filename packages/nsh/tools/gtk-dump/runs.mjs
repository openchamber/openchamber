import { displayOffsets, displayText, nativeRange } from "./native-text.mjs";

export const hex = (value) => `#${(value >>> 0).toString(16).padStart(8, "0")}`;

export const runSize = (run, fallback) => {
  const size = /(\d+(?:\.\d+)?)px/.exec(String(run.font ?? "").split("\n")[0]);
  return size ? Number(size[1]) : fallback;
};

const runFont = (run, fallback) => {
  const font = { size: runSize(run, fallback), weight: run.weight };
  if (run.italic) font.style = "italic";
  return font;
};

const laidRuns = (lines) => (lines ?? []).flatMap((line) => line.runs ?? [])
  .filter((run) => !run.ellipsis && run.text_end > run.text_start)
  .sort((a, b) => a.text_start - b.text_start);

export function runsOf(content, lines, text) {
  return laidRuns(lines).map((run) => ({
    content: displayText(content.slice(run.text_start, run.text_end)),
    color: hex(run.color),
    font: runFont(run, text.fontSize),
  })).filter((run) => run.content !== "");
}

export function pieceText(node, at, end, content, partial) {
  const { runs: _runs, ...base } = node.text;
  const native = node.nativeText ?? base.text;
  const [from, to] = nativeRange(displayOffsets(native), at, end);
  const covered = laidRuns(node.textLines).filter((run) => run.text_start < to && run.text_end > from)
    .map((run) => ({
      content: displayText(native.slice(Math.max(from, run.text_start), Math.min(to, run.text_end))),
      color: hex(run.color),
      font: runFont(run, base.fontSize),
    }));
  const shown = covered.filter((run) => run.content.trim());
  const key = (run) => `${run.color}|${run.font.size}|${run.font.weight}|${run.font.style ?? ""}`;
  const weight = new Map();
  for (const run of shown) weight.set(key(run), (weight.get(key(run)) ?? 0) + run.content.length);
  const main = partial ? shown.find((run) => weight.get(key(run)) === Math.max(...weight.values())) : shown[0] ?? covered[0];
  if (!main) {
    const unstyled = { ...base, text: content };
    if (partial) unstyled.partial = true;
    return unstyled;
  }
  const text = { ...base, text: content, color: main.color, fontSize: main.font.size, fontWeight: main.font.weight };
  if (partial) text.partial = true;
  else if (new Set(shown.map(key)).size > 1) text.runs = covered;
  return text;
}

export function restylePieces(layout) {
  const byId = new Map(layout.nodes.map((node) => [node.id, node]));
  let changed = 0;
  for (const node of layout.nodes) {
    const pieceAt = /^[^:]*:(\d+)/.exec(String(node.id))?.[1];
    if (node.kind !== "Fragment" || !node.text || pieceAt === undefined) continue;
    const parent = byId.get(node.parent);
    if (!parent?.textLines) continue;
    const native = parent.nativeText ?? parent.text?.text ?? parent.fragmented ??
      (node.text.runs ?? []).map((run) => run.content).join("");
    const whole = displayText(native);
    const source = { text: { ...node.text, text: whole }, nativeText: native, textLines: parent.textLines };
    const at = Number(pieceAt);
    const length = node.text.partial ? whole.length : node.text.text.length;
    node.text = pieceText(source, at, at + length, node.text.text, node.text.partial);
    changed += 1;
  }
  for (const node of layout.nodes) {
    if (node.text?.runs && node.textLines) node.text.runs = runsOf(node.nativeText ?? node.text.text, node.textLines, node.text);
  }
  return changed;
}

export function ownSpan(text, inner) {
  const covered = new Array(text.length).fill(false);
  let from = 0;
  for (const piece of inner) {
    const at = text.indexOf(piece, from);
    if (at < 0) continue;
    covered.fill(true, at, at + piece.length);
    from = at + piece.length;
  }
  const first = covered.indexOf(false);
  const last = covered.lastIndexOf(false);
  return first < 0 ? null : [first, last + 1];
}

export function nestedSpan(text, content, inner) {
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pieces = inner.length ? `(?:(?:${inner.map(escape).join("|")})\\s*)*` : "";
  const words = content.split(/\s+/).filter(Boolean).map(escape);
  if (!words.length) return null;
  const found = new RegExp(words.join(`\\s*${pieces}`)).exec(text);
  return found ? [found.index, found.index + found[0].length] : null;
}
