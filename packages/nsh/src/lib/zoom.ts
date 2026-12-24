import { effect } from "nsh";
import type { Accessor } from "nsh";

import { claimZoomCommands, routeZoomCommand } from "@/lib/zoomCommands";
import type { ZoomCommand } from "@/lib/zoomCommands";
import { DEFAULT_EDITOR_FONT_SIZE, useUIStore } from "@/stores/useUIStore";

const DEFAULT_TERMINAL_FONT_SIZE = 14;
const DEFAULT_INTERFACE_PERCENT = 100;

const stepped = (command: ZoomCommand, size: number, step: number, initial: number) =>
  command === "zoom-reset" ? initial : size + (command === "zoom-in" ? step : -step);

function zoomTerminal(command: ZoomCommand): void {
  const state = useUIStore.getState();
  state.setTerminalFontSize(stepped(command, state.terminalFontSize, 1, DEFAULT_TERMINAL_FONT_SIZE));
}

function zoomEditor(command: ZoomCommand): void {
  const state = useUIStore.getState();
  state.setEditorFontSize(stepped(command, state.editorFontSize, 1, DEFAULT_EDITOR_FONT_SIZE));
}

export function zoomTerminalWhile(focused: Accessor<boolean>): void {
  effect(() => (focused() ? claimZoomCommands(zoomTerminal) : undefined));
}

export function zoomEditorWhile(focused: Accessor<boolean>): void {
  effect(() => (focused() ? claimZoomCommands(zoomEditor) : undefined));
}

export function runZoomCommand(command: ZoomCommand): void {
  if (routeZoomCommand(command)) return;
  const state = useUIStore.getState();
  state.setFontSize(stepped(command, state.fontSize, 10, DEFAULT_INTERFACE_PERCENT));
}
