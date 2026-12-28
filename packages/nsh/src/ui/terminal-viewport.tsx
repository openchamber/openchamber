import { cleanup, Clipboard, effect, keymap, pixelRatio, signal, untracked, View } from "nsh";
import type { ContextMenuEvent, GestureResponderEvent } from "nsh";
import { Terminal } from "nsh/base";
import type { TerminalRef, TerminalSelection } from "nsh/base";

import { selectTerminalChunkReplay } from "@/components/terminal/terminalChunkReplay";
import type { TerminalController, TerminalSurface } from "@/components/terminal/TerminalViewport";
import type { ClipboardAPI } from "@/lib/api/types";
import type { MonoFontOption } from "@/lib/fontOptions";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { toGhosttyTheme } from "@/lib/terminalTheme";
import type { TerminalTheme } from "@/lib/terminalTheme";
import { isExternalHttpUrl } from "@/lib/url";
import type { TerminalChunk } from "@/stores/useTerminalStore";
import { useUIStore } from "@/stores/useUIStore";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { openUrl } from "../host/open-url";
import { toNshChord } from "../host/shortcut-bridge";
import { t } from "../lib/i18n";
import { zoomTerminalWhile } from "../lib/zoom";
import { select } from "../state/bind";
import { terminalTrace, terminalTraceBytes, traceTerminalWrite, traceInputAllowed } from "../testbuild/terminal-trace";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { roomBelowRows, terminalLineHeight } from "./terminal-line-height";
import { plainToast as toast } from "./toast";
import { PaneZoneContext } from "./zone-pane";

type TerminalSize = { cols: number; rows: number };
type TerminalFont = { family: string; size: number };
type TerminalThemeColors = ReturnType<typeof toGhosttyTheme>;
export type { TerminalController, TerminalSurface } from "@/components/terminal/TerminalViewport";

type NativeTerminalSurface = Omit<TerminalSurface, "selectWordAt"> & {
  selectWordAt: (x: number, y: number) => Promise<boolean>;
  scrollsItself: true;
};
type ViewportSurface = (TerminalSurface & { scrollsItself?: false }) | NativeTerminalSurface;

function nativeTerminalSurface(terminal: TerminalRef, selected: () => TerminalSelection | null): NativeTerminalSurface {
  let origin = { x: 0, y: 0 };
  return {
    scrollsItself: true,
    write: (data) => terminal.write(data),
    resetAndWrite: (data, size) => terminal.resetAndWrite(data, size),
    focus: () => terminal.focus(),
    getSelection: () => selected()?.text ?? "",
    getSelectionPosition: () => {
      const selection = selected();
      if (!selection) return null;
      const { start, end } = selection;
      return { start: { x: start.column, y: start.line }, end: { x: end.column, y: end.line } };
    },
    pasteFromClipboard: async (read = () => Clipboard.readText(), isCurrent = () => true) => {
      const text = await read();
      if (text && isCurrent()) terminal.paste(text);
    },
    selectWordAt: async (x, y) => {
      origin = (await terminal.node.measure())?.pagePosition ?? origin;
      return terminal.selectWordAt(x - origin.x, y - origin.y);
    },
    extendSelectionTo: (x, y) => terminal.extendSelectionTo(x - origin.x, y - origin.y),
    scrollLines: (lines) => terminal.scrollLines(lines),
    setTheme: () => undefined,
    setFont: async () => undefined,
    setVisible: () => undefined,
    fit: () => true,
    refresh: () => undefined,
    dispose: () => undefined,
  };
}

function terminalTouch(surface: () => ViewportSurface | null, lineHeight: () => number) {
  let drag: {
    id: number;
    x: number;
    y: number;
    lastY: number;
    offset: number;
    mode: "pending" | "scrolling" | "selecting";
  } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const cancel = () => {
    clear();
    drag = null;
  };
  const start = (event: GestureResponderEvent) => {
    if (event.pointerType !== "touch" || drag) return;
    drag = { id: event.identifier, x: event.pageX, y: event.pageY, lastY: event.pageY, offset: 0, mode: "pending" };
    timer = setTimeout(() => {
      timer = undefined;
      const held = drag;
      const target = surface();
      if (held?.mode !== "pending" || !target) return;
      void Promise.resolve(target.selectWordAt(held.x, held.y)).then((selects) => {
        if (selects && drag === held && held.mode === "pending") held.mode = "selecting";
      });
    }, 350);
  };
  const move = (event: GestureResponderEvent) => {
    if (!drag || event.identifier !== drag.id) return;
    if (drag.mode === "selecting") {
      surface()?.extendSelectionTo(event.pageX, event.pageY);
      event.stopPropagation();
      return;
    }
    if (drag.mode === "pending") {
      if (Math.hypot(event.pageX - drag.x, event.pageY - drag.y) < 8) return;
      clear();
      drag.mode = "scrolling";
    }
    drag.offset += drag.lastY - event.pageY;
    drag.lastY = event.pageY;
    if (surface()?.scrollsItself) return;
    const height = lineHeight();
    const lines = Math.trunc(drag.offset / height);
    if (lines) {
      surface()?.scrollLines(lines);
      drag.offset -= lines * height;
    }
    event.stopPropagation();
  };
  const end = (event: GestureResponderEvent) => {
    if (!drag || event.identifier !== drag.id) return;
    if (drag.mode === "pending") surface()?.focus();
    cancel();
  };
  const cancelTouch = (event: GestureResponderEvent) => {
    if (drag?.id === event.identifier) cancel();
  };
  return { start, move, end, cancelTouch, cancel };
}

const CONTENT_PADDING = 4;
const ROUNDING_ROOM = 1;

const cssColor = ({ r, g, b }: TerminalThemeColors["foreground"]) => `rgb(${r},${g},${b})`;

type SurfaceOptions = {
  theme: TerminalThemeColors;
  font: TerminalFont;
  visible: boolean;
  labels: { input: string; scrollbar: string };
  handleTouchPointer: boolean;
  onData: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
  onSelectionChange?: () => void;
  onMiddleClickPaste?: () => void;
  onLinkActivate: (url: string) => void;
  onContextMenu: (event?: Pick<ContextMenuEvent, "pointerType">) => void;
};

export type TerminalSurfaceFactory = (mount: TerminalRef, options: SurfaceOptions) => Promise<TerminalSurface>;

export type TerminalViewportProps = {
  sessionKey: string;
  chunks: TerminalChunk[];
  onInput: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
  onProvisionalSize?: (cols: number, rows: number) => void;
  theme: TerminalTheme;
  monoFont: MonoFontOption;
  fontFamily: string;
  fontSize: number;
  className?: string;
  enableTouchScroll?: boolean;
  autoFocus?: boolean;
  isVisible?: boolean;
  clipboard?: ClipboardAPI;
  createSurface?: TerminalSurfaceFactory;
  ref?: ((controller: TerminalController | null) => void) | { current: TerminalController | null };
  testID?: string;
  provisionalSize?: TerminalSize | null;
  monoFontReady?: Promise<void>;
  openExternalUrl?: (url: string) => void;
  mouseReporting?: boolean;
  onAttachSelection?: () => void;
};

export function TerminalViewport(props: TerminalViewportProps) {
  const native = signal<TerminalRef | null>(null);
  const surface = signal<ViewportSurface | null>(null);
  const selected = signal<TerminalSelection | null>(null);
  const programMouse = signal(false);
  const focused = signal(false);
  zoomTerminalWhile(focused);
  const menuOpen = signal(false);
  const menuSelection = signal("");
  const visible = () => props.isVisible !== false;
  const hasRenderer = () => props.createSurface === undefined || surface() !== null;
  const canOpenMenu = () => visible() && hasRenderer() && !props.enableTouchScroll;
  const labels = () => ({
    input: t("terminalView.viewport.inputAria"),
    scrollbar: t("terminalView.viewport.scrollbarAria"),
  });
  const font = () => ({ family: props.fontFamily, size: props.fontSize });
  const lineHeight = () => terminalLineHeight(props.fontSize, pixelRatio());
  const height = signal(0);
  const roomBelowLastRow = () => roomBelowRows(Math.max(0, height() - CONTENT_PADDING * 2), lineHeight());
  const ownsTouch = () => visible() && props.enableTouchScroll && surface() !== null;
  const touch = terminalTouch(surface, () => Math.max(12, lineHeight()));
  const mouseReporting = () => props.mouseReporting ?? programMouse();
  const palette = () => {
    const { foreground, background, cursor, palette: ansi = [] } = toGhosttyTheme(props.theme);
    return {
      foreground: cssColor(foreground), background: cssColor(background), cursor: cssColor(cursor),
      selection: props.theme.selectionBackground, ansi: ansi.map(cssColor),
    };
  };
  let pendingSelection: string | null = null;
  let selectionWrite: Promise<void> | undefined;
  let lifetime = 0;
  let restoreAfterSelection = false;
  let lastChunk: number | null = null;
  let replayTarget: ViewportSurface | null = null;

  const writeSelection = () => {
    const selectionClipboard = props.clipboard?.selection;
    const text = surface()?.getSelection();
    if (!text || !selectionClipboard) return;
    pendingSelection = text;
    selectionWrite ??= Promise.resolve().then(async () => {
      while (pendingSelection !== null) {
        const next = pendingSelection;
        pendingSelection = null;
        try {
          await selectionClipboard.writeText(next);
        } catch {
          continue;
        }
      }
      selectionWrite = undefined;
    });
  };

  const paste = async (
    key: "terminalView.toast.pasteFailed" | "terminalView.toast.pasteFailedTouch",
    read = () => Clipboard.readText(),
  ) => {
    if (!visible() || !hasRenderer()) return;
    const currentSurface = surface();
    const started = lifetime;
    const current = () => started === lifetime && visible() && surface() === currentSurface;
    try {
      if (!currentSurface) {
        toast.error(t(key));
        return;
      }
      await currentSurface.pasteFromClipboard(read, current);
    } catch {
      if (current()) toast.error(t(key));
    }
  };

  const pasteSelection = () => {
    const selectionClipboard = props.clipboard?.selection;
    if (!selectionClipboard) return;
    void paste("terminalView.toast.pasteFailed", async () => {
      await selectionWrite;
      return selectionClipboard.readText();
    });
  };

  const copy = async () => {
    const selection = menuSelection();
    if (!selection) return;
    try {
      if (await Clipboard.writeText(selection) !== "failed") return;
    } catch {
      toast.error(t("terminalView.toast.copyFailed"));
      return;
    }
    toast.error(t("terminalView.toast.copyFailed"));
  };

  const focus = () => {
    if (!visible() || !hasRenderer()) return;
    surface()?.focus();
  };

  const openMenu = () => {
    if (!canOpenMenu()) return;
    menuSelection.set(surface()?.getSelection() ?? "");
    menuOpen.set(true);
  };

  const closeAndFocus = () => {
    menuOpen.set(false);
    const started = lifetime;
    queueMicrotask(() => {
      if (started === lifetime) focus();
    });
  };

  effect(() => {
    const mount = native();
    const create = props.createSurface;
    if (!mount) return;
    if (!create) {
      surface.set(nativeTerminalSurface(mount, () => untracked(selected)));
      return () => {
        mount.node.blur();
        surface.set(null);
      };
    }
    const initial = untracked(() => ({
      theme: toGhosttyTheme(props.theme),
      font: font(),
      labels: labels(),
      handleTouchPointer: !props.enableTouchScroll,
      fontReady: props.monoFontReady,
    }));
    let active = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let endFontWait: (() => void) | undefined;
    let created: TerminalSurface | undefined;
    const start = async () => {
      if (initial.fontReady) {
        await Promise.race([
          initial.fontReady.catch(() => undefined),
          new Promise<void>((resolve) => {
            endFontWait = resolve;
            timeout = setTimeout(resolve, 2000);
          }),
        ]);
        if (timeout !== undefined) clearTimeout(timeout);
      }
      if (!active) return;
      const options: SurfaceOptions = {
        theme: initial.theme,
        font: initial.font,
        labels: initial.labels,
        handleTouchPointer: initial.handleTouchPointer,
        get visible() { return visible(); },
        onData: (data) => { if (active) props.onInput(data); },
        onResize: (cols, rows) => { if (active) props.onResize(cols, rows); },
        onSelectionChange: props.clipboard?.selection ? () => { if (active) writeSelection(); } : undefined,
        onMiddleClickPaste: props.clipboard?.selection ? () => { if (active) pasteSelection(); } : undefined,
        onLinkActivate: (url) => { if (active) props.openExternalUrl?.(url); },
        onContextMenu: (event) => { if (active && event?.pointerType !== "touch") openMenu(); },
      };
      try {
        created = await create(mount, options);
      } catch (error) {
        if (active) console.error("[terminal] failed to initialize the terminal renderer", error);
        return;
      }
      if (active) surface.set(created);
      else created.dispose();
    };
    void start();
    return () => {
      active = false;
      if (timeout !== undefined) clearTimeout(timeout);
      endFontWait?.();
      if (created) {
        mount.node.blur();
        surface.set(null);
        created.dispose();
      }
    };
  });

  effect(() => {
    const size = props.provisionalSize;
    if (!size) return;
    untracked(() => (props.onProvisionalSize ?? props.onResize)(size.cols, size.rows));
  });
  effect(() => {
    const current = surface();
    const theme = props.theme;
    if (current) current.setTheme(toGhosttyTheme(theme));
  });
  effect(() => {
    const current = surface();
    const next = font();
    if (current) void current.setFont(next);
  });
  effect(() => {
    surface()?.setVisible(visible());
  });
  effect(() => {
    const terminal = props.createSurface === undefined ? native() : null;
    const current = surface();
    const chunks = props.chunks;
    if (!current) return;
    if (replayTarget !== current) lastChunk = null;
    replayTarget = current;
    const { reset, replay, pending } = selectTerminalChunkReplay(chunks, lastChunk);
    const resetAndWrite = (data: string, size?: TerminalSize) => {
      current.resetAndWrite(data, size);
      if (terminal) traceTerminalWrite(terminal, "resetAndWrite", data);
    };
    const write = (data: string) => {
      current.write(data);
      if (terminal) traceTerminalWrite(terminal, "write", data);
    };
    if (replay) {
      const [snapshot, ...live] = pending;
      resetAndWrite(snapshot?.replayData ?? snapshot?.data ?? "", snapshot?.size);
      const tail = live.map((chunk) => chunk.replayData ?? chunk.data).join("");
      if (tail) write(tail);
    } else if (reset) {
      resetAndWrite("");
    } else if (pending.length > 0) {
      write(pending.map((chunk) => chunk.data).join(""));
    }
    lastChunk = chunks.at(-1)?.id ?? null;
  });

  effect(() => {
    props.sessionKey;
    visible();
    surface();
    props.createSurface;
    cleanup(() => { lifetime += 1; });
    restoreAfterSelection = false;
    menuOpen.set(false);
    menuSelection.set("");
    if (!visible()) native()?.node.blur();
  });

  const paneZone = PaneZoneContext();
  effect(() => {
    props.sessionKey;
    paneZone();
    if (props.autoFocus === false || !visible() || !surface()) return;
    const timer = setTimeout(focus, 0);
    cleanup(() => clearTimeout(timer));
  });

  const attachChord = select(useUIStore, (state) => getEffectiveShortcutCombo("add_selection_to_chat", state.shortcutOverrides).trim());
  const inComposer = select(useInputStore, (state) => state.composerAddress?.inline != null);
  const inChat = select(useSessionUIStore, (state) => Boolean(state.currentSessionId || state.newSessionDraft?.open));
  effect(() => {
    const attach = props.onAttachSelection;
    if (!inComposer() && !inChat()) return;
    if (!attach || !visible() || !focused() || !selected()?.text.trim()) return;
    cleanup(shortcutRegistry.register("add_selection_to_chat", attach));
    const chord = attachChord();
    if (!chord || /\s/.test(chord)) return;
    const run = () => { if (!shortcutRegistry.isSuspended()) attach(); };
    try {
      cleanup(keymap.bind(toNshChord(chord), run, { when: "always", forFocus: true, overFocused: true }));
    } catch {
      return;
    }
  });

  effect(() => {
    if (!ownsTouch()) return;
    lineHeight();
    cleanup(touch.cancel);
  });

  const controller: TerminalController = {
    focus,
    fit: () => {
      const current = surface();
      current?.fit();
      current?.refresh();
    },
    getSelection: () => {
      const current = surface();
      const range = current?.getSelectionPosition();
      const text = current?.getSelection() ?? "";
      if (!range || !text.trim()) return null;
      return { text, startLine: range.start.y + 1, endLine: range.end.y + 1 };
    },
    pasteClipboard: () => paste("terminalView.toast.pasteFailedTouch"),
  };
  effect(() => {
    const ref = props.ref;
    if (ref instanceof Function) {
      ref(controller);
      cleanup(() => ref(null));
    } else if (ref) {
      ref.current = controller;
      cleanup(() => { ref.current = null; });
    }
  });

  return (
    <View
      class="relative h-full w-full overflow-hidden"
      onLayout={({ bounds }) => height.set(bounds.size.height)}
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
      onTouchStartCapture={ownsTouch() ? touch.start : undefined}
      onTouchMoveCapture={ownsTouch() ? touch.move : undefined}
      onTouchEndCapture={ownsTouch() ? touch.end : undefined}
      onTouchCancelCapture={ownsTouch() ? touch.cancelTouch : undefined}
    >
      <ContextMenu
        open={menuOpen() && canOpenMenu()}
        disabled={!canOpenMenu()}
        class="h-full w-full"
        triggerTestID={props.testID}
        triggerClass={`relative h-full w-full overflow-hidden ${props.className ?? ""}`}
        onOpenChange={(open, reason) => {
          if (open) {
            if (!mouseReporting()) openMenu();
          } else if (restoreAfterSelection || reason === "cancel") {
            restoreAfterSelection = false;
            closeAndFocus();
          } else {
            menuOpen.set(false);
          }
        }}
        trigger={
          <Terminal
            ref={(node) => { native.set(node); }}
            testID={props.testID && `${props.testID}-screen`}
            class="h-full w-full p-1"
            style={{
              direction: "ltr",
              backgroundColor: props.theme.background,
              opacity: visible() && hasRenderer() ? 1 : 0,
              paddingTop: CONTENT_PADDING - ROUNDING_ROOM,
              paddingBottom: CONTENT_PADDING + roomBelowLastRow(),
            }}
            palette={palette()}
            liveCursor
            cellSelection
            links
            reportMouse
            onSelectionChange={({ selection }) => {
              selected.set(selection);
              if (!props.createSurface && selection) writeSelection();
            }}
            onMouseReportingChange={({ enabled }) => programMouse.set(enabled)}
            onMiddleClick={() => { if (!props.createSurface && props.clipboard?.selection) pasteSelection(); }}
            onLinkActivate={({ url }) => { if (!props.createSurface && isExternalHttpUrl(url)) void (props.openExternalUrl ?? openUrl)(url); }}
            accessibilityLabel={labels().input}
            accessibilityElementsHidden={!visible() || !hasRenderer()}
            fontFamily={props.fontFamily}
            fontSize={props.fontSize}
            lineHeight={lineHeight()}
            onData={({ data }) => {
              if (props.createSurface || !visible()) return;
              const trace = terminalTrace();
              if (trace) {
                trace.inputSeen = true;
                if (traceInputAllowed(trace, "input.onData")) trace.log("input.onData", { bytes: terminalTraceBytes(data) });
              }
              props.onInput(data);
            }}
            onResize={({ cols, rows }) => {
              if (!props.createSurface) props.onResize(cols, rows);
            }}
            onContextMenu={mouseReporting()
              ? ({ modifiers, pointerType }) => { if ((modifiers.shift || modifiers.control || modifiers.platform) && pointerType === "mouse") openMenu(); }
              : undefined}
          />
        }
      >
        <ContextMenuItem
          testID={props.testID && `${props.testID}-copy`}
          label={t("terminalView.actions.copy")}
          accessibilityLabel={t("terminalView.actions.copy")}
          disabled={!menuSelection()}
          onSelect={() => {
            if (!menuSelection()) return;
            restoreAfterSelection = true;
            void copy();
          }}
        />
        <ContextMenuItem
          testID={props.testID && `${props.testID}-paste`}
          label={t("terminalView.actions.paste")}
          accessibilityLabel={t("terminalView.actions.paste")}
          onSelect={() => {
            restoreAfterSelection = true;
            void paste("terminalView.toast.pasteFailed");
          }}
        />
      </ContextMenu>
    </View>
  );
}
