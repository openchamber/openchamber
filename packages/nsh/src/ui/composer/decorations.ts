import { platform, signal, token } from "nsh";
import type { InputDecoration } from "nsh/base";
import { FileIcons } from "openchamber-native";
import type { Chip, Reading, Segment } from "openchamber-native";

import { fileTypeIconName } from "@/lib/fileTypeIconName";

import { fileTypeIconAsset } from "../file-type-icon";
import { CHIP_ICONS } from "./chipIcons";
import type { ChipIcon } from "./chipIcons";

export type ChipStyle = { fontSize: number; light: boolean; linkIcon?: (chip: Chip) => ChipIcon | undefined; pressable: (chip: Chip) => boolean };

// The web build runs where React's own composer runs (ReferenceChipWidget), on any form factor.
export const CHIPS_LIKE_REACT = platform.os === "macos" || platform.os === "linux" || platform.os === "windows" || platform.os === "web";

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|heic|avif|bmp|svg|tiff?)$/i;

const STYLE_COLOR = new Map([
  ["mentionFile", () => token("status-info")],
  ["mentionAgent", () => token("status-success")],
  ["mentionCommand", () => token("primary")],
  ["mentionSnippet", () => token("status-warning")],
  ["path", () => token("status-info")],
  ["link", () => token("status-info")],
  ["linkUrl", () => token("muted-foreground")],
  ["heading", () => token("syntax-keyword")],
  ["attention", () => token("status-warning")],
  ["blockquote", () => token("muted-foreground")],
  ["listMarker", () => token("syntax-keyword")],
  ["marker", () => token("muted-foreground")],
  ["codeText", () => token("syntax-foreground")],
  ["syntaxKeyword", () => token("syntax-keyword")],
  ["syntaxString", () => token("syntax-string")],
  ["syntaxNumber", () => token("syntax-number")],
  ["syntaxComment", () => token("syntax-comment")],
  ["syntaxFunction", () => token("syntax-function")],
  ["syntaxType", () => token("syntax-type")],
  ["syntaxVariable", () => token("syntax-variable")],
  ["syntaxOperator", () => token("syntax-operator")],
]);

const inFence = (style: string) => style === "codeFence" || style === "codeText" || style.startsWith("syntax");

const TECHNICAL = new Set(["code", "path", "linkUrl", "mentionFile", "mentionAgent", "mentionCommand", "mentionSnippet"]);
const technical = (segment: Segment) => TECHNICAL.has(segment.style) || inFence(segment.style);

function segmentDecoration(segment: Segment): InputDecoration {
  const d: InputDecoration = { start: segment.start, end: segment.end };
  const color = STYLE_COLOR.get(segment.style);
  if (color) d.color = color();
  if (segment.style === "code") {
    d.backgroundColor = token("surface-muted");
    d.borderRadius = 6;
  }
  if (inFence(segment.style)) d.backgroundColor = token("surface-subtle");
  if (segment.style === "link") d.underline = true;
  if (segment.style === "attention" || segment.strong) d.fontWeight = 600;
  if (segment.emphasis) d.fontStyle = "italic";
  if (technical(segment)) d.ltr = true;
  return d;
}

function chipIcon(chip: Chip, label: string): ChipIcon {
  if (chip.kind === "agent") return "agent";
  if (chip.kind === "session") return "session";
  if (chip.kind === "skill") return "skill";
  if (chip.kind === "folder") return "folder";
  if (chip.kind === "snippet") return "file";
  return IMAGE_EXTENSIONS.test(label) ? "image" : "file";
}

const LABEL_MAX = 40;

function clipLabel(label: string): string {
  return label.length <= LABEL_MAX ? label : `${label.slice(0, LABEL_MAX - 1)}…`;
}

const fileIcons = new Map<string, string>();

/** Bumps when a file type icon finishes loading, for the composers to paint their chips again. */
export const fileIconRevision = signal(0);

/**
 * The web runtime leaves packages/ui's sprite out of `FileIcons` (the page has it), so there the
 * chip reads the same icon from the app's own file type assets. Until it arrives the chip keeps
 * the generic file glyph.
 */
function loadFileIcon(id: string, name: string, light: boolean) {
  fileIcons.set(id, "");
  const asset = fileTypeIconAsset(name, undefined, light ? "light" : "dark");
  void fetch(asset.url)
    .then((response) => (response.ok ? response.text() : ""))
    .then((svg) => {
      if (!svg.includes("<svg")) return;
      fileIcons.set(id, svg);
      fileIconRevision.update((n) => n + 1);
    })
    .catch(() => undefined);
}

function fileIcon(name: string, light: boolean): string {
  const id = fileTypeIconName(name, { themeVariant: light ? "light" : "dark" });
  let svg = fileIcons.get(id);
  if (svg === undefined) {
    svg = FileIcons.svg(id);
    if (svg) fileIcons.set(id, svg);
    else loadFileIcon(id, name, light);
  }
  return svg;
}

export const chipKey = (index: number) => `chip-${index}`;

export const chipLabel = (chip: Chip, text: string) => chip.label || text.slice(chip.labelStart, chip.labelEnd);

function chipDecoration(chip: Chip, text: string, style: ChipStyle): InputDecoration {
  const pad = 6;
  const gap = 4;
  const icon = Math.round(style.fontSize * 1.1);
  const label = chipLabel(chip, text);
  return {
    start: chip.start,
    end: chip.end,
    backgroundColor: token("composer-chip-background"),
    borderColor: token("oc-edge"),
    borderRadius: 6,
    height: Math.round(style.fontSize * 1.3),
    atomic: true,
    icon: CHIP_ICONS[style.linkIcon?.(chip) ?? chipIcon(chip, label)],
    iconColor: token("foreground"),
    iconInset: pad,
    iconSize: icon,
    label: clipLabel(label),
    labelInset: pad + icon + gap,
    color: token("foreground"),
    fontScale: 0.875,
    spaceAfter: pad,
  };
}

function reactChipDecoration(chip: Chip, index: number, text: string, style: ChipStyle): InputDecoration {
  const scale = 0.875;
  const em = style.fontSize * scale;
  const inset = 1 + 6;
  const gap = 4;
  const icon = em * 1.1;
  const label = chipLabel(chip, text);
  const missing = chip.kind === "missing";
  const color = token(missing ? "muted-foreground" : "foreground");
  const isFile = missing || chip.kind === "file" || chip.kind === "attachment";
  const svg = isFile ? fileIcon(label, style.light) : "";
  const d: InputDecoration = {
    key: chipKey(index),
    start: chip.start,
    end: chip.end,
    backgroundColor: token("composer-chip-background"),
    borderColor: token("oc-edge"),
    borderRadius: 6,
    height: em * 1.3,
    atomic: true,
    icon: svg || CHIP_ICONS[style.linkIcon?.(chip) ?? chipIcon(chip, label)],
    iconColor: color,
    iconInset: inset,
    iconSize: icon,
    label,
    labelInset: inset + icon + gap,
    color,
    fontScale: scale,
    spaceAfter: inset,
    margin: 1,
    maxWidth: 288,
  };
  if (svg) d.iconOriginal = true;
  if (missing) d.borderStyle = "dashed";
  if (style.pressable(chip)) d.cursor = "pointer";
  return d;
}

export function decorationsFor(reading: Reading, text: string, style: ChipStyle): InputDecoration[] {
  const out: InputDecoration[] = [];
  const technicalRuns: { start: number; end: number }[] = [];
  let chip = 0;
  for (const segment of reading.segments) {
    if (technical(segment)) {
      const last = technicalRuns.at(-1);
      if (last && segment.start <= last.end) last.end = Math.max(last.end, segment.end);
      else technicalRuns.push({ start: segment.start, end: segment.end });
    }
    while (chip < reading.chips.length && reading.chips[chip].end <= segment.start) chip += 1;
    const inside = chip < reading.chips.length && reading.chips[chip].start <= segment.start && segment.end <= reading.chips[chip].end;
    if (!inside) out.push(segmentDecoration(segment));
  }
  reading.chips.forEach((c, index) => {
    const d = CHIPS_LIKE_REACT ? reactChipDecoration(c, index, text, style) : chipDecoration(c, text, style);
    if (technicalRuns.some((run) => run.start < c.start && c.end < run.end)) d.ltr = true;
    out.push(d);
  });
  out.sort((a, b) => a.start - b.start);
  return out;
}
