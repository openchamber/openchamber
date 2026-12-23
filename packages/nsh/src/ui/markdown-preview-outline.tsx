import { cleanup, computed, effect, keymap, signal, Text, View, windowSize } from "nsh";
import type { CommandRef } from "nsh/base";

import { Command } from "./command";
import type { CommandListItem } from "./command";
import { t } from "../lib/i18n";

export type PreviewHeading = {
  level: number;
  text: string;
};

export type MarkdownPreviewOutlineProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  headings?: readonly PreviewHeading[];
  onSelectHeading?: (heading: PreviewHeading, index: number) => void;
  onFocusContainer?: () => void;
  subscribeOutsidePointerDown?: (dismiss: () => void) => () => void;
  class?: string;
  testID?: string;
};

export function MarkdownPreviewOutline(props: MarkdownPreviewOutlineProps) {
  const open = computed(() => props.open);
  return () => open() ? (
    <OpenOutline
      testID={props.testID}
      class={props.class}
      headings={props.headings}
      onOpenChange={props.onOpenChange}
      onSelectHeading={props.onSelectHeading}
      onFocusContainer={props.onFocusContainer}
      subscribeOutsidePointerDown={props.subscribeOutsidePointerDown}
    />
  ) : null;
}

function OpenOutline(props: Omit<MarkdownPreviewOutlineProps, "open">) {
  const query = signal("");
  const headings = () => props.headings ?? [];
  let command: CommandRef | undefined;
  let highlighted: string | null = null;
  let bindings: (() => void)[] = [];

  effect(() => props.subscribeOutsidePointerDown?.(() => props.onOpenChange(false)));
  const releaseKeys = () => { bindings.splice(0).forEach((release) => release()); };
  cleanup(releaseKeys);

  const close = () => {
    props.onOpenChange(false);
    props.onFocusContainer?.();
  };

  const select = (index: number) => {
    const heading = headings()[index];
    if (!heading) return;
    props.onSelectHeading?.(heading, index);
    close();
  };

  const shallowest = () => headings().reduce((lowest, heading) => Math.min(lowest, heading.level), 6);

  const items = (): CommandListItem[] => {
    const search = query().trim().toLowerCase();
    return headings()
      .map((heading, index) => ({ id: String(index), label: heading.text }))
      .filter((item) => !search || item.label.split("\u0000", 1)[0].toLowerCase().includes(search));
  };

  const bindKeys = () => {
    if (bindings.length) return;
    const options = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
    const move = (offset: number) => {
      const rows = items();
      const index = rows.findIndex(({ id }) => id === highlighted);
      const next = index === -1
        ? rows[offset > 0 ? 0 : rows.length - 1]
        : rows[(index + offset + rows.length) % rows.length];
      if (next) command?.highlight(next.id);
    };
    for (const key of ["ctrl+n", "ctrl+j", "alt+down"]) {
      bindings.push(keymap.bind(key, () => move(1), options));
    }
    for (const key of ["ctrl+p", "ctrl+k", "alt+up"]) {
      bindings.push(keymap.bind(key, () => move(-1), options));
    }
    bindings.push(
      keymap.bind("cmd+down", () => {
        const last = items().at(-1);
        if (last) command?.highlight(last.id);
      }, options),
      keymap.bind("cmd+up", () => {
        const first = items()[0];
        if (first) command?.highlight(first.id);
      }, options),
    );
  };

  return (
    <View class="absolute start-3 end-3 top-3 z-40 items-start" style={{ pointerEvents: "box-none" }}>
      <View
        testID={props.testID}
        class={`w-full max-w-[448px] overflow-hidden rounded-xl border border-interactive-border bg-surface-elevated shadow-lg ${props.class ?? ""}`}
        onFocusIn={bindKeys}
        onFocusOut={releaseKeys}
      >
        <Command
          ref={(ref) => { command = ref; }}
          testID={props.testID ? `${props.testID}-command` : undefined}
          fitContent
          loop
          autoFocus
          shouldFilter={false}
          items={items()}
          query={query()}
          onQueryChange={(next) => query.set(next)}
          onHighlightChange={(id) => { highlighted = id; }}
          placeholder={t("filesView.preview.outline.placeholder")}
          accessibilityLabel={t("filesView.preview.outline.placeholder")}
          empty={headings().length === 0 ? t("filesView.preview.outline.noHeadings") : t("filesView.preview.outline.noMatches")}
          emptyClass="px-3 py-4 text-start text-[12.5px] leading-[18px] text-muted-foreground"
          itemClass={() => "py-1"}
          listClass={`pl-0 pr-1.5 pb-0 max-h-[${Math.max(0, Math.min(320, windowSize().height - 256))}px]`}
          onCancel={close}
          onSelect={(id) => select(Number(id))}
          renderItem={(item) => {
            const heading = headings()[Number(item.id)];
            const depth = heading ? heading.level - shallowest() : 0;
            return (
              <View
                testID={props.testID ? `${props.testID}-command-${item.id}-text` : undefined}
                class="min-w-0 flex-1"
                style={{ paddingStart: depth * 12 }}
              >
                <Text class="min-w-0 truncate text-foreground">{item.label}</Text>
              </View>
            );
          }}
        />
      </View>
    </View>
  );
}
