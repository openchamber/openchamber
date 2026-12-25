import * as desktop from "nsh/desktop";
import { z } from "zod";

import { adoptStorageWrite, storageEntries } from "../state/storage";
import { shellCommands } from "./bridge";
import type { MiniChatTarget } from "./hotkeys";
import { desktopCleanupDeadline } from "./persistence";
import type { DesktopShell, DesktopValue, WindowAction } from "./shell";
import { forgetRelayWindow } from "./tunnels";
import { LAST_CHAT_KEY, post, receive, shareSavedStorage, type TakeMessage, type WindowMessage } from "./window-messages";
import { windowIdOf, type WindowRequest } from "./window-request";

type OtherWindow = {
  id: string;
  instance: number;
  request: WindowRequest;
  focusedAt: number;
  loaded: boolean;
  lastChat?: string | null;
  commands: ReturnType<typeof shellCommands>;
};

const detailSchema = z.json().optional();

export class OtherWindows {
  private readonly shell: DesktopShell;
  private readonly instances: Pick<desktop.InstancesModule, "start" | "stop"> | undefined;
  private readonly open = new Map<string, OtherWindow>();
  private readonly flushed = new Map<number, () => void>();
  private lastFlush = 0;
  private focused: string | null = null;

  constructor(shell: DesktopShell, instances: OtherWindows["instances"] = desktop.Instances, listen: (take: TakeMessage) => void | Promise<void> = receive) {
    this.shell = shell;
    this.instances = instances;
    shareSavedStorage(true, (key) => {
      const primary = this.appWindowId();
      if (key === LAST_CHAT_KEY && primary && this.shell.isPrimary(primary)) queueMicrotask(() => this.keepLastChatOf(primary));
    });
    void listen((from, message) => this.take(from, message));
  }

  start(request: WindowRequest): void {
    const { instances } = this;
    if (!instances) throw new Error("This build cannot open another window");
    const instance = instances.start(JSON.stringify(request));
    const id = windowIdOf(instance, request);
    this.open.set(id, { id, instance, request, focusedAt: Date.now(), loaded: false, commands: shellCommands(this.shell, id) });
    this.focused = id;
  }

  openMiniChat({ sessionId, directory, projectId }: MiniChatTarget): void {
    const shown = sessionId ? [...this.open.values()].find(({ request }) => request.kind === "mini-chat" && request.sessionId === sessionId) : undefined;
    if (shown) this.act(shown.id, "focus");
    else this.start({ kind: "mini-chat", sessionId: sessionId || null, directory: directory || null, projectId: projectId || null });
  }

  toggleMiniChat(): boolean {
    const [last] = [...this.open.values()].filter(({ request }) => request.kind === "mini-chat").sort((a, b) => b.focusedAt - a.focusedAt);
    if (!last) return false;
    this.act(last.id, last.id === this.focused ? "hide" : "focus");
    return true;
  }

  ids(): string[] {
    return [...this.open.keys()];
  }

  appWindowId(): string | null {
    return [...this.open.values()].find(({ request }) => request.kind === "app")?.id ?? null;
  }

  focusedId(): string | null {
    return this.focused;
  }

  isMiniChat(windowId: string): boolean {
    return this.open.get(windowId)?.request.kind === "mini-chat";
  }

  emit(windowId: string, event: string, detail: DesktopValue | undefined): boolean {
    return this.send(windowId, { type: "event", event, detail: detailSchema.parse(detail) });
  }

  act(windowId: string, action: WindowAction): boolean {
    const window = this.open.get(windowId);
    if (window && !window.loaded && action === "close") {
      this.instances?.stop(window.instance);
      return true;
    }
    return this.send(windowId, { type: "act", action });
  }

  async flush(): Promise<void> {
    const loaded = this.ids().filter((id) => this.open.get(id)?.loaded);
    await desktopCleanupDeadline(Promise.all(loaded.map((id) => new Promise<void>((resolve) => {
      const call = ++this.lastFlush;
      this.flushed.set(call, resolve);
      this.send(id, { type: "flush", call });
    }))));
  }

  keepLastChatOf(windowId: string): void {
    const lastChat = this.open.get(windowId)?.lastChat;
    if (lastChat !== undefined && !this.shell.quitSignal.aborted) adoptStorageWrite(LAST_CHAT_KEY, lastChat);
  }

  private send(windowId: string, message: WindowMessage): boolean {
    const window = this.open.get(windowId);
    if (window) post(window.instance, message);
    return window !== undefined;
  }

  private take(from: number, message: WindowMessage): void {
    const window = [...this.open.values()].find(({ instance }) => instance === from);
    if (!window) return;
    switch (message.type) {
      case "hello":
        post(from, { type: "entries", entries: storageEntries() });
        return;
      case "focus":
        window.loaded = true;
        if (message.focused) {
          this.focused = window.id;
          window.focusedAt = Date.now();
        } else if (this.focused === window.id) this.focused = null;
        this.shell.focusChanged(window.id, message.focused);
        return;
      case "write":
        window.lastChat = message.value;
        if (this.shell.isPrimary(window.id)) adoptStorageWrite(LAST_CHAT_KEY, message.value);
        return;
      case "event":
        this.shell.emit("main", message.event, message.detail);
        return;
      case "answer":
        this.flushed.get(message.call)?.();
        this.flushed.delete(message.call);
        return;
      case "call":
        void this.answer(window, message);
        return;
      case "closed":
        this.open.delete(window.id);
        if (this.focused === window.id) this.focused = null;
        forgetRelayWindow(window.id);
        this.shell.windowClosed(window.id);
    }
  }

  private async answer({ commands, instance }: OtherWindow, { call, command, args }: Extract<WindowMessage, { type: "call" }>): Promise<void> {
    try {
      const run = commands.get(command);
      if (!run) throw new Error(`Unknown desktop command: ${command}`);
      post(instance, { type: "answer", call, value: detailSchema.parse(await run(args)) });
    } catch (error) {
      post(instance, { type: "answer", call, error: error instanceof Error ? error.message : String(error) });
    }
  }
}
