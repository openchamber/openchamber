import type { TerminalTheme } from "@/lib/terminalTheme";
import type { TerminalChunk } from "@/stores/useTerminalStore";

export type TerminalViewportState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  chunks: TerminalChunk[];
  visible?: boolean;
  touch?: boolean;
  selection?: string;
  startup?: "pending" | "failed";
  mouseReporting?: boolean;
};

export const terminalOutput = "$ pwd\r\n/home/projects/openchamber\r\n$ ";
const longOutput = `ملفات المشروع\r\n$ ${"openchamber-project-directory/".repeat(8)}\r\n`;

export const terminalViewportStates: readonly TerminalViewportState[] = [
  { id: "terminal-viewport-empty", width: 360, height: 68, direction: "ltr", chunks: [] },
  {
    id: "terminal-viewport-output", width: 360, height: 84, direction: "ltr",
    chunks: [{ id: 1, data: terminalOutput, byteLength: terminalOutput.length }],
    selection: "/home/projects/openchamber",
  },
  { id: "terminal-viewport-loading", width: 360, height: 48, direction: "ltr", chunks: [], startup: "pending" },
  { id: "terminal-viewport-error", width: 360, height: 48, direction: "ltr", chunks: [], startup: "failed" },
  { id: "terminal-viewport-hidden", width: 360, height: 48, direction: "ltr", chunks: [], visible: false },
  { id: "terminal-viewport-touch", width: 360, height: 68, direction: "ltr", chunks: [], touch: true },
  {
    id: "terminal-viewport-narrow", width: 148, height: 68, direction: "ltr",
    chunks: [{ id: 1, data: "\x1b[?1000h", byteLength: 8 }], mouseReporting: true,
  },
  {
    id: "terminal-viewport-rtl", width: 320, height: 86, direction: "rtl",
    chunks: [{ id: 1, data: longOutput, byteLength: new TextEncoder().encode(longOutput).length }],
    selection: "ملفات",
  },
];

export const terminalFixtureTheme = (background: string, foreground: string, cursor: string, selection: string): TerminalTheme => ({
  background, foreground, cursor, cursorAccent: background, selectionBackground: selection,
  black: foreground, red: foreground, green: foreground, yellow: foreground,
  blue: foreground, magenta: foreground, cyan: foreground, white: foreground,
  brightBlack: foreground, brightRed: foreground, brightGreen: foreground, brightYellow: foreground,
  brightBlue: foreground, brightMagenta: foreground, brightCyan: foreground, brightWhite: foreground,
});
