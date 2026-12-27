import { context, signal } from "nsh";

export type InterfaceSizes = { rem: number; pxText: number; pxLeading: Record<string, number>; radius: Record<string, number>; fontWeight: { normal: number } };
export type GroupText = { text: Record<string, number>; leading: Record<string, number> };
export type TailwindTheme = Partial<InterfaceSizes> & { groupText?: Record<string, GroupText> };

const size = signal(16);

export const currentTheme = signal<InterfaceSizes | null>(null);

export const setRootSize = (points: number): void => { size.set(points); };
export const rem = (count: number): number => count * size();

const chatScale = signal(1);

export const setChatTextScale = (scale: number): void => { chatScale.set(scale); };
export const chatText = (points: number): number => rem(points / 16) * chatScale();

export const InChatText = context(false);
