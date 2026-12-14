import { host, signal, token, View } from "nsh";

import type { ClipboardAPI } from "@/lib/api/types";
import type { TerminalChunk } from "@/stores/useTerminalStore";

import { showLocale, t } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { TerminalViewport } from "../../src/ui/terminal-viewport";
import type { TerminalController, TerminalSurfaceFactory } from "../../src/ui/terminal-viewport";
import { terminalFixtureTheme, terminalViewportStates } from "../../src/ui/terminal-viewport.states";
import type { TerminalViewportState } from "../../src/ui/terminal-viewport.states";
import { probe } from "../probe";

type SurfaceOptions = Parameters<TerminalSurfaceFactory>[1];

const initial = [
  { id: 1, data: "initial-live", replayData: "initial-replay", byteLength: 12, size: { cols: 94, rows: 56 } },
  { id: 2, data: "next-live", replayData: "next-replay", byteLength: 9 },
  { id: 3, data: "tail-live", byteLength: 9 },
];
const append = { id: 4, data: "append-live", replayData: "append-replay", byteLength: 11 };
const replace = { id: 9, data: "replace-live", replayData: "replace-replay", byteLength: 12 };
const capped = `${"🙂".repeat(131_071)}tail`;

function FixtureAction(props: { id: string; label: string; run: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.label} class="h-7 w-7 shrink-0" onPress={props.run} />;
}

function ViewportFrame({ state, contract }: { state: TerminalViewportState; contract: boolean }) {
  const chunks = signal<TerminalChunk[]>(contract ? initial : state.chunks);
  const visible = signal(state.visible ?? true);
  const sessionKey = signal(state.id);
  const fontSize = signal(14);
  const mounted = signal(true);
  let options: SurfaceOptions | undefined;
  let controller: TerminalController | null = null;
  let selection = state.selection ?? "";
  let finishRead: ((text: string) => void) | undefined;
  let finishWrite: (() => void) | undefined;
  let clipboardMode: "normal" | "pending" | "denied" = "normal";
  const primary: ClipboardAPI = {
    selection: {
      writeText: (text) => {
        probe(`primary:write:${text}`)();
        if (text !== "first") return Promise.resolve();
        return new Promise<void>((resolve) => { finishWrite = resolve; });
      },
      readText: async () => {
        probe("primary:read")();
        return "latest";
      },
    },
  };
  const theme = () => terminalFixtureTheme(
    token("background"), token("foreground"), token("foreground"), token("interactive-selection"),
  );
  const revisedTheme = () => ({ ...theme(), background: "#123456" });
  const createSurface: TerminalSurfaceFactory = async (terminal, next) => {
    if (state.startup === "pending") return new Promise(() => undefined);
    if (state.startup === "failed") throw new Error("terminal fixture renderer failed");
    options = next;
    const record = (event: string) => { if (contract) probe(event)(); };
    record("surface:create");
    record(`surface:initially-visible:${next.visible}`);
    return {
      write: (data) => {
        record(`write:${data}`);
        terminal.write(data);
      },
      resetAndWrite: (data, size) => {
        if (data === capped) record(`reset:capped:${new TextEncoder().encode(data).length}`);
        else record(`reset:${data}:${size?.cols ?? ""}x${size?.rows ?? ""}`);
        terminal.reset();
        if (data && data !== capped) terminal.write(data);
      },
      setTheme: (colors) => record(`theme:${colors.background.r},${colors.background.g},${colors.background.b}`),
      setFont: async (font) => record(`font:${font.family}:${font.size}`),
      setVisible: (shown) => record(`visible:${shown}`),
      fit: () => { record("surface:fit"); return true; },
      refresh: () => record("surface:refresh"),
      focus: () => {
        record("surface:focus");
        terminal.focus();
      },
      getSelection: () => selection,
      getSelectionPosition: () => selection ? { start: { x: 0, y: 1 }, end: { x: 3, y: 3 } } : null,
      pasteFromClipboard: async (read, isCurrent = () => true) => {
        record("paste:start");
        if (clipboardMode === "denied") throw new Error("clipboard denied");
        const text = clipboardMode === "pending"
          ? await new Promise<string>((resolve) => { finishRead = resolve; })
          : await read();
        if (isCurrent()) record(`paste:${JSON.stringify(text)}`);
      },
      scrollLines: () => undefined,
      selectWordAt: () => false,
      extendSelectionTo: () => undefined,
      dispose: () => record("surface:dispose"),
    };
  };

  const openMenu = async (shift = false) => {
    if (state.mouseReporting && !shift) return;
    if (state.direction === "rtl") await showLocale("ar");
    else await showLocale("en");
    options?.onContextMenu({ pointerType: "mouse" });
  };
  const select = (text: string) => {
    selection = text;
    options?.onSelectionChange?.();
  };
  const controllerRef = (value: TerminalController | null) => { controller = value; };
  const actions = [
    ["append", () => chunks.set([...chunks(), append])],
    ["replace", () => chunks.set([replace])],
    ["tail", () => chunks.set([...chunks(), { ...append, id: 10 }])],
    ["clear", () => chunks.set([])],
    ["capped", () => chunks.set([{ id: 50, data: capped, byteLength: 512 * 1024 }])],
    ["font", () => fontSize.set(18)],
    ["hide", () => visible.set(false)],
    ["show", () => visible.set(true)],
    ["switch", () => sessionKey.set("another-terminal")],
    ["unmount", () => mounted.set(false)],
    ["pending", () => { clipboardMode = "pending"; }],
    ["denied", () => { clipboardMode = "denied"; }],
    ["finish-read", () => finishRead?.("late clipboard")],
    ["selection", () => {
      const range = controller?.getSelection();
      if (range) probe(`selection:${range.text}:${range.startLine}-${range.endLine}`)();
    }],
    ["primary-first", () => select("first")],
    ["primary-second", () => select("second")],
    ["primary-latest", () => select("latest")],
    ["primary-clear", () => select("")],
    ["primary-middle", () => options?.onMiddleClickPaste?.()],
    ["primary-finish", () => finishWrite?.()],
    ["controller-paste", () => void controller?.pasteClipboard()],
    ["controller-fit", () => controller?.fit()],
    ["emit-input", () => options?.onData("typed")],
    ["emit-resize", () => options?.onResize(94, 56)],
  ] as const;

  return (
    <>
      <View class="flex-row items-start gap-2" style={{ direction: state.direction }}>
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
          {mounted() ? (
            <TerminalViewport
              testID={state.id}
              sessionKey={sessionKey()}
              chunks={chunks()}
              onInput={(data) => { if (contract) probe(`input:${data}`)(); }}
              onResize={(cols, rows) => { if (contract) probe(`resize:${cols}x${rows}`)(); }}
              onProvisionalSize={(cols, rows) => { if (contract) probe(`provisional:${cols}x${rows}`)(); }}
              className={!visible() ? "opacity-0" : undefined}
              theme={fontSize() === 18 ? revisedTheme() : theme()}
              monoFont="system-mono"
              fontFamily="monospace"
              fontSize={fontSize()}
              autoFocus={false}
              isVisible={visible()}
              enableTouchScroll={state.touch}
              clipboard={contract ? primary : undefined}
              createSurface={contract || (!state.touch && state.visible !== false) ? createSurface : undefined}
              ref={controllerRef}
              mouseReporting={state.mouseReporting}
              monoFontReady={contract ? fontReady : undefined}
              provisionalSize={contract ? { cols: 100, rows: 30 } : undefined}
            />
          ) : null}
        </View>
        <FixtureAction id={`${state.id}-open`} label={t("terminalView.viewport.inputAria")} run={() => { void openMenu(); }} />
        {state.mouseReporting ? (
          <FixtureAction id={`${state.id}-override`} label={t("terminalView.actions.paste")} run={() => { void openMenu(true); }} />
        ) : null}
      </View>
      {contract ? <View class="flex-row flex-wrap w-[340px]">
        {actions.map(([id, run]) => <FixtureAction id={`terminal-viewport-action-${id}`} label={id} run={run} />)}
      </View> : null}
    </>
  );
}

const fontReady = new Promise<void>(() => undefined);

export function TerminalViewportFixture() {
  const contract = host.params.contract;
  const states = contract
    ? terminalViewportStates.filter((state) => state.id === `terminal-viewport-${contract}`)
    : terminalViewportStates;
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background px-4 pt-4 pb-32">
      {states.map((state) => <ViewportFrame state={state} contract={Boolean(contract)} />)}
      <Toaster />
    </View>
  );
}
