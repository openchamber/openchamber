import { computed, effect, keymap, signal, Text, View } from "nsh";
import type { InputRef, JSX } from "nsh";
import type { EditorSearch } from "nsh/base";

import { Input } from "../input/input";
import { Tooltip } from "../tooltip";
import type { StepDirection } from "./search-matches";

const FIELD_STYLE = { height: 26, paddingLeft: 0, paddingRight: 0, borderWidth: 1, borderStyle: "solid", borderRadius: 6 } as const;
const FIELD_INPUT_STYLE = { height: 24, paddingLeft: 8, paddingRight: 8, fontSize: 12, lineHeight: 12 };
const BUTTON_CLASS = "group shrink-0 flex-row items-center justify-center rounded-[4px] hover:bg-interactive-hover";
const GLYPH_CLASS = "text-muted-foreground group-hover:text-surface-elevated-foreground";
const FLAG_STYLE = { marginRight: 6.24 };
const TOOLTIP_DELAY = 600;

type FindBarProps = {
  search: EditorSearch;
  count: string;
  replacement: string;
  readOnly?: boolean;
  compact?: boolean;
  onSearch: (search: EditorSearch) => void;
  onReplacement: (text: string) => void;
  onStep: (direction: StepDirection) => void;
  onSelectAll: () => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
  onFindFocus: (focused: boolean) => void;
  findRef: (field: InputRef) => void;
  onHeight: (height: number) => void;
};

function GlyphButton(props: { label: string; hint: string; glyph: string; size?: number; tall?: boolean; onPress: () => void }) {
  const size = () => props.size ?? 15;
  return (
    <Tooltip content={props.hint} delay={TOOLTIP_DELAY} triggerClass="shrink-0">
      <View role="button" accessibilityLabel={props.label} onPress={props.onPress} class={`${BUTTON_CLASS} active:bg-interactive-active focus-visible:ring-1 focus-visible:ring-interactive-focus-ring ${props.tall ? "size-9" : "size-[26px]"}`}>
        <Text class={GLYPH_CLASS} style={{ fontSize: size(), lineHeight: size() }}>{props.glyph}</Text>
      </View>
    </Tooltip>
  );
}

function FlagButton(props: { label: string; hint: string; on: boolean; onPress: () => void; children: JSX.Element }) {
  return (
    <Tooltip content={props.hint} delay={TOOLTIP_DELAY} triggerClass="shrink-0">
      <View role="checkbox" accessibilityLabel={props.label} accessibilityState={{ checked: props.on }} onPress={props.onPress}
        class={`${BUTTON_CLASS} size-[26px] border ${props.on ? "border-interactive-border bg-interactive-hover" : "border-transparent"}`} style={FLAG_STYLE}>
        {props.children}
      </View>
    </Tooltip>
  );
}

function BarField(props: {
  label: string;
  value: string;
  tall?: boolean;
  onChange: (value: string) => void;
  onEnter: (shift: boolean) => void;
  onFocus?: (focused: boolean) => void;
  fieldRef?: (field: InputRef) => void;
}) {
  const focused = signal(false);
  const composing = signal(false);
  const focus = (next: boolean) => {
    focused.set(next);
    props.onFocus?.(next);
  };
  effect(() => {
    if (!focused() || composing()) return;
    return keymap.bind({ enter: () => props.onEnter(false), "shift+enter": () => props.onEnter(true) }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });
  return (
    <Input bare size="compact" class={`min-w-0 border bg-surface-elevated ${focused() ? "border-interactive-border-focus" : "border-interactive-border"}`}
      style={{ ...FIELD_STYLE, height: props.tall ? 36 : 26 }} inputStyle={FIELD_INPUT_STYLE}
      inputClass="text-surface-elevated-foreground placeholder:text-muted-foreground" value={props.value} label={props.label} placeholder={props.label}
      inputRef={props.fieldRef} onFocus={() => focus(true)} onBlur={() => { composing.set(false); focus(false); }}
      onComposingChange={composing.set} onChange={props.onChange} submitBehavior="submit" />
  );
}

export function FindBar(props: FindBarProps) {
  const compact = computed(() => props.compact === true);
  const readOnly = computed(() => props.readOnly === true);
  const toggle = (flag: "caseSensitive" | "regex" | "wholeWord") => props.onSearch({ ...props.search, [flag]: !props.search[flag] });
  const flagGlyph = (on: boolean | undefined) => `font-semibold ${on ? "text-surface-elevated-foreground" : GLYPH_CLASS}`;
  const findField = () => (
    <BarField label="Find" value={props.search.query} tall={compact()} fieldRef={props.findRef} onFocus={props.onFindFocus}
      onChange={(query) => props.onSearch({ ...props.search, query })} onEnter={(shift) => props.onStep(shift ? "previous" : "next")} />
  );
  const previous = () => <GlyphButton label="previous" hint="Previous match" glyph="↑" tall={compact()} onPress={() => props.onStep("previous")} />;
  const next = () => <GlyphButton label="next" hint="Next match" glyph="↓" tall={compact()} onPress={() => props.onStep("next")} />;
  const all = () => <GlyphButton label="all" hint="Select all matches" glyph="≡" size={17} onPress={props.onSelectAll} />;
  const close = () => (
    <View class="shrink-0" style={{ marginLeft: compact() ? 0 : -4, marginRight: compact() ? 0 : 4 }}>
      <GlyphButton label="close" hint="Close" glyph="×" size={16} tall={compact()} onPress={props.onClose} />
    </View>
  );
  const message = () => (
    <View class="shrink-0 px-1.5" accessibilityLiveRegion="polite">
      <Text class="text-[11px] leading-[26px] text-muted-foreground">{props.count}</Text>
    </View>
  );
  const flags = () => (
    <>
      <FlagButton label="match case" hint="Match case" on={props.search.caseSensitive === true} onPress={() => toggle("caseSensitive")}>
        <Text class={`${flagGlyph(props.search.caseSensitive)} text-[12px] leading-[12px] tracking-[-0.5px]`}>Aa</Text>
      </FlagButton>
      <FlagButton label="regexp" hint="Regular expression" on={props.search.regex === true} onPress={() => toggle("regex")}>
        <Text class={`${flagGlyph(props.search.regex)} font-mono text-[13px] leading-[13px]`}>.*</Text>
      </FlagButton>
      <FlagButton label="by word" hint="Match whole word" on={props.search.wholeWord === true} onPress={() => toggle("wholeWord")}>
        <Text class={`${flagGlyph(props.search.wholeWord)} text-[12px] leading-[12px] underline`}>ab</Text>
      </FlagButton>
    </>
  );
  const wide = () => (
    <>
      <View class="flex-row items-center" style={{ height: 30.8 }}>
        <View class="min-w-[100px] flex-1" style={{ marginRight: 7.2 }}>{findField()}</View>
        {flags()}
        {message()}
        {close()}
      </View>
      <View class="flex-row items-center gap-[0.6px]" style={{ height: 31.2, paddingRight: 2.4 }}>
        {readOnly() ? null : (
          <View class="min-w-[80px] flex-1" style={{ marginRight: 6.6 }}>
            <BarField label="Replace" value={props.replacement} onChange={props.onReplacement} onEnter={props.onReplace} />
          </View>
        )}
        {previous()}
        {next()}
        {all()}
        {readOnly() ? null : (
          <>
            <GlyphButton label="replace" hint="Replace" glyph="⇄" onPress={props.onReplace} />
            <GlyphButton label="replace all" hint="Replace all" glyph="⇉" onPress={props.onReplaceAll} />
          </>
        )}
      </View>
    </>
  );
  return (
    <View class="absolute z-10 flex-row justify-end" style={{ top: 6, left: 0, right: 14, pointerEvents: "box-none" }}>
      <View onLayout={(event) => props.onHeight(event.bounds.size.height)}
        class={`rounded-[10px] border border-interactive-border bg-surface-elevated/85 p-1 shadow-[0_2px_8px_rgba(0,0,0,0.12)] ${compact() ? "min-w-0 shrink" : "w-[480px] min-w-[360px] shrink"}`}>
        {compact() ? (
          <View class="flex-row items-center gap-[2.6px]" style={{ height: 40.8 }}>
            <View class="w-48 min-w-0 shrink" style={{ marginRight: 6.6 }}>{findField()}</View>
            {message()}
            {previous()}
            {next()}
            {close()}
          </View>
        ) : wide()}
      </View>
    </View>
  );
}
