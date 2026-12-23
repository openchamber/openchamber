import React from 'react';

import { getReadableThemeColors } from '@/lib/theme/readableColors';
import { withPrColors } from '@/lib/theme/themes/prColors';
import type { Theme } from '@/types/theme';

export type ThemeSchematicLayout = 'desktop' | 'phone';

interface ThemeSchematicProps {
  theme: Theme;
  splitWith?: Theme;
  layout: ThemeSchematicLayout;
  className?: string;
}

export function ThemeSchematic({ theme, splitWith, layout, className }: ThemeSchematicProps) {
  const clipId = React.useId();
  const size = layout === 'phone' ? PHONE_SIZE : DESKTOP_SIZE;
  const Draw = layout === 'phone' ? PhoneDrawing : DesktopDrawing;
  const colors = React.useMemo(() => resolveColors(theme), [theme]);
  const splitColors = React.useMemo(() => (splitWith ? resolveColors(splitWith) : null), [splitWith]);

  return (
    <svg aria-hidden viewBox={`0 0 ${size.w} ${size.h}`} className={className}>
      <Draw c={colors} />
      {splitColors ? (
        <>
          <defs>
            <clipPath id={clipId}>
              <polygon points={`0,0 ${size.w * 0.62},0 ${size.w * 0.38},${size.h} 0,${size.h}`} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            <Draw c={splitColors} />
          </g>
        </>
      ) : null}
    </svg>
  );
}

type Colors = ReturnType<typeof resolveColors>;

const mix = (color: string, percent: number, base = 'transparent') => `color-mix(in oklab, ${color} ${percent}%, ${base})`;

function resolveColors(source: Theme) {
  const theme = withPrColors(source);
  const { surface, interactive, status, primary, chat, markdown, pr, syntax } = theme.colors;
  const dark = theme.metadata.variant === 'dark';
  const readable = getReadableThemeColors(theme);
  const chatBackground = chat?.background || surface.background;
  return {
    background: surface.background,
    foreground: surface.foreground,
    chatBackground,
    // Approximate the translucent frame without sampling the active window's backdrop.
    frame: `color-mix(in srgb, ${surface.foreground} ${dark ? 13 : 6}%, ${dark ? surface.muted : chatBackground})`,
    quietIcon: mix(surface.mutedForeground, 60, surface.background),
    mutedForeground: surface.mutedForeground,
    elevated: surface.elevated,
    elevatedForeground: surface.elevatedForeground || surface.foreground,
    border: interactive.border,
    primary: primary.base,
    success: status.success,
    info: status.info,
    warning: status.warning,
    titleRest: `color-mix(in oklab, ${surface.foreground} 50%, ${surface.mutedForeground})`,
    selection: mix(interactive.selection, 70),
    selectionForeground: readable.selectionForeground,
    text: mix(surface.foreground, 90),
    bold: markdown?.bold || surface.foreground,
    inlineCode: mix(markdown?.inlineCode || syntax.base.string, 90),
    inlineCodeBackground: mix(markdown?.inlineCodeBackground || chatBackground, 50),
    inlineCodeWash: mix(surface.foreground, 4),
    userBubble: chat?.userMessageBackground ?? surface.elevated,
    chatDivider: chat?.divider ?? interactive.border,
    effort: mix(readable.status.warning, 75),
    prOpen: pr?.open ?? status.success,
    prMerged: pr?.merged ?? status.info,
    edgeRing: dark ? 'rgb(255 255 255 / 0.08)' : 'rgb(0 0 0 / 0.14)',
    box: mix(surface.foreground, dark ? 3 : 4),
  };
}

interface RectProps { x: number; y: number; w: number; h: number; fill: string; r?: number }

const Rect = ({ x, y, w, h, fill, r = 0 }: RectProps) => <rect x={x} y={y} width={w} height={h} rx={r} style={{ fill }} />;
const Bar = ({ x, y, w, fill, h = 4.5 }: { x: number; y: number; w: number; fill: string; h?: number }) => (
  <rect x={x} y={y} width={w} height={h} rx={h / 2} style={{ fill }} />
);
const Ring = ({ cx, cy, r, stroke, width = 1.3 }: { cx: number; cy: number; r: number; stroke: string; width?: number }) => (
  <circle cx={cx} cy={cy} r={r} style={{ fill: 'none', stroke, strokeWidth: width }} />
);
const Dot = ({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) => (
  <circle cx={cx} cy={cy} r={r} style={{ fill }} />
);
const Meter = ({ cx, cy, r, track, arc, value }: { cx: number; cy: number; r: number; track: string; arc: string; value: number }) => {
  const length = 2 * Math.PI * r;
  return (
    <g transform={`rotate(-90 ${cx} ${cy})`}>
      <circle cx={cx} cy={cy} r={r} style={{ fill: 'none', stroke: track, strokeWidth: 1.3 }} />
      <circle cx={cx} cy={cy} r={r} strokeDasharray={`${length * value} ${length}`} style={{ fill: 'none', stroke: arc, strokeWidth: 1.3 }} />
    </g>
  );
};
const Code = ({ x, y, w, c }: { x: number; y: number; w: number; c: Colors }) => (
  <>
    <Rect x={x - 2} y={y - 2} w={w + 4} h={8.5} r={2.5} fill={c.inlineCodeBackground} />
    <Rect x={x - 2} y={y - 2} w={w + 4} h={8.5} r={2.5} fill={c.inlineCodeWash} />
    <Bar x={x} y={y} w={w} fill={c.inlineCode} />
  </>
);

function ChartCard({ x, y, w, h, c }: { x: number; y: number; w: number; h: number; c: Colors }) {
  const gradientId = React.useId();
  const points = [[0, 0.75], [0.18, 0.65], [0.36, 0.8], [0.55, 0.62], [0.72, 0.3], [0.86, 0.1], [1, 0]];
  const plotX = x + 4;
  const plotW = w - 8;
  const plotY = y + 19;
  const plotH = h - 25;
  const plotted = points.map(([px, v]) => [plotX + px * plotW, plotY + (v + 0.1) * plotH * 0.9]);
  const line = plotted.map(([px, py], index) => `${index ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');
  const last = plotted[plotted.length - 1];
  return (
    <>
      <Rect x={x} y={y} w={w} h={h} r={4} fill={c.box} />
      <Bar x={x + 4} y={y + 4} w={30} h={3} fill={c.mutedForeground} />
      <Bar x={x + 4} y={y + 10} w={12} h={4} fill={c.text} />
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: c.primary, stopOpacity: 0.28 }} />
          <stop offset="1" style={{ stopColor: c.primary, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <path d={`${line} L${plotX + plotW} ${plotY + plotH} L${plotX} ${plotY + plotH} Z`} fill={`url(#${gradientId})`} />
      <path d={line} style={{ fill: 'none', stroke: c.primary, strokeWidth: 1.3 }} />
      <Dot cx={last[0]} cy={last[1]} r={1.8} fill={c.primary} />
    </>
  );
}

const DESKTOP_SIZE = { w: 240, h: 150 };
const PHONE_SIZE = { w: 100, h: 180 };

const CONTEXT_USAGE = 0.34;

function DesktopDrawing({ c }: { c: Colors }) {
  const { w: W, h: H } = DESKTOP_SIZE;
  const sessions = [[20, c.primary], [16, c.success], [23, c.info], [19, c.mutedForeground]] as const;
  return (
    <>
      <Rect x={0} y={0} w={W} h={H} fill={c.frame} />
      <Rect x={45} y={15} w={181} h={132} r={5} fill={c.chatBackground} />
      {[8, 15, 22].map((x) => <Dot key={x} cx={x} cy={7.5} r={1.8} fill={c.mutedForeground} />)}
      <Rect x={33} y={5.5} w={4} h={4} r={1} fill={c.mutedForeground} />
      <Bar x={52} y={5.5} w={48} h={4} fill={c.foreground} />
      {[105, 108, 111].map((x) => <Dot key={x} cx={x} cy={7.5} r={0.85} fill={c.mutedForeground} />)}
      <Meter cx={215} cy={7.5} r={3} track={mix(c.mutedForeground, 30)} arc={c.success} value={CONTEXT_USAGE} />
      {[222, 231].map((x) => <Rect key={x} x={x} y={5.25} w={4.5} h={4.5} r={1.2} fill={c.quietIcon} />)}
      {Array.from({ length: 7 }, (_, index) => (
        <Rect key={index} x={231} y={23 + index * 11} w={4.5} h={4.5} r={1.2} fill={index === 0 ? c.mutedForeground : c.quietIcon} />
      ))}

      {/* Pages and sessions */}
      <Bar x={6} y={21} w={16} h={3.6} fill={c.mutedForeground} />
      {[21, 25, 17].map((w, i) => (
        <g key={w} transform={`translate(6 ${32 + i * 11})`}>
          <Rect x={0} y={0} w={4} h={4} r={1} fill={c.mutedForeground} />
          <Bar x={8} y={0} w={w} h={3.6} fill={c.titleRest} />
        </g>
      ))}
      <Bar x={6} y={71} w={14} h={3.6} fill={c.mutedForeground} />
      <Rect x={3} y={79} w={39} h={12} r={3} fill={c.selection} />
      {sessions.map(([w, color], i) => (
        <g key={w} transform={`translate(8 ${85 + i * 13})`}>
          <Dot cx={0} cy={0} r={2.3} fill={color} />
          <Bar x={6} y={-1.8} w={w} h={3.6} fill={i === 0 ? c.selectionForeground : c.titleRest} />
        </g>
      ))}
      <Dot cx={8} cy={141} r={2} fill={c.mutedForeground} />
      <Bar x={26} y={139} w={13} h={3.6} fill={c.mutedForeground} />

      {/* Work status */}
      <g transform="translate(176 0)">
        {[[20, 24], [47, 29], [79, 34], [116, 19]].map(([y, h]) => (
          <Rect key={y} x={0} y={y} w={47} h={h} r={4} fill={c.box} />
        ))}
        <Bar x={5} y={25} w={18} h={4} fill={c.foreground} />
        <Bar x={5} y={35} w={37} h={2.4} fill={c.chatDivider} />
        <Bar x={5} y={35} w={37 * CONTEXT_USAGE} h={2.4} fill={c.success} />
        {[c.prOpen, c.prMerged].map((color, i) => (
          <g key={i} transform={`translate(0 ${53 + i * 10})`}>
            <Ring cx={7.5} cy={2} r={2.2} stroke={color} width={1.1} />
            <Bar x={12} y={0} w={16 - i * 4} h={4} fill={color} />
            <Bar x={31 - i * 4} y={0} w={11 + i * 4} h={4} fill={c.mutedForeground} />
          </g>
        ))}
        <Bar x={5} y={84} w={22} h={4} fill={c.foreground} />
        {[21, 27].map((w, i) => (
          <g key={w} transform={`translate(0 ${95 + i * 9})`}>
            <Ring cx={7.5} cy={2} r={2.2} stroke={c.success} width={1.1} />
            <Bar x={12} y={0} w={w} h={4} fill={c.mutedForeground} />
          </g>
        ))}
        <Bar x={5} y={123} w={16} h={3.6} fill={c.mutedForeground} />
        <Bar x={34} y={123} w={8} h={3.6} fill={c.mutedForeground} />
      </g>

      <Rect x={100} y={22} w={66} h={16} r={4} fill={c.userBubble} />
      <Bar x={107} y={28} w={52} h={4} fill={c.text} />
      <Bar x={56} y={47} w={33} h={3.6} fill={c.text} />
      <Code x={94} y={46.5} w={17} c={c} />
      <Bar x={116} y={47} w={42} h={3.6} fill={c.text} />
      <ChartCard x={55} y={56} w={112} h={43} c={c} />
      <Bar x={56} y={106} w={59} h={3.6} fill={c.text} />
      <Bar x={120} y={106} w={36} h={3.6} fill={c.bold} />
      <Bar x={56} y={114} w={42} h={2.7} fill={c.mutedForeground} />

      <Rect x={55} y={123} w={112} h={20} r={5} fill={c.elevated} />
      <rect x={55.25} y={123.25} width={111.5} height={19.5} rx={4.75} style={{ fill: 'none', stroke: c.edgeRing, strokeWidth: 0.5 }} />
      <Bar x={62} y={128} w={51} h={3} fill={mix(c.mutedForeground, 60)} />
      <Dot cx={63} cy={137} r={2} fill={c.elevatedForeground} />
      <Bar x={110} y={135.5} w={18} h={3} fill={c.elevatedForeground} />
      <Bar x={131} y={135.5} w={9} h={3} fill={c.effort} />
      <Dot cx={146} cy={137} r={2} fill={c.success} />
      <Dot cx={158} cy={136.5} r={4.4} fill={c.selection} />
      <path d="M158 139v-5m-2 2 2-2 2 2" style={{ fill: 'none', stroke: c.elevatedForeground }} />
    </>
  );
}

function PhoneDrawing({ c }: { c: Colors }) {
  const { w: W, h: H } = PHONE_SIZE;
  const c0 = 8;
  const cw = W - 16;

  const cardY = 35;
  const cardH = 40;

  const kh = 32;
  const ky = H - kh - 6;
  const by = ky + kh - 10;
  let y = cardY + cardH + 8;
  const lines = [cw * 0.95, cw * 0.8].map((w) => {
    const node = <Bar key={y} x={c0} y={y} w={w} fill={c.text} />;
    y += 10;
    return node;
  });
  y += 3;
  const codeLine1 = y;
  const codeLine2 = y + 11;
  const meta = y + 23;

  return (
    <>
      <Rect x={0} y={0} w={W} h={H} fill={c.background} />

      {[0, 1, 2].map((index) => <Bar key={index} x={8} y={9 + index * 3} w={7} h={1.6} fill={c.mutedForeground} />)}
      <Bar x={20} y={10} w={34} fill={c.foreground} />
      <Meter cx={W - 22} cy={12.5} r={3} track={c.border} arc={c.success} value={CONTEXT_USAGE} />
      <Rect x={W - 13} y={9.5} w={6} h={6} r={1.6} fill={c.mutedForeground} />
      <Dot cx={W - 7} cy={9} r={2.2} fill={c.background} />
      <Dot cx={W - 7} cy={9} r={1.4} fill={c.warning} />

      <Bar x={c0} y={25} w={cw * 0.9} fill={c.text} />

      <ChartCard x={c0 - 1} y={cardY} w={cw + 2} h={cardH} c={c} />

      {lines}
      <Bar x={c0} y={codeLine1} w={22} fill={c.text} />
      <Code x={c0 + 27} y={codeLine1} w={26} c={c} />
      <Bar x={c0 + 59} y={codeLine1} w={cw - 59} fill={c.text} />
      <Bar x={c0} y={codeLine2} w={10} fill={c.text} />
      <Code x={c0 + 15} y={codeLine2} w={26} c={c} />
      <Bar x={c0 + 47} y={codeLine2} w={24} fill={c.text} />
      <Bar x={c0} y={meta} w={40} h={3.5} fill={c.mutedForeground} />

      <Rect x={5} y={ky} w={W - 10} h={kh} r={8} fill={c.elevated} />
      <rect x={5.25} y={ky + 0.25} width={W - 10.5} height={kh - 0.5} rx={7.75} style={{ fill: 'none', stroke: c.edgeRing, strokeWidth: 0.5 }} />
      <Ring cx={12} cy={ky + 9.5} r={2.8} stroke={c.elevatedForeground} />
      <Bar x={19} y={ky + 7} w={50} fill={c.elevatedForeground} />
      <path d={`M${W - 15} ${ky + 6} l6 3.5 l-6 3.5 z`} style={{ fill: 'none', stroke: c.primary, strokeWidth: 1.2, strokeLinejoin: 'round' }} />
      <Bar x={10} y={by} w={22} fill={mix(c.elevatedForeground, 80)} />
      <Bar x={35} y={by} w={14} fill={c.effort} />
      <Bar x={W - 24} y={by} w={14} fill={c.success} />
    </>
  );
}
