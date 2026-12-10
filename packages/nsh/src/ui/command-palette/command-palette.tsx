import { computed, effect, keymap, signal, Text, View, windowSize } from "nsh";
import { Command } from "../command";
import type { CommandListItem } from "../command";
import { Button } from "../button";
import { Dialog, DialogContent } from "../dialog/dialog";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { MatchHighlight } from "../match-highlight/match-highlight";
import { matchSegments } from "../match-highlight/match-highlight.states";

export type PaletteEntry = CommandListItem & {
  score: number;
  icon?: IconName;
  detail?: string;
  ranges?: readonly [number, number][];
  select: () => void;
};
type Group = "openFiles" | "commands" | "settings" | "sessions" | "archivedSessions" | "files" | "projects" | "messages" | "archivedMessages";
type ViewMode = "all" | "messages";
type Results = {
  groups: Partial<Record<Group, readonly PaletteEntry[]>>;
  status?: string;
  moreMessages?: () => void;
  moreArchivedMessages?: () => void;
  loadingMore?: boolean;
  loadingArchived?: boolean;
};
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  local: (query: string) => Results["groups"];
  search?: (query: string, mode: ViewMode, signal: AbortSignal) => Promise<Results>;
  directory: string;
  mobile?: boolean;
  labels: Record<Group | "title" | "placeholder" | "messagePlaceholder" | "empty" | "back" | "allMessages" | "loadMore" | "loading" | "error" | "navigate" | "open" | "close", string>;
};

function PaletteBody(props: Props) {
  const query = signal("");
  const mode = signal<ViewMode>("all");
  const remote = signal<Results>({ groups: {} });
  const loading = signal(false);
  const local = computed(() => props.local(query().trim()));
  const back = () => mode.set("all");
  effect(() => {
    const text = query().trim();
    const view = mode();
    const directory = props.directory;
    const search = props.search;
    remote.set({ groups: {} });
    loading.set(!!text && !!search);
    if (!text || !search) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const results = await search(text, view, controller.signal);
        if (!controller.signal.aborted && props.directory === directory) remote.set(results);
      } catch {
        if (!controller.signal.aborted) remote.set({ groups: {}, status: props.labels.error });
      } finally {
        if (!controller.signal.aborted) loading.set(false);
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  });
  effect(() => {
    const close = () => mode() === "messages" ? back() : props.onOpenChange(false);
    const remove = keymap.bind("escape", close, { forFocus: true, when: "always", overFocused: true });
    const removeBack = mode() === "messages" && !query()
      ? keymap.bind("backspace", back, { forFocus: true, when: "always", overFocused: true }) : undefined;
    return () => { remove(); removeBack?.(); };
  });
  const rows = computed(() => {
    const groups = { ...local(), ...remote().groups };
    const all: PaletteEntry[] = [];
    const add = (group: Group, limit: number) => {
      for (const entry of (groups[group] ?? []).slice(0, limit)) {
        all.push({ ...entry, group: props.labels[group], select: () => { props.onOpenChange(false); entry.select(); } });
      }
    };
    const extra = (id: string, group: Group, label: string, select: () => void, disabled = false) => {
      all.push({ id, group: props.labels[group], label, select, score: 0, disabled });
    };
    const results = remote();
    if (mode() === "messages") {
      add("messages", Infinity);
      if (results.moreMessages) extra("more-messages", "messages", props.labels.loadMore, results.moreMessages, results.loadingMore);
      add("archivedMessages", Infinity);
      if (results.moreArchivedMessages) extra("more-archived", "archivedMessages", props.labels.loadMore, results.moreArchivedMessages, results.loadingArchived);
      return all;
    }
    if (!query().trim()) {
      add("openFiles", 5); add("sessions", 5); add("commands", Infinity);
      return all;
    }
    const order: Group[] = ["commands", "settings", "sessions", "files", "projects"];
    const best = (group: Group) => Math.max(-Infinity, ...(groups[group]?.length ? groups[group] : group === "sessions" ? groups.archivedSessions : [])?.map(e => e.score) ?? []);
    for (const group of order.sort((a, b) => best(b) - best(a))) {
      add(group, group === "files" ? 10 : 7);
      if (group === "sessions") add("archivedSessions", 3);
    }
    add("messages", 3);
    if (groups.messages?.length || groups.archivedMessages?.length || results.moreMessages || results.moreArchivedMessages) {
      extra("all-messages", "messages", props.labels.allMessages, () => mode.set("messages"));
    }
    return all;
  });
  const entryMap = computed(() => new Map(rows().map(e => [e.id, e])));
  return (
    <DialogContent accessibilityLabel={props.labels.title} showCloseButton={false} heldToTop
      layerStyle={{ paddingTop: windowSize().height * 0.12 }}
      closeOnEscape={false} class="max-w-[720px] gap-0 overflow-hidden p-0">
      <View style={{ height: Math.min(440, windowSize().height * 0.6) + 32 }}>
        {mode() === "messages" ? <Button variant="ghost" size="xs" label={props.labels.back} onPress={back} /> : null}
        <Command items={rows()} shouldFilter={false} autoFocus loop query={query()} onQueryChange={query.set}
          testID="omni" accessibilityLabel={props.labels.title} onCancel={() => mode() === "messages" ? back() : props.onOpenChange(false)}
          empty={loading() ? props.labels.loading : remote().status ?? props.labels.empty}
          placeholder={mode() === "messages" ? props.labels.messagePlaceholder : props.labels.placeholder}
          onSelect={id => entryMap().get(id)?.select()} renderItem={item => {
            const entry = entryMap().get(item.id);
            if (!entry) return null;
            return <>
              {entry.icon ? <Icon name={entry.icon} class="size-4" /> : null}
              <Text class="shrink truncate"><MatchHighlight segments={matchSegments(entry.label, entry.ranges ?? [])} /></Text>
              {entry.detail ? <Text class="flex-1 truncate text-muted-foreground">{entry.detail}</Text> : null}
              {entry.shortcut ? <Text class="ms-auto text-muted-foreground">{entry.shortcut}</Text> : null}
            </>;
          }} />
      </View>
      {props.mobile ? null : <View accessibilityElementsHidden class="flex-row gap-4 border-t border-border px-3 py-1.5 text-[12px] leading-[17px] text-muted-foreground">
        <Text>{`↑↓ ${props.labels.navigate}`}</Text><Text>{`↵ ${props.labels.open}`}</Text><Text>{`esc ${props.labels.close}`}</Text>
      </View>}
    </DialogContent>
  );
}

export function CommandPalette(props: Props) {
  return <Dialog open={props.open} onOpenChange={props.onOpenChange}>{props.open ? <PaletteBody {...props} /> : null}</Dialog>;
}
