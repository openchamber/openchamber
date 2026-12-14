import type { CanvasRenderingContext2D, CanvasSize } from "nsh";

import { colorAlpha, mixColor, tintColor, toHexColor } from "@/lib/theme/color";
import { getReadableThemeColors } from "@/lib/theme/readableColors";
import { withPrColors } from "@/lib/theme/themes/prColors";
import type { Theme } from "@/types/theme";

import type { ThemeSchematicLayout } from "./theme-schematic";

const DESKTOP_SIZE = { width: 240, height: 150 };
const PHONE_SIZE = { width: 100, height: 180 };
const CONTEXT_USAGE = 0.34;
const TURN = Math.PI * 2;

export function schematicSize(layout: ThemeSchematicLayout): CanvasSize {
  return layout === "phone" ? PHONE_SIZE : DESKTOP_SIZE;
}

type Paint = readonly [color: string, opacity: number];

function halfMix(first: string, second: string, space: "oklab" | "srgb"): Paint {
  const a = toHexColor(first);
  const b = toHexColor(second);
  if (a === null || b === null) return [`color-mix(in ${space}, ${first} 50%, ${second})`, 1];
  const firstAlpha = colorAlpha(first) ?? 1;
  const secondAlpha = colorAlpha(second) ?? 1;
  const total = firstAlpha + secondAlpha;
  if (total === 0) return [a, 0];
  const mix = space === "oklab" ? tintColor : mixColor;
  return [mix(a.slice(0, 7), b.slice(0, 7), firstAlpha / total), total / 2];
}

export function resolveSchematicColors(source: Theme) {
  const theme = withPrColors(source);
  const { surface, interactive, status, primary, chat, markdown, pr, syntax } = theme.colors;
  const dark = theme.metadata.variant === "dark";
  const readable = getReadableThemeColors(theme);
  const chatBackground = chat?.background || surface.background;
  return {
    background: surface.background,
    foreground: surface.foreground,
    muted: surface.muted,
    mutedForeground: surface.mutedForeground,
    elevated: surface.elevated,
    elevatedForeground: surface.elevatedForeground || surface.foreground,
    border: interactive.border,
    primary: primary.base,
    success: status.success,
    info: status.info,
    warning: status.warning,
    titleRest: halfMix(surface.foreground, surface.mutedForeground, "oklab"),
    selection: interactive.selection,
    selectionForeground: readable.selectionForeground,
    text: surface.foreground,
    bold: markdown?.bold || surface.foreground,
    inlineCode: markdown?.inlineCode || syntax.base.string,
    inlineCodeBackground: markdown?.inlineCodeBackground || chatBackground,
    userBubble: chat?.userMessageBackground ?? surface.elevated,
    chatDivider: chat?.divider ?? interactive.border,
    effort: readable.status.warning,
    prOpen: pr?.open ?? status.success,
    prMerged: pr?.merged ?? status.info,
    panel: dark ? [surface.muted, 1] as const : halfMix(surface.muted, surface.background, "srgb"),
    edgeRing: dark ? "rgb(255 255 255 / 0.08)" : "rgb(0 0 0 / 0.14)",
    boxOpacity: dark ? 0.03 : 0.04,
  };
}

type Colors = ReturnType<typeof resolveSchematicColors>;

function painter(ctx: CanvasRenderingContext2D, c: Colors) {
  const fill = (color: string, opacity: number) => {
    ctx.fillStyle = color;
    ctx.globalAlpha = opacity;
    ctx.fill();
  };
  const stroke = (color: string, width: number, opacity = 1) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = opacity;
    ctx.stroke();
  };
  const rectangle = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };
  const rect = (x: number, y: number, w: number, h: number, color: string, r = 0, opacity = 1) => {
    if (r === 0) {
      ctx.fillStyle = color;
      ctx.globalAlpha = opacity;
      ctx.fillRect(x, y, w, h);
    } else {
      rectangle(x, y, w, h, r);
      fill(color, opacity);
    }
  };
  const edge = (x: number, y: number, w: number, h: number, r: number, color = c.edgeRing, opacity = 1) => {
    rectangle(x + 0.25, y + 0.25, w - 0.5, h - 0.5, r - 0.25);
    stroke(color, 0.5, opacity);
  };
  const bar = (x: number, y: number, w: number, color: string, h = 4.5, opacity = 1) => {
    rect(x, y, w, h, color, h / 2, opacity);
  };
  const circle = (x: number, y: number, r: number, end = TURN, start = 0) => {
    ctx.beginPath();
    ctx.arc(x, y, r, start, end);
  };
  const dot = (x: number, y: number, r: number, color: string, opacity = 1) => {
    circle(x, y, r);
    fill(color, opacity);
  };
  const ring = (x: number, y: number, r: number, color: string, width = 1.3, opacity = 1) => {
    circle(x, y, r);
    stroke(color, width, opacity);
  };
  const meter = (x: number, y: number, track: string, opacity = 1) => {
    ring(x, y, 3, track, 1.3, opacity);
    const start = -Math.PI / 2;
    circle(x, y, 3, start + TURN * CONTEXT_USAGE, start);
    stroke(c.success, 1.3);
  };
  const code = (x: number, y: number, w: number) => {
    rect(x - 2, y - 2, w + 4, 8.5, c.inlineCodeBackground, 2.5, 0.5);
    rect(x - 2, y - 2, w + 4, 8.5, c.foreground, 2.5, 0.04);
    bar(x, y, w, c.inlineCode, 4.5, 0.9);
  };
  const triangle = (x: number, y: number, outline: boolean) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 6, y + 3.5);
    ctx.lineTo(x, y + 7);
    ctx.closePath();
    if (outline) {
      ctx.lineJoin = "round";
      stroke(c.primary, 1.2);
    } else {
      fill(c.elevatedForeground, 0.3);
    }
  };
  const chart = (x: number, y: number, w: number, h: number) => {
    rect(x, y, w, h, c.foreground, 4, c.boxOpacity);
    bar(x + 4, y + 4, 30, c.mutedForeground, 3);
    bar(x + 4, y + 10, 12, c.text, 4, 0.9);
    const plotX = x + 4;
    const plotW = w - 8;
    const plotY = y + 19;
    const plotH = h - 25;
    const points = [[0, 0.75], [0.18, 0.65], [0.36, 0.8], [0.55, 0.62], [0.72, 0.3], [0.86, 0.1], [1, 0]];
    const plotted = points.map(([px, v]) => [
      Number((plotX + px * plotW).toFixed(1)),
      Number((plotY + (v + 0.1) * plotH * 0.9).toFixed(1)),
    ] as const);
    const line = () => {
      ctx.beginPath();
      ctx.moveTo(plotted[0][0], plotted[0][1]);
      for (const [px, py] of plotted.slice(1)) ctx.lineTo(px, py);
    };
    const [lastX, lastY] = plotted[plotted.length - 1];
    const floor = plotY + plotH;
    const gradient = ctx.createLinearGradient(0, lastY, 0, floor);
    gradient.addColorStop(0, c.primary);
    gradient.addColorStop(1, "transparent");
    line();
    ctx.lineTo(plotX + plotW, floor);
    ctx.lineTo(plotX, floor);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.globalAlpha = 0.28;
    ctx.fill();
    line();
    stroke(c.primary, 1.3);
    dot(lastX, plotY + 0.1 * plotH * 0.9, 1.8, c.primary);
  };
  return { rect, edge, bar, dot, ring, meter, code, triangle, chart };
}

type Mark = "running" | "unread" | "merged" | "open" | null;
const IN_WORK: ReadonlyArray<readonly [number, Mark]> = [[32, "running"], [26, "unread"], [36, null]];
const PROJECTS: ReadonlyArray<readonly [number, Mark, boolean?]> = [[30, null], [28, "merged", true], [36, "open"], [24, null]];

function desktop(ctx: CanvasRenderingContext2D, c: Colors) {
  const { rect, edge, bar, dot, ring, meter, code, triangle, chart } = painter(ctx, c);
  const { width: w, height: h } = DESKTOP_SIZE;
  const sidebarWidth = 64;
  const rail = 14;
  const railX = w - rail + 4;
  rect(0, 0, w, h, c.background);
  rect(0, 0, sidebarWidth, h, c.muted);
  rect(sidebarWidth - 0.5, 0, 0.5, h, c.border);

  let y = 14;
  const caption = (width: number) => {
    bar(8, y, width, c.mutedForeground, 4);
    y += 13;
  };
  const row = (width: number, mark: Mark, selected = false) => {
    if (selected) rect(4, y - 5, sidebarWidth - 8, 15, c.selection, 4, 0.7);
    const [color, opacity] = c.titleRest;
    bar(11, y, width, selected ? c.selectionForeground : mark === "unread" ? c.foreground : color, 4.5,
      selected || mark === "unread" ? 1 : opacity);
    const cx = sidebarWidth - 11;
    const cy = y + 2.25;
    if (mark === "running") ring(cx, cy, 2.8, c.info);
    if (mark === "unread") dot(cx, cy, 3, c.success);
    if (mark === "merged" || mark === "open") {
      rect(cx - 3, cy - 3, 6, 6, mark === "merged" ? c.prMerged : c.prOpen, 1.6);
    }
    y += 14;
  };
  caption(20);
  for (const [width, mark] of IN_WORK) row(width, mark);
  y += 5;
  caption(24);
  for (const [width, mark, selected] of PROJECTS) row(width, mark, selected);

  bar(sidebarWidth + 9, 7, 48, c.foreground);
  meter(railX - 15, 9.25, c.mutedForeground, 0.3);
  rect(railX - 8, 7, 4.5, 4.5, c.mutedForeground, 1.2);
  rect(railX + 1, 7, 4.5, 4.5, c.mutedForeground, 1.2);
  for (let index = 0; index < 7; index += 1) {
    rect(railX + 1, 23 + index * 11, 4.5, 4.5, index === 0 ? c.foreground : c.mutedForeground, 1.2);
  }

  const pw = 52;
  const px = w - rail - pw - 3;
  const py = 21;
  const ph = 80;
  const [panelColor, panelOpacity] = c.panel;
  rect(px, py, pw, ph, panelColor, 5, panelOpacity);
  edge(px, py, pw, ph, 5);
  let ry = py + 7;
  bar(px + 6, ry, 18, c.foreground, 4);
  ry += 9;
  bar(px + 6, ry, pw - 12, c.chatDivider, 2.4);
  bar(px + 6, ry, (pw - 12) * CONTEXT_USAGE, c.success, 2.4);
  ry += 8;
  for (const [color, width] of [[c.prOpen, 18], [c.prMerged, 14]] as const) {
    ring(px + 8.5, ry + 2, 2.2, color, 1.1);
    bar(px + 13, ry, width, color, 4);
    bar(px + 16 + width, ry, pw - 22 - width, c.mutedForeground, 4);
    ry += 9;
  }
  ry += 3;
  bar(px + 6, ry, 22, c.foreground, 4);
  ry += 9;
  for (const width of [22, 28]) {
    ring(px + 8.5, ry + 2, 2.2, c.success, 1.1);
    bar(px + 13, ry, width, c.mutedForeground, 4);
    ry += 9;
  }

  const c0 = sidebarWidth + 10;
  const c1 = px - 9;
  const cw = c1 - c0;
  rect(c1 - 54, 18, 54, 14, c.userBubble, 5);
  edge(c1 - 54, 18, 54, 14, 5, c.primary, 0.05);
  bar(c0, 40, 20, c.text, 4.5, 0.9);
  code(c0 + 25, 40, 16);
  bar(c0 + 47, 40, cw - 47, c.text, 4.5, 0.9);
  chart(c0 - 1, 50, cw + 2, 44);
  dot(c0 + 2.5, 104.25, 1.7, c.text, 0.9);
  code(c0 + 8, 102, 14);
  bar(c0 + 26, 102, cw - 26, c.bold);

  const kh = 28;
  const ky = h - kh - 6;
  const by = ky + kh - 10;
  rect(c0 - 3, ky, cw + 6, kh, c.elevated, 7);
  edge(c0 - 3, ky, cw + 6, kh, 7);
  bar(c0 + 4, ky + 7, cw * 0.6, c.mutedForeground, 4.5, 0.6);
  ring(c0 + 6, by + 2.25, 2.8, c.elevatedForeground);
  bar(c1 - 58, by, 14, c.elevatedForeground);
  bar(c1 - 41, by, 12, c.effort, 4.5, 0.75);
  ring(c1 - 22, by + 2.25, 2.6, c.success);
  bar(c1 - 17, by, 9, c.success);
  triangle(c1 - 6, by - 1, false);
}

function phone(ctx: CanvasRenderingContext2D, c: Colors) {
  const { rect, edge, bar, dot, ring, meter, code, triangle, chart } = painter(ctx, c);
  const { width: w, height: h } = PHONE_SIZE;
  const c0 = 8;
  const cw = w - 16;
  const cardY = 35;
  const cardH = 40;
  rect(0, 0, w, h, c.background);
  for (const index of [0, 1, 2]) bar(8, 9 + index * 3, 7, c.mutedForeground, 1.6);
  bar(20, 10, 34, c.foreground);
  meter(w - 22, 12.5, c.border);
  rect(w - 13, 9.5, 6, 6, c.mutedForeground, 1.6);
  dot(w - 7, 9, 2.2, c.background);
  dot(w - 7, 9, 1.4, c.warning);

  bar(c0, 25, cw * 0.9, c.text, 4.5, 0.9);
  chart(c0 - 1, cardY, cw + 2, cardH);
  let y = cardY + cardH + 8;
  for (const width of [cw * 0.95, cw * 0.8]) {
    bar(c0, y, width, c.text, 4.5, 0.9);
    y += 10;
  }
  const codeLine1 = y + 3;
  const codeLine2 = codeLine1 + 11;
  const meta = codeLine1 + 23;
  bar(c0, codeLine1, 22, c.text, 4.5, 0.9);
  code(c0 + 27, codeLine1, 26);
  bar(c0 + 59, codeLine1, cw - 59, c.text, 4.5, 0.9);
  bar(c0, codeLine2, 10, c.text, 4.5, 0.9);
  code(c0 + 15, codeLine2, 26);
  bar(c0 + 47, codeLine2, 24, c.text, 4.5, 0.9);
  bar(c0, meta, 40, c.mutedForeground, 3.5);

  const kh = 32;
  const ky = h - kh - 6;
  const by = ky + kh - 10;
  rect(5, ky, w - 10, kh, c.elevated, 8);
  edge(5, ky, w - 10, kh, 8);
  ring(12, ky + 9.5, 2.8, c.elevatedForeground);
  bar(19, ky + 7, 50, c.elevatedForeground);
  triangle(w - 15, ky + 6, true);
  bar(10, by, 22, c.elevatedForeground, 4.5, 0.8);
  bar(35, by, 14, c.effort, 4.5, 0.75);
  bar(w - 24, by, 14, c.success);
}

export function drawThemeSchematic(
  ctx: CanvasRenderingContext2D,
  size: CanvasSize,
  layout: ThemeSchematicLayout,
  colors: Colors,
  splitColors?: Colors,
) {
  const { width, height } = schematicSize(layout);
  const scale = Math.min(size.width / width, size.height / height);
  if (scale <= 0) return;
  const draw = layout === "phone" ? phone : desktop;
  ctx.save();
  ctx.translate((size.width - width * scale) / 2, (size.height - height * scale) / 2);
  ctx.scale(scale, scale);
  draw(ctx, colors);
  if (splitColors) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(width * 0.62, 0);
    ctx.lineTo(width * 0.38, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.clip();
    draw(ctx, splitColors);
  }
  ctx.restore();
}
