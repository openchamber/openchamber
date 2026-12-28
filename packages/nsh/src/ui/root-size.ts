import { context, signal } from "nsh";

export type InterfaceSizes = { rem: number; pxText: number; pxLeading: Record<string, number>; radius: Record<string, number>; fontWeight: { normal: number } };
export type GroupText = { text: Record<string, number>; leading: Record<string, number> };
export type TailwindTheme = Partial<InterfaceSizes> & { groupText?: Record<string, GroupText> };

const size = signal(16);

export const currentTheme = signal<InterfaceSizes | null>(null);

export const SNAPPED_LINES = [
  { line: 17, text: 12, ratio: 1.45 },
  { line: 18, text: 12.5, ratio: 1.45 },
  { line: 20, text: 13.5, ratio: 1.45 },
  { line: 23, text: 16, ratio: 1.45 },
  { line: 26, text: 16, ratio: 1.625 },
] as const;

export type SnappedLine = (typeof SNAPPED_LINES)[number]["line"];

const TEXT_BY_LINE = new Map(SNAPPED_LINES.map(({ line, text, ratio }) => [line, text * ratio]));

export const setRootSize = (points: number): void => { size.set(points); };
export const rem = (count: number): number => count * size();
export const scaled = (points: number): number => rem(points / 16);
export const textLine = (line: SnappedLine): number => size() === 16 ? line : Math.round(scaled(TEXT_BY_LINE.get(line) ?? line));

const chatScale = signal(1);

export const setChatTextScale = (scale: number): void => { chatScale.set(scale); };
export const chatText = (points: number): number => scaled(points) * chatScale();

export const InChatText = context(false);
