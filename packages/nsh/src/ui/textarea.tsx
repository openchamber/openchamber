import { Image, PanResponder, signal, View } from "nsh";
import type { Bounds, InputRef, JSX, PasteEvent } from "nsh";
import { Input } from "nsh/base";

import { onFieldLeave, reportFocus } from "../host/focus";
import { touchType } from "../host/touch-type";
import { dialogTextField } from "./dialog/focus-scope";
import { edgePress } from "./edge-press";
import { FieldEdges, useFieldEscape } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import resizeGlyph from "./textarea-resize.svg";
import { scaled } from "./root-size";

const TEXTAREA_MIN_HEIGHT = 82;
const fieldLineHeight = () => scaled(touchType() ? 23 : 21);
const ROWS_FIELD_TOP_PADDING = 10;
const ROWS_FIELD_MIN_HEIGHT = 40;

export type TextareaProps = {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onPaste?: (event: PasteEvent) => void;
  placeholder?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  hasError?: boolean;
  simple?: boolean;
  autoFocus?: boolean;
  fieldRef?: (field: InputRef) => void;
  onSelectionChange?: (selection: { start: number; end: number }) => void;
  onComposingChange?: (composing: boolean) => void;
  onEscape?: () => void;
  onCaretMove?: (caret: Bounds) => void;
  rows?: number;
  maxLength?: number;
  lineHeight?: number;
  fieldHeight?: number;
  fieldMinHeight?: number;
  resizedHeight?: number | null;
  onResizeHeightChange?: (height: number) => void;
  resizeLabel?: string;
  endSlot?: JSX.Element;
  class?: string;
  outerClass?: string;
  testID?: string;
};

export function Textarea(props: TextareaProps) {
  const own = signal(props.defaultValue ?? "");
  const value = () => props.value ?? own();
  const report = reportFocus("textarea", { value });
  const registerField = dialogTextField();
  const escape = useFieldEscape(() => props.onEscape);
  const focused = () => {
    escape.onFocus();
    report.onFocus();
    visit.onFocus();
    props.onFocus?.();
  };
  const visit = onFieldLeave(() => {
    escape.onBlur();
    report.onBlur();
    props.onBlur?.();
  });
  const fieldRef = (node: InputRef) => {
    registerField({
      focus: () => {
        node.setSelection(0);
        node.focus();
      },
      measure: () => node.measure(),
      available: () => props.disabled !== true,
    });
    report.ref(node);
    props.fieldRef?.(node);
  };
  const change = (next: string) => {
    own.set(next);
    props.onChange?.(next);
  };
  const ownHeight = signal<number | null>(null);
  const stored = () => (props.resizedHeight !== undefined ? props.resizedHeight : ownHeight());
  const frame = signal({ wrapper: 0, field: 0 });
  const rows = () => props.rows === undefined ? undefined : Math.max(1, Math.trunc(props.rows));
  const rowsHeight = (padding: number) => {
    const count = rows();
    return count === undefined ? undefined : count * fieldLineHeight() + padding;
  };
  const rowsFieldHeight = () => {
    const count = rows();
    return count === undefined ? undefined : Math.max(count * (props.lineHeight ?? fieldLineHeight()) + scaled(ROWS_FIELD_TOP_PADDING), ROWS_FIELD_MIN_HEIGHT);
  };
  const fieldMinHeight = () => props.fieldMinHeight ?? TEXTAREA_MIN_HEIGHT;
  const minHeight = () => fieldMinHeight() + Math.max(0, frame().wrapper - frame().field);
  const height = () => {
    const h = stored();
    return h === null ? undefined : Math.max(h, minHeight());
  };
  let start = 0;

  if (props.simple) {
    return (
      <ScrollableOverlay fillContainer={false} outerClass={props.outerClass}>
        <Input
          testID={props.testID ? `${props.testID}-field` : undefined}
          multiline
          autoFocus={props.autoFocus}
          value={value()}
          onChange={({ value: next }) => change(next)}
          ref={fieldRef}
          onSelectionChange={({ start, end }) => props.onSelectionChange?.({ start, end })}
          onCompositionChange={(event) => {
            escape.onCompositionChange(event);
            props.onComposingChange?.(event.composing);
          }}
          onCaretMove={({ pageBounds }) => props.onCaretMove?.(pageBounds)}
          onFocus={focused}
          onBlur={visit.onBlur}
          onPaste={props.onPaste}
          placeholder={props.placeholder}
          maxLength={props.maxLength}
          accessibilityLabel={props.accessibilityLabel}
          readonly={props.disabled}
          autoCorrect={false}
          autoCapitalize="none"
          style={{ height: rowsHeight(16) }}
          class={`w-full bg-transparent px-3 py-2 text-[14px] leading-[21px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground placeholder:text-muted-foreground ${props.disabled ? "opacity-50" : ""} ${props.class ?? ""}`}
        />
      </ScrollableOverlay>
    );
  }

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => !props.disabled,
    onPanResponderGrant: () => {
      start = frame().wrapper;
    },
    onPanResponderMove: (_event, gesture) => {
      const next = Math.max(minHeight(), start + gesture.dy);
      if (props.onResizeHeightChange) props.onResizeHeightChange(next);
      else ownHeight.set(next);
    },
  });

  return (
    <View
      testID={props.testID}
      onLayout={({ bounds }) => frame.set({ ...frame(), wrapper: bounds.size.height })}
      disabled={props.disabled}
      accessibilityElementsHidden={false}
      class={`group relative w-full flex-col rounded-xl shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] disabled:opacity-50 bg-field-bg pb-2.5 hover:bg-field-bg-hover focus-within:hover:bg-field-bg ${props.outerClass ?? ""}`}
      style={height() === undefined ? undefined : { height: height() }}
    >
      <View class="min-h-0 flex-1 flex-col gap-2">
        <Input
          testID={props.testID ? `${props.testID}-field` : undefined}
          multiline
          autoFocus={props.autoFocus}
          value={value()}
          onChange={({ value: next }) => change(next)}
          ref={fieldRef}
          onFocus={focused}
          onBlur={visit.onBlur}
          onPaste={props.onPaste}
          onSelectionChange={({ start, end }) => props.onSelectionChange?.({ start, end })}
          onCompositionChange={(event) => {
            escape.onCompositionChange(event);
            props.onComposingChange?.(event.composing);
          }}
          placeholder={props.placeholder}
          maxLength={props.maxLength}
          accessibilityLabel={props.accessibilityLabel}
          readonly={props.disabled}
          autoCorrect={false}
          autoCapitalize="none"
          onLayout={({ bounds }) => frame.set({ ...frame(), field: bounds.size.height })}
          style={{ height: rowsFieldHeight(), minHeight: stored() === null ? props.fieldHeight ?? props.fieldMinHeight : props.fieldMinHeight, lineHeight: props.lineHeight }}
          class={`w-full flex-1 bg-transparent ps-3 pt-2.5 text-[14px] leading-[21px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] pe-2.5 ${rows() === undefined ? "h-0 min-h-[82px]" : "min-h-0"} ${
            props.disabled
              ? "text-field-text-disabled placeholder:text-field-text-disabled"
              : "text-foreground placeholder:text-muted-foreground group-hover:placeholder:text-foreground/80 focus:placeholder:text-foreground/80"
          } ${props.class ?? ""}`}
        />
        <View class="flex-row items-center justify-end gap-1.5 ps-3 pe-2.5">
          {props.endSlot}
          <View
            testID={props.testID ? `${props.testID}-resize` : undefined}
            {...edgePress}
            role="adjustable"
            accessibilityLabel={props.resizeLabel ?? "Resize textarea"}
            {...pan.panHandlers}
            class="-m-2 size-7 items-end justify-end p-2"
          >
            <Image src={resizeGlyph} class="size-3 tint-current text-muted-foreground" />
          </View>
        </View>
      </View>
      <FieldEdges radius={12} invalid={props.hasError} />
    </View>
  );
}
