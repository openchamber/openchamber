import { untracked } from "nsh";
import { z } from "zod";

import type { DesktopArgs } from "./bridge";
import type { DesktopShell, DesktopValue } from "./shell";
import { getRuntimeKey } from "../state/runtime-switch";
import { adoptLastChat, post, receive, shareSavedStorage, takeEntries, type TakeMessage, type WindowMessage } from "./window-messages";

const FIRST = 0;
const argsSchema = z.record(z.string(), z.json());

export class WindowLink {
  private readonly calls = new Map<number, { resolve(value: DesktopValue): void; reject(error: Error): void }>();
  private lastCall = 0;
  private shell: DesktopShell | null = null;
  private windowId = "";

  static join(listen: (take: TakeMessage) => void | Promise<void> = receive): Promise<WindowLink> {
    const link = new WindowLink();
    return new Promise((resolve) => {
      void listen((_from, message) => {
        if (message.type !== "entries") {
          link.take(message);
          return;
        }
        takeEntries(message.entries);
        shareSavedStorage(false);
        resolve(link);
      });
      post(FIRST, { type: "hello" });
    });
  }

  serve(shell: DesktopShell, windowId: string): void {
    this.shell = shell;
    this.windowId = windowId;
  }

  call(command: string, args: DesktopArgs): Promise<DesktopValue> {
    const call = ++this.lastCall;
    return new Promise((resolve, reject) => {
      this.calls.set(call, { resolve, reject });
      post(FIRST, { type: "call", call, command, args: argsSchema.parse(JSON.parse(JSON.stringify(args))) });
    });
  }

  focusChanged(focused: boolean): void {
    post(FIRST, { type: "focus", focused });
  }

  tellOthers(event: string, detail: Extract<WindowMessage, { type: "event" }>["detail"]): void {
    post(null, { type: "event", event, detail });
  }

  private take(message: WindowMessage): void {
    const { shell } = this;
    if (message.type === "answer") {
      const waiting = this.calls.get(message.call);
      this.calls.delete(message.call);
      if (message.error === undefined) waiting?.resolve(message.value ?? null);
      else waiting?.reject(new Error(message.error));
    } else if (message.type === "flush") {
      void (shell?.flushForQuit() ?? Promise.resolve()).finally(() => post(FIRST, { type: "answer", call: message.call }));
    } else if (message.type === "event") shell?.emit(this.windowId, message.event, message.detail);
    else if (message.type === "write") {
      if (message.runtime !== undefined && message.runtime !== untracked(getRuntimeKey)) adoptLastChat(message.value, message.runtime);
    } else if (message.type === "act") shell?.act(this.windowId, message.action);
  }
}
