import { token } from "nsh";
import type { InputDecoration } from "nsh/base";
import type { Chip, Reading, Segment } from "openchamber-native";

import { CHIP_ICONS } from "./chipIcons";
import type { ChipIcon } from "./chipIcons";

export type ChipMetrics = { fontSize: number };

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
]);

function segmentDecoration(segment: Segment): InputDecoration {
  const d: InputDecoration = { start: segment.start, end: segment.end };
  const color = STYLE_COLOR.get(segment.style);
  if (color) d.color = color();
  if (segment.style === "code") {
    d.backgroundColor = token("surface-muted");
    d.borderRadius = 6;
  }
  if (segment.style === "codeFence") d.backgroundColor = token("surface-subtle");
  if (segment.style === "link") d.underline = true;
  if (segment.style === "attention" || segment.strong) d.fontWeight = 600;
  if (segment.emphasis) d.fontStyle = "italic";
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

function chipDecoration(chip: Chip, text: string, metrics: ChipMetrics): InputDecoration {
  const pad = 6;
  const gap = 4;
  const icon = Math.round(metrics.fontSize * 1.1);
  const label = chip.label || text.slice(chip.labelStart, chip.labelEnd);
  return {
    start: chip.start,
    end: chip.end,
    backgroundColor: token("composer-chip-background"),
    borderColor: token("oc-edge"),
    borderRadius: 6,
    height: Math.round(metrics.fontSize * 1.3),
    atomic: true,
    icon: CHIP_ICONS[chipIcon(chip, label)],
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

export function decorationsFor(reading: Reading, text: string, metrics: ChipMetrics): InputDecoration[] {
  const out: InputDecoration[] = [];
  let chip = 0;
  for (const segment of reading.segments) {
    while (chip < reading.chips.length && reading.chips[chip].end <= segment.start) chip += 1;
    const inside = chip < reading.chips.length && reading.chips[chip].start <= segment.start && segment.end <= reading.chips[chip].end;
    if (!inside) out.push(segmentDecoration(segment));
  }
  for (const c of reading.chips) out.push(chipDecoration(c, text, metrics));
  out.sort((a, b) => a.start - b.start);
  return out;
}
