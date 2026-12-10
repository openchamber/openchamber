import { cleanup, effect, keymap, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Editor } from "nsh/base";
import type { EditorProps, EditorRef, EditorSearch, EditorSearchResult } from "nsh/base";
import { Button } from "../button";
import { Input } from "../input/input";

export type BlockWidgetDef = { afterLine: number; id: string; height: number; content: () => JSX.Element };
type SearchLabel = "find" | "next" | "previous" | "replace" | "replaceAll" | "close" | "caseSensitive" | "wholeWord" | "regex";
type Props = {
  value: string;
  onChange: (value: string) => void;
  onViewReady?: (view: EditorRef) => void;
  onViewDestroy?: () => void;
  readOnly?: boolean;
  detached?: boolean;
  highlightLines?: { start: number; end: number };
  blockWidgets?: readonly BlockWidgetDef[];
  enableSearch?: boolean;
  searchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
  labels: Record<SearchLabel, string>;
  label: string;
  language?: string;
  lineNumbers?: boolean;
  softWrap?: boolean;
  fontSize?: number;
  decorations?: EditorProps["decorations"];
  onSelectionChange?: EditorProps["onSelectionChange"];
  class?: string;
  testID?: string;
};

export function CodeMirrorEditor(props: Props) {
  let editor: EditorRef | undefined;
  const searchOpen = signal(false);
  const focusWithin = signal(false);
  const search = signal<EditorSearch>({ query: "" });
  const replacement = signal("");
  const result = signal<EditorSearchResult>({ count: 0 });
  const visible = () => props.enableSearch !== false && (props.searchOpen ?? searchOpen());
  const toggle = (open: boolean) => {
    searchOpen.set(open);
    props.onSearchOpenChange?.(open);
    if (!open) editor?.focus();
  };
  effect(() => {
    if (!focusWithin() || props.detached || props.enableSearch === false) return;
    const bindings = [keymap.bind("mod+f", () => toggle(true), { forFocus: true })];
    if (visible()) bindings.push(keymap.bind("escape", () => toggle(false), { forFocus: true }));
    return () => bindings.forEach(remove => remove());
  });
  cleanup(() => props.onViewDestroy?.());
  const marks = () => {
    const range = props.highlightLines;
    if (!range) return props.decorations;
    const start = Math.max(1, range.start) - 1;
    const end = Math.min(props.value.split("\n").length, Math.max(range.start, range.end, 1)) - 1;
    if (end < start) return props.decorations;
    return [...(props.decorations ?? []), {
      range: { start: { line: start, column: 0 }, end: { line: end, column: Number.MAX_SAFE_INTEGER } },
      lineClass: "bg-interactive-selection",
    }];
  };
  const widgets = () => {
    if (!props.blockWidgets?.length) return [];
    const lines = props.value.split("\n").length;
    return props.blockWidgets.filter(w => w.afterLine >= 1 && w.afterLine <= lines);
  };
  const action = (label: SearchLabel, run: () => void) => <Button size="xs" variant="ghost" label={props.labels[label]} onPress={run} />;
  return (
    <View class={`${props.detached ? "hidden" : "flex-1"} min-h-0 ${props.class ?? ""}`}
      onFocusIn={() => focusWithin.set(true)} onFocusOut={() => focusWithin.set(false)}>
      {visible() ? <View class="gap-1 px-2 py-1 bg-surface-elevated">
        <View class="flex-row gap-1 items-center">
          <Input size="compact" class="flex-1" value={search().query} label={props.labels.find} autoFocus
            onChange={query => search.set({ ...search(), query })} onSubmit={() => editor?.run("findNext")} />
          <Text accessibilityLiveRegion="polite">{result().count ? `${(result().current ?? 0) + 1}/${result().count}` : ""}</Text>
          {action("previous", () => editor?.run("findPrevious"))}
          {action("next", () => editor?.run("findNext"))}
          {action("close", () => toggle(false))}
        </View>
        <View class="flex-row items-center">
          {(["caseSensitive", "regex", "wholeWord"] as const).map(flag => (
            <Button size="xs" variant="chip" label={props.labels[flag]} pressed={!!search()[flag]}
              onPress={() => search.set({ ...search(), [flag]: !search()[flag] })} />
          ))}
        </View>
        {props.readOnly ? null : <View class="flex-row items-center gap-1">
          <Input size="compact" class="flex-1" label={props.labels.replace} value={replacement()} onChange={replacement.set} />
          {action("replace", () => editor?.replace(replacement()))}
          {action("replaceAll", () => { void editor?.replaceAll(replacement()); })}
        </View>}
      </View> : null}
      <Editor testID={props.testID} accessibilityLabel={props.label} value={props.value}
        ref={view => { editor = view; props.onViewReady?.(view); }}
        class="flex-1 min-h-0 bg-background" readOnly={props.readOnly}
        language={props.language} fontSize={props.fontSize ?? 13} lineHeight={24}
        lineNumbers={props.lineNumbers ?? true} folding={false} indentGuides={false} autoClose={false}
        activeLine={false} softWrap={props.softWrap} tabSize={2} hardTabs={false} scrollBeyondLastLine={false}
        decorations={marks()} onSelectionChange={props.onSelectionChange}
        search={visible() ? search() : null} onSearchChange={e => result.set(e.result)}
        blocks={widgets().map(w => ({ id: w.id, height: w.height, line: w.afterLine - 1 }))}
        renderBlock={b => props.blockWidgets?.find(w => w.id === b.id)?.content() ?? null}
        onChange={e => { if (e.value !== props.value && !props.readOnly) props.onChange(e.value); }}
      />
    </View>
  );
}
