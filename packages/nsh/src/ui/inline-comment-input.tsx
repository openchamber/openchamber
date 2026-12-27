import { cleanup, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { InputRef, ViewRef } from "nsh";

import type { GuestActionEntry } from "@/lib/guests/actions";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { useCommentFieldPicker } from "./comment-field-picker";
import { insertedBetween } from "./composer-editor";
import { GuestIcon } from "./guest-rail-icon";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { Spinner } from "./spinner";
import { Textarea } from "./textarea";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type CommentRange = { start: number; end: number; side?: "additions" | "deletions" };

export type GuestDiffActionRequest = {
  kind: "diff";
  action: string;
  directory: string | null;
  path: string;
  startLine: number;
  endLine: number;
  side?: "additions" | "deletions";
};

export type InlineCommentInputProps = {
  initialText?: string;
  onTextChange?: (text: string) => void;
  onSave: (text: string, range?: CommentRange) => boolean | void;
  onCancel: () => void;
  fileLabel?: string;
  lineRange?: CommentRange;
  isEditing?: boolean;
  class?: string;
  maxWidth?: number;
  bandColor?: string;
  floating?: boolean;
  band?: boolean;
  wholeFile?: boolean;
  saveLabel?: string;
  saving?: boolean;
  review?: {
    add: (text: string, range?: CommentRange) => Promise<boolean>;
    suggestionCode?: () => string;
  };
  isMobile?: boolean;
  enterSubmits?: boolean;
  lineActions?: readonly GuestActionEntry[];
  runGuestAction?: (entry: GuestActionEntry, request: GuestDiffActionRequest) => void;
  resolveEffectiveDirectory?: () => string | null;
  attachCitedImages?: (text: string) => void;
  /**
   * The comment's view while focus is inside it, null once focus leaves: an editor block widget
   * passes its `onCommentFocus` here, so the file editor keeps the field above the keyboard
   * (React finds the focused `[data-comment-input]` element).
   */
  onCommentFocus?: (field: ViewRef | null) => void;
  testID?: string;
};

const SAVE_SHORTCUT = "Enter";
const MAX_FIELD_HEIGHT_PX = 120;
const NO_ACTIONS: readonly GuestActionEntry[] = [];

const baseName = (path: string) => path.split("/").pop() || path;

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

const normalizeRange = (range?: CommentRange) => {
  if (!range) return undefined;
  return { ...range, start: Math.min(range.start, range.end), end: Math.max(range.start, range.end) };
};

function TipLabel(props: { text: string }) {
  return <Text>{props.text}</Text>;
}

const PICKER_KEYS = [["tab", "Tab"], ["up", "ArrowUp"], ["down", "ArrowDown"], ["ctrl+n", "n"], ["ctrl+p", "p"]] as const;

export function InlineCommentInput(props: InlineCommentInputProps) {
  const text = signal(props.initialText ?? "");
  const closeTooltipOpen = signal(false);
  const addingToReview = signal(false);
  let stableRange = props.lineRange;
  const isMobile = () => props.isMobile === true;
  const floating = () => props.floating === true;
  const band = () => props.band !== false;
  const saving = () => props.saving === true;
  const hasText = () => Boolean(text().trim());

  const handleTextChange = (value: string) => {
    text.set(value);
    if (!value.trim()) closeTooltipOpen.set(false);
    props.onTextChange?.(value);
  };

  let field: InputRef | undefined;
  let caret = text().length;
  const caretBounds = signal<{ top: number; bottom: number; left: number } | null>(null);
  const fieldPicker = useCommentFieldPicker({
    getText: () => text(),
    getCaret: () => caret,
    replaceRange: (from, to, insert) => {
      field?.focus();
      field?.setSelection(from, to);
      field?.insertText(insert);
    },
    caretCoords: (position) => (position === caret ? caretBounds() : null),
    get textClass() { return isMobile() ? "text-[16px] leading-[24px]" : "text-[14px] leading-[20px]"; },
    get testID() { return sub(props.testID, "picker"); },
  });
  const typeText = (value: string) => {
    const inserted = insertedBetween(text(), value);
    caret = inserted.start + inserted.text.length;
    handleTextChange(value);
    fieldPicker.sync(value, caret, inserted.text.length <= 1 || !inserted.text.includes(":"));
  };

  const displayRange = () => normalizeRange(props.lineRange);
  const rangeLabel = () => {
    if (props.wholeFile) return t("inlineComment.range.wholeFile");
    const range = displayRange();
    if (!range) return null;
    return range.start === range.end
      ? t("review.range.line", { line: range.start })
      : t("inlineComment.range.lines", { start: range.start, end: range.end });
  };
  const ariaLabel = () => {
    const range = displayRange();
    return [props.fileLabel, range ? t("inlineComment.range.lines", { start: range.start, end: range.end }) : null]
      .filter(Boolean)
      .join(" • ") || t("inlineComment.actions.comment");
  };

  const save = () => {
    if (props.lineRange) stableRange = props.lineRange;
    if (text().trim() && !saving()) {
      if (props.onSave(text(), normalizeRange(stableRange)) === false) return;
      props.attachCitedImages?.(text());
    }
  };

  const addToReview = async () => {
    const review = props.review;
    if (!review || !text().trim() || addingToReview()) return;
    if (props.lineRange) stableRange = props.lineRange;
    addingToReview.set(true);
    try {
      await review.add(text(), normalizeRange(stableRange));
    } finally {
      addingToReview.set(false);
    }
  };

  const insertSuggestion = () => {
    const suggestionCode = props.review?.suggestionCode;
    if (!suggestionCode) return;
    const current = text();
    const lead = current.length > 0 && !current.endsWith("\n") ? "\n" : "";
    handleTextChange(`${current}${lead}\`\`\`suggestion\n${suggestionCode()}\n\`\`\`\n`);
  };

  let bindings: (() => void)[] = [];
  const composing = signal(false);
  let holdsFocus = false;
  const release = () => {
    for (const off of bindings) off();
    bindings = [];
  };
  cleanup(release);
  const picking = (key: string, otherwise?: () => void) => () => {
    const ctrlKey = key === "n" || key === "p";
    const event = { key, ctrlKey, metaKey: false, altKey: false, shiftKey: false, preventDefault: () => {}, stopPropagation: () => {} };
    if (!fieldPicker.handleKeyDown(event)) otherwise?.();
  };
  const bindKeys = () => {
    release();
    if (untracked(composing)) return;
    const options = { forFocus: true, when: "always", overFocused: true } as const;
    bindings = [keymap.bind("escape", picking("Escape", () => props.onCancel()), options)];
    if (props.enterSubmits !== false || fieldPicker.isOpen()) {
      bindings.push(keymap.bind("enter", picking("Enter", props.enterSubmits === false ? () => field?.insertText("\n") : save), options));
    }
    if (!fieldPicker.isOpen()) return;
    for (const [keys, key] of PICKER_KEYS) {
      bindings.push(keymap.bind(keys, picking(key), { ...options, repeat: true, passThrough: key === "Tab" && fieldPicker.passesTab() }));
    }
  };
  effect(() => {
    fieldPicker.isOpen();
    fieldPicker.passesTab();
    composing();
    if (holdsFocus) untracked(bindKeys);
  });

  let container: ViewRef | undefined;
  const focusIn = () => {
    holdsFocus = true;
    bindKeys();
    if (container) props.onCommentFocus?.(container);
  };
  const focusOut = () => {
    holdsFocus = false;
    composing.set(false);
    release();
    props.onCommentFocus?.(null);
  };

  const compactAttach = () => isMobile() && Boolean(props.review?.suggestionCode) && !props.saveLabel;

  const commentContext = () => (
    <View testID={sub(props.testID, "context")} class="min-w-0 flex-1 flex-row items-center gap-1.5 text-[12px] leading-[16px] text-muted-foreground">
      {props.fileLabel ? <Text class="min-w-0 truncate font-medium text-foreground">{baseName(props.fileLabel)}</Text> : null}
      {rangeLabel() ? <Text class="shrink-0 whitespace-nowrap">{rangeLabel() ?? ""}</Text> : null}
    </View>
  );

  const cancelButton = (size: string, iconSize: string, floatingButton: boolean) => (
    <Tooltip
      triggerClass={floatingButton ? "absolute -start-1 -top-1 z-10" : undefined}
      content={<TipLabel text={t("inlineComment.actions.cancel")} />}
      side="top"
      sideOffset={6}
      open={hasText() && closeTooltipOpen()}
      onOpenChange={(next) => closeTooltipOpen.set(hasText() && next)}
    >
      <Button
        testID={sub(props.testID, "cancel")}
        variant="ghost"
        size="icon"
        disabled={!hasText()}
        accessibilityLabel={t("inlineComment.actions.cancel")}
        onPress={() => props.onCancel()}
        class={cx(
          floatingButton
            ? "rounded-full bg-oc-glass-popover text-muted-foreground transition duration-150 hover:bg-oc-glass-popover hover:text-foreground disabled:opacity-0"
            : "shrink-0 text-muted-foreground transition duration-150",
          "transition duration-150",
          hasText() ? "scale-100 opacity-100" : floatingButton ? "scale-75 opacity-0" : "scale-90 opacity-0",
          size,
        )}
      >
        <Icon name="close" class={iconSize} />
      </Button>
    </Tooltip>
  );

  return (
    <View
      ref={(ref: ViewRef) => { container = ref; }}
      testID={props.testID}
      class={cx("w-full", !floating() && band() && "bg-interactive-selection px-3 py-2", props.class)}
      style={{
        maxWidth: props.maxWidth ? Math.max(200, Math.floor(props.maxWidth)) : undefined,
        backgroundColor: floating() || !band() ? undefined : props.bandColor,
      }}
      onFocusIn={focusIn}
      onFocusOut={focusOut}
    >
      <View
        testID={sub(props.testID, "field")}
        class={cx(
          "relative text-foreground",
          floating()
            ? `flex-row items-end gap-2 rounded-3xl bg-oc-glass-popover py-1 pe-1 ps-4 backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`
            : "rounded-lg bg-field-bg inset-ring-[0.5px] inset-ring-foreground/16 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:inset-ring-foreground/14 dark:shadow-[inset_0_0.5px_0_0_color-mix(in_srgb,var(--foreground)_8%,transparent),0_1px_2px_rgba(0,0,0,0.4)] focus-within:inset-ring-[1px] focus-within:inset-ring-foreground/26 dark:focus-within:inset-ring-foreground/26",
        )}
      >
        {floating() ? cancelButton(isMobile() ? "size-6" : "size-5", isMobile() ? "size-3.5" : "size-3", true) : null}
        {fieldPicker.picker}
        {isMobile() && !floating() ? <View class="px-3 pt-2">{commentContext()}</View> : null}
        <Textarea
          testID={sub(props.testID, "text")}
          simple
          autoFocus
          value={text()}
          onChange={typeText}
          onComposingChange={(active) => composing.set(active)}
          onEscape={picking("Escape", () => props.onCancel())}
          fieldRef={(ref) => { field = ref; }}
          onSelectionChange={({ start }) => {
            caret = start;
            fieldPicker.sync(text(), start, false);
          }}
          onCaretMove={({ origin, size }) => caretBounds.set({ top: origin.y, bottom: origin.y + size.height, left: origin.x })}
          placeholder={isMobile() ? t("inlineComment.input.placeholderShort") : t("inlineComment.input.placeholder", { shortcut: SAVE_SHORTCUT })}
          accessibilityLabel={ariaLabel()}
          outerClass={floating() ? "min-w-0 flex-1" : "w-full"}
          class={cx(
            `min-w-0 max-h-[${MAX_FIELD_HEIGHT_PX}px] text-[14px] leading-[20px]`,
            floating() ? "py-1.5 px-0" : cx("px-3 pb-1 pt-2", isMobile() ? "min-h-[60px]" : "min-h-[52px]"),
            isMobile() && "text-[16px] leading-[24px]",
          )}
        />
        {floating() ? (
          <Tooltip content={<TipLabel text={t("inlineComment.actions.comment")} />} side="top" sideOffset={6}>
            <TooltipPressable
              testID={sub(props.testID, "save")}
              role="button"
              focusable
              disabled={!hasText()}
              accessibilityLabel={t("inlineComment.actions.comment")}
              accessibilityState={{ disabled: !hasText() }}
              onPress={save}
              class={cx(
                "mb-0.5 shrink-0 items-center justify-center rounded-full bg-primary-base text-primary-foreground transition-opacity duration-150 hover:opacity-90 disabled:opacity-40",
                isMobile() ? "h-9 w-9" : "h-8 w-8",
              )}
            >
              <Icon name="attachment-2" class="h-4 w-4" />
            </TooltipPressable>
          </Tooltip>
        ) : (
          <View testID={sub(props.testID, "toolbar")} class="min-w-0 flex-row items-center gap-1.5 pb-1.5 pe-1.5 ps-3">
            {isMobile() ? null : commentContext()}
            <View class={isMobile() ? "flex-1 flex-row flex-wrap items-center justify-end gap-1.5" : "flex-row items-center gap-1.5"}>
              {props.fileLabel && props.lineRange
                ? (props.lineActions ?? NO_ACTIONS).map((entry) => {
                  const fileLabel = props.fileLabel ?? "";
                  const range = props.lineRange;
                  const runLineAction = () => {
                    if (!range) return;
                    const request: GuestDiffActionRequest = {
                      kind: "diff",
                      action: entry.action.id,
                      directory: props.resolveEffectiveDirectory?.() || null,
                      path: fileLabel,
                      startLine: range.start,
                      endLine: range.end,
                    };
                    if (range.side) request.side = range.side;
                    props.runGuestAction?.(entry, request);
                  };
                  const actionID = sub(props.testID, `action-${entry.guest.id}-${entry.action.id}`);
                  return isMobile() ? (
                    <Button testID={actionID} variant="ghost" size="sm" class="min-w-0 shrink gap-1.5 px-1.5 text-muted-foreground" onPress={runLineAction}>
                      <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="size-4 shrink-0" />
                      <Text class="truncate">{entry.action.label}</Text>
                    </Button>
                  ) : (
                    <Tooltip content={<TipLabel text={entry.action.label} />} side="top" sideOffset={6}>
                      <Button testID={actionID} variant="ghost" size="icon" class="size-7 shrink-0 text-muted-foreground" accessibilityLabel={entry.action.label} onPress={runLineAction}>
                        <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="size-4" />
                      </Button>
                    </Tooltip>
                  );
                })
                : null}
              {props.review?.suggestionCode && isMobile() ? (
                <Button testID={sub(props.testID, "suggest")} variant="ghost" size="sm" class="me-auto shrink-0 px-0 text-muted-foreground" onPress={insertSuggestion} label={t("review.action.suggest")} />
              ) : props.review?.suggestionCode ? (
                <Tooltip content={<TipLabel text={t("review.action.suggest")} />} side="top" sideOffset={6}>
                  <Button testID={sub(props.testID, "suggest")} variant="ghost" size="icon" class="size-7 shrink-0 text-muted-foreground" onPress={insertSuggestion} accessibilityLabel={t("review.action.suggest")}>
                    <Icon name="code-box" class="size-4" />
                  </Button>
                </Tooltip>
              ) : null}
              {props.review ? (
                <Button
                  testID={sub(props.testID, "add-to-review")}
                  variant="outline"
                  size={isMobile() ? "sm" : "xs"}
                  class="shrink-0"
                  onPress={() => void addToReview()}
                  disabled={!hasText() || addingToReview()}
                >
                  {addingToReview() ? <Spinner class="size-3.5" /> : null}
                  <Text>{t("review.action.addToReview")}</Text>
                </Button>
              ) : null}
              {cancelButton(isMobile() ? "size-8" : "size-7", "size-4", false)}
              <Button
                testID={sub(props.testID, "save")}
                size={compactAttach() ? "icon" : isMobile() ? "sm" : "xs"}
                class="shrink-0"
                accessibilityLabel={props.saveLabel ?? t("review.action.attach")}
                onPress={save}
                disabled={!hasText() || saving()}
              >
                {saving() ? <Spinner class="size-3.5" /> : props.saveLabel ? null : <Icon name="attachment-2" class="size-3.5" />}
                {compactAttach() ? null : <Text>{props.saveLabel ?? t("review.action.attach")}</Text>}
                {isMobile() ? null : <Text class="text-[0.6875rem] opacity-70">{SAVE_SHORTCUT}</Text>}
              </Button>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}
