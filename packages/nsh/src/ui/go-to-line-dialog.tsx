import { computed, effect, keymap, Overlay, signal, Text, untracked, View } from "nsh";
import type { Point, ViewRef } from "nsh";
import type { EditorPosition, EditorRef, EditorSelection } from "nsh/base";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Input } from "./input/input";
import { Tooltip } from "./tooltip";

export type GoToLineDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  viewRef: { readonly current: EditorRef | null };
  variant?: "overlay" | "inline";
  testID?: string;
};

type CursorSnapshot = {
  character: number;
  lineNumber: number;
  selection: EditorSelection;
  lineLengths: readonly number[];
};

const resolveLineNumber = (rawValue: string, snapshot: CursorSnapshot | null): number | null => {
  if (!snapshot) return null;
  const parsed = Number.parseInt(rawValue.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return null;
  return Math.min(parsed, snapshot.lineLengths.length);
};

async function readSnapshot(view: EditorRef): Promise<CursorSnapshot | null> {
  const [selections, text] = await Promise.all([view.selections(), view.value()]);
  const selection = selections[selections.length - 1];
  if (!selection) return null;
  return {
    lineNumber: selection.head.line + 1,
    character: selection.head.column + 1,
    selection,
    lineLengths: text.split("\n").map((line) => line.length),
  };
}

const showSelection = (view: EditorRef, selection: EditorSelection) => {
  view.setSelections([selection]);
  view.revealPosition(selection.head, true);
};

const samePlace = (a: EditorPosition, b: EditorPosition) => a.line === b.line && a.column === b.column;
const sameSelection = (a: EditorSelection, b: EditorSelection) => samePlace(a.anchor, b.anchor) && samePlace(a.head, b.head);

const moveSelectionToLine = (view: EditorRef, snapshot: CursorSnapshot, lineNumber: number) => {
  const length = snapshot.lineLengths[lineNumber - 1] ?? 0;
  const character = Math.max(1, Math.min(snapshot.character, length + 1));
  const position: EditorPosition = { line: lineNumber - 1, column: character - 1 };
  const selection = { anchor: position, head: position };
  showSelection(view, selection);
  return selection;
};

function part(testID: string | undefined, name: string) {
  return testID ? `${testID}-${name}` : undefined;
}

export function GoToLineDialog(props: GoToLineDialogProps) {
  const inputValue = signal("");
  const snapshot = signal<CursorSnapshot | null>(null);
  const described = signal<{ current: number; max: number } | null>(null);
  const panel = signal<ViewRef | null>(null);
  const input = signal<{ focus: () => void } | null>(null);
  let committed = false;
  let placed: EditorSelection | null = null;
  let generation = 0;
  const view = computed(() => props.viewRef.current);
  const isOpen = computed(() => props.open);
  const lineNumber = computed(() => resolveLineNumber(inputValue(), snapshot()));

  const canSubmit = computed(() => Boolean(view()) && lineNumber() !== null);

  const restoreInitialSelection = () => {
    const current = view();
    const initial = untracked(snapshot);
    if (!current || committed || !initial) return;
    showSelection(current, initial.selection);
  };

  let wasOpen = untracked(isOpen);
  effect(() => {
    const open = isOpen();
    const current = view();
    if (wasOpen && !open) restoreInitialSelection();
    wasOpen = open;
    if (!current || (!open && props.variant === "inline")) return;
    if (open) {
      committed = false;
      inputValue.set("");
      snapshot.set(null);
    }
    const loading = ++generation;
    void readSnapshot(current).then((next) => {
      if (loading !== generation) return;
      described.set(next && { current: next.lineNumber, max: next.lineLengths.length });
      if (open && untracked(isOpen)) snapshot.set(next);
    });
  });

  effect(() => {
    const line = lineNumber();
    const initial = snapshot();
    const current = view();
    if (!isOpen() || !current || !initial) return;
    placed = line === null ? initial.selection : moveSelectionToLine(current, initial, line);
    if (line === null) showSelection(current, initial.selection);
  });

  effect(() => {
    const field = input();
    if (!isOpen() || !field) return;
    const frame = requestAnimationFrame(() => field.focus());
    return () => cancelAnimationFrame(frame);
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) restoreInitialSelection();
    props.onOpenChange(nextOpen);
  };

  const handleSubmit = () => {
    const current = view();
    const line = untracked(lineNumber);
    const initial = untracked(snapshot);
    if (!current || line === null || !initial) return;
    committed = true;
    moveSelectionToLine(current, initial, line);
    props.onOpenChange(false);
    current.focus();
  };

  const pressedOutside = async ({ pagePosition }: { pagePosition: Point }) => {
    const box = await untracked(panel)?.measure();
    if (!box || !untracked(isOpen)) return;
    const { x, y } = box.pagePosition;
    const { width, height } = box.bounds.size;
    const inside = pagePosition.x >= x && pagePosition.x <= x + width && pagePosition.y >= y && pagePosition.y <= y + height;
    if (inside) return;
    const now = (await untracked(view)?.selections())?.at(-1);
    if (now && placed && !sameSelection(now, placed)) committed = true;
    if (untracked(isOpen)) handleOpenChange(false);
  };
  const outside = () => (isOpen() && panel() ? <Overlay anchor={panel()} onPressOutside={(event) => void pressedOutside(event)} class="pointer-events-none size-0" /> : null);

  effect(() => {
    if (!isOpen()) return;
    return keymap.bind("escape", () => handleOpenChange(false), { when: "always", overFocused: true, passThrough: true });
  });

  const helperText = () => {
    if (!view()) return t("goToLineDialog.helper.editorUnavailable");
    const line = lineNumber();
    const cursor = described();
    if (line === null) return cursor ? t("goToLineDialog.helper.currentLineRange", cursor) : "";
    return t("goToLineDialog.helper.goToLine", { line });
  };

  const field = (placeholder: string, classes: { class: string; inputClass: string }) =>
    isOpen() ? (
      <Input
        testID={part(props.testID, "input")}
        value={inputValue()}
        placeholder={placeholder}
        autoFocus
        inputRef={(node) => input.set(node)}
        onChange={(value) => inputValue.set(value)}
        onSubmit={handleSubmit}
        class={classes.class}
        inputClass={classes.inputClass}
      />
    ) : (
      <Input
        testID={part(props.testID, "input")}
        value={inputValue()}
        placeholder={placeholder}
        onChange={(value) => inputValue.set(value)}
        onSubmit={handleSubmit}
        class={classes.class}
        inputClass={classes.inputClass}
      />
    );

  return () => {
    if (props.variant === "inline") {
      if (!isOpen()) return null;
      return (
        <View ref={(node) => panel.set(node)} testID={props.testID} class="ms-1 h-6 flex-row items-center gap-1">
          {field(t("goToLineDialog.field.linePlaceholderShort"), {
            class: "h-6 w-20 rounded-md bg-transparent px-2 hover:bg-interactive-hover focus-within:hover:bg-transparent",
            inputClass: "text-[12.5px] leading-[18px]",
          })}
          <Tooltip side="bottom" sideOffset={6} content={t("filesView.editor.goToLine")} testID={part(props.testID, "tooltip")}>
            <View class="flex-row">
              <Button
                testID={part(props.testID, "go")}
                variant="outline"
                size="xs"
                label={t("goToLineDialog.actions.go")}
                onPress={handleSubmit}
                disabled={!canSubmit()}
                class="h-6 px-2"
              />
            </View>
          </Tooltip>
          {outside()}
        </View>
      );
    }
    return (
      <View
        ref={(node) => panel.set(node)}
        testID={props.testID}
        class={[
          "absolute start-3 end-3 top-3 z-40 max-w-[32rem] rounded-xl border border-interactive-border bg-surface-elevated/94 p-2.5 shadow-lg backdrop-blur-sm transition-all",
          isOpen() ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-1 opacity-0",
        ].join(" ")}
      >
        <View class="min-w-0">
          {field(t("goToLineDialog.field.linePlaceholder"), {
            class: "h-8 w-full rounded-md bg-surface-elevated/60 dark:bg-linear-to-b dark:from-background/50 dark:to-background/50 hover:bg-surface-elevated/60 hover:bg-linear-to-b hover:from-interactive-hover hover:to-interactive-hover focus-within:hover:bg-surface-elevated/60 focus-within:hover:from-transparent focus-within:hover:to-transparent dark:focus-within:hover:from-background/50 dark:focus-within:hover:to-background/50",
            inputClass: "text-[13.5px] leading-[20px]",
          })}
          <View testID={part(props.testID, "helper")} class="mt-2 rounded-md bg-primary/15 px-3 py-1.5">
            <Text class="text-[13.5px] leading-[20px] text-foreground/95">{helperText()}</Text>
          </View>
        </View>
        {outside()}
      </View>
    );
  };
}
