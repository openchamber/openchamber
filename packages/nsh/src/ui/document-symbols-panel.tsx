import { cleanup, computed, effect, keymap, Overlay, signal, Text, untracked, View, windowSize } from "nsh";
import type { Point, ViewRef } from "nsh";
import type { CommandRef } from "nsh/base";
import type { DocumentSymbol, DocumentSymbolKind } from "@/lib/codemirror/documentSymbols";

import { Command } from "./command";
import type { CommandListItem } from "./command";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { t } from "../lib/i18n";

export type { DocumentSymbol, DocumentSymbolKind } from "@/lib/codemirror/documentSymbols";

export type DocumentSymbolsPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  symbols?: DocumentSymbol[] | null;
  onSelectSymbol?: (symbol: DocumentSymbol) => void;
  onFocusEditor?: () => void;
  toggles?: () => readonly (ViewRef | null | undefined)[];
  testID?: string;
};

const KIND_ICON = {
  function: "braces",
  method: "braces",
  class: "box-3",
  type: "code-box",
  module: "folder-3",
  heading: "text",
} satisfies Record<DocumentSymbolKind, IconName>;

const symbolID = ({ from }: DocumentSymbol) => String(from);

export async function covers(view: ViewRef | null | undefined, { x, y }: Point): Promise<boolean> {
  const box = await view?.measure().catch(() => null);
  if (!box) return false;
  const { pagePosition: at, bounds: { size } } = box;
  return x >= at.x && x <= at.x + size.width && y >= at.y && y <= at.y + size.height;
}

export function DocumentSymbolsPanel(props: DocumentSymbolsPanelProps) {
  const open = computed(() => props.open);
  const query = signal("");
  const symbols = computed<DocumentSymbol[]>(() => props.symbols ?? []);
  const reading = () => props.symbols === null;
  const listHeight = () => Math.max(0, Math.min(320, windowSize().height - 256));

  const close = () => {
    props.onOpenChange(false);
    props.onFocusEditor?.();
  };

  const select = (symbol: DocumentSymbol) => {
    props.onSelectSymbol?.(symbol);
    close();
  };

  const shown = computed(() => {
    const search = query().trim().toLowerCase();
    return search ? symbols().filter((symbol) => symbol.name.toLowerCase().includes(search)) : symbols();
  });

  const items = computed<CommandListItem[]>(() =>
    shown().map((symbol) => ({ id: symbolID(symbol), label: `${symbol.name} ${symbol.line}` })),
  );
  const byID = computed(() => new Map(symbols().map((symbol) => [symbolID(symbol), symbol])));
  const rowID = (symbol: DocumentSymbol, part: string) => props.testID && `${props.testID}-command-${symbolID(symbol)}-${part}`;

  const panel = signal<ViewRef | null>(null);
  const pressedOutside = async ({ pagePosition }: { pagePosition: Point }) => {
    const inside = await Promise.all([untracked(panel), ...(props.toggles?.() ?? [])].map((view) => covers(view, pagePosition)));
    if (!inside.includes(true)) props.onOpenChange(false);
  };

  let command: CommandRef | undefined;
  let highlighted: string | null = null;
  const bindings: (() => void)[] = [];
  const release = () => bindings.splice(0).forEach((remove) => remove());
  cleanup(release);

  let steps = 0;
  let chosen = false;
  const focused = signal(false);
  let releaseHeld: (() => void) | undefined;
  const letGo = () => {
    releaseHeld?.();
    releaseHeld = undefined;
  };
  cleanup(letGo);
  const catchUp = () => {
    const rows = items();
    if (reading()) return;
    if (rows.length === 0) {
      steps = 0;
      chosen = false;
      return;
    }
    const row = rows[((steps % rows.length) + rows.length) % rows.length];
    const symbol = byID().get(row.id);
    if (chosen) {
      if (symbol) select(symbol);
    } else if (steps !== 0 && command) {
      steps = 0;
      command.highlight(row.id);
    }
  };
  const forget = () => {
    letGo();
    steps = 0;
    chosen = false;
    focused.set(false);
  };
  const holdKeys = () => {
    forget();
    const step = (by: number) => () => { if (!chosen) steps += by; };
    releaseHeld = keymap.bind({
      down: step(1),
      up: step(-1),
      enter: () => {
        chosen = true;
        untracked(catchUp);
      },
      escape: close,
    }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  };
  effect(() => {
    if (!open() || reading() || (!focused() && !chosen)) return;
    items();
    untracked(catchUp);
  });
  let wasClosed = false;
  effect(() => {
    if (!open()) {
      wasClosed = true;
      release();
      forget();
      command = undefined;
      highlighted = null;
      return;
    }
    query.set("");
    if (wasClosed) holdKeys();
  });

  const move = (offset: number) => {
    const rows = items();
    if (rows.length === 0) return;
    const index = Math.max(0, rows.findIndex(({ id }) => id === highlighted));
    const next = (index + offset + rows.length) % rows.length;
    command?.highlight(rows[next].id);
  };
  const highlightEdge = (last: boolean) => {
    const rows = items();
    const item = rows[last ? rows.length - 1 : 0];
    if (item) command?.highlight(item.id);
  };
  const bind = () => {
    letGo();
    focused.set(true);
    if (bindings.length) return;
    bindings.push(keymap.bind({
      "ctrl+n": () => move(1),
      "ctrl+j": () => move(1),
      "ctrl+p": () => move(-1),
      "ctrl+k": () => move(-1),
      "cmd+down": () => highlightEdge(true),
      "cmd+up": () => highlightEdge(false),
      "alt+down": () => move(1),
      "alt+up": () => move(-1),
    }, { when: "always", forFocus: true, overFocused: true, repeat: true }));
  };
  return () =>
    open() ? (
      <View
        ref={(node) => panel.set(node)}
        testID={props.testID}
        class="absolute start-3 end-3 top-3 z-40 max-w-[28rem] overflow-hidden rounded-xl border border-interactive-border bg-surface-elevated shadow-lg"
        onFocusIn={bind}
        onFocusOut={release}
      >
        <Command
          testID={props.testID ? `${props.testID}-command` : undefined}
          ref={(ref) => { command = ref; }}
          fitContent
          loop
          autoFocus
          shouldFilter={false}
          items={items()}
          query={query()}
          onQueryChange={(next) => query.set(next)}
          placeholder={t("filesView.symbols.placeholder")}
          accessibilityLabel={t("filesView.symbols.placeholder")}
          empty={reading() ? "" : symbols().length === 0 ? t("filesView.symbols.noneInFile") : t("filesView.symbols.noMatches")}
          emptyClass="px-3 py-4 text-start text-muted-foreground text-[12.5px] leading-[18px]"
          itemClass={() => "px-2 py-1 text-[12.5px] leading-[18px]"}
          listClass={`max-h-[${listHeight()}px] pl-0 pr-1.5 pb-0`}
          onHighlightChange={(id) => { highlighted = id; }}
          onCancel={close}
          onSelect={(id) => {
            const symbol = byID().get(id);
            if (symbol) select(symbol);
          }}
          renderItem={(item) => {
            const symbol = byID().get(item.id);
            if (!symbol) return <Text>{item.label}</Text>;
            return (
              <>
                <View class="min-w-0 flex-1 flex-row items-center gap-2" style={{ paddingStart: symbol.depth * 12 }}>
                  <Icon testID={rowID(symbol, "icon")} name={KIND_ICON[symbol.kind]} class="size-3.5 shrink-0 text-muted-foreground" />
                  <Text testID={rowID(symbol, "name")} class="min-w-0 shrink truncate text-surface-elevated-foreground">
                    {symbol.name}
                  </Text>
                </View>
                <Text testID={rowID(symbol, "line")} class="shrink-0 tabular-nums text-muted-foreground">
                  {String(symbol.line)}
                </Text>
              </>
            );
          }}
        />
        {panel() ? <Overlay anchor={panel()} onPressOutside={(event) => void pressedOutside(event)} class="pointer-events-none size-0" /> : null}
      </View>
    ) : null;
}
