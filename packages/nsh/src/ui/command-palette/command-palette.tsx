import { computed, effect, keymap, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import { ArrowsMerge } from "../arrows-merge";
import { Command } from "../command";
import type { CommandListItem } from "../command";
import { Button } from "../button";
import { Dialog, DialogContent } from "../dialog/dialog";
import { FileTypeIcon } from "../file-type-icon";
import { GuestIcon, type GuestIconProps } from "../guest-rail-icon";
import { Icon } from "../icon";
import { McpIcon } from "../mcp-icon";
import type { IconName } from "../icon";
import { direction, getInlineStartSide } from "../../lib/i18n";
import { MatchHighlight } from "../match-highlight/match-highlight";
import { matchSegments } from "../match-highlight/match-highlight.states";

type Ranges = readonly (readonly [number, number])[];

export type PaletteEntry = CommandListItem & {
  score: number;
  icon?: IconName | "mcp" | "arrows-merge";
  guestIcon?: Pick<GuestIconProps, "icon" | "iconSrc">;
  filePath?: string;
  detail?: string;
  branch?: string;
  path?: string;
  pathRanges?: Ranges;
  fill?: boolean;
  muted?: boolean;
  ranges?: Ranges;
  render?: () => JSX.Element;
  select: () => void;
};

export type PaletteMessages = {
  more?: () => void;
  moreArchived?: () => void;
  loadingMore?: boolean;
  loadingArchived?: boolean;
  canShowAll: boolean;
  status?: string | null;
  viewStatus?: string | null;
};

const LRM = "\u200E";
const GROUP_CLASS = "pt-2";
const LIST_CLASS = "-mt-1 pl-2 pr-[14px]";
const GROUP_HEADING_CLASS = "px-2 pt-2 pb-1 text-[11px] leading-[16px] font-medium text-muted-foreground";
type Group = "openFiles" | "commands" | "settings" | "sessions" | "archivedSessions" | "files" | "projects" | "messages" | "archivedMessages";
export type ViewMode = "all" | "messages";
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
  messages?: () => PaletteMessages | undefined;
  onQueryChange?: (query: string) => void;
  onModeChange?: (mode: ViewMode) => void;
  directory: string;
  mobile?: boolean;
  toggleKeys?: readonly string[];
  labels: Record<Group | "title" | "placeholder" | "messagePlaceholder" | "empty" | "back" | "allMessages" | "loadMore" | "loading" | "searchingFiles" | "error" | "navigate" | "open" | "close", string>;
};

function PaletteBody(props: Props) {
  const query = signal("");
  const mode = signal<ViewMode>("all");
  const remote = signal<Results>({ groups: {} });
  const loading = signal(false);
  const local = computed(() => props.local(query().trim()));
  const back = () => mode.set("all");
  effect(() => props.onQueryChange?.(query().trim()));
  effect(() => props.onModeChange?.(mode()));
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
    const add = (group: Group, limit: number, heading: Group | null = group) => {
      for (const entry of (groups[group] ?? []).slice(0, limit)) {
        all.push({ ...entry, group: heading ? props.labels[heading] : undefined, select: () => { props.onOpenChange(false); entry.select(); } });
      }
    };
    const extra = (id: string, group: Group | null, icon: IconName, label: string, select: () => void, disabled = false) => {
      all.push({ id, group: group ? props.labels[group] : undefined, icon, label, select, score: 0, disabled, muted: true });
    };
    const note = (id: string, label: string, group?: Group) => {
      all.push({ id, group: group ? props.labels[group] : undefined, label, select: () => undefined, score: 0, disabled: true, muted: true });
    };
    const results = remote();
    const info = props.messages?.();
    const more = info ? info.more : results.moreMessages;
    const moreArchived = info ? info.moreArchived : results.moreArchivedMessages;
    if (mode() === "messages") {
      add("messages", Infinity, null);
      if (more) extra("more-messages", null, "more", props.labels.loadMore, more, info ? info.loadingMore : results.loadingMore);
      add("archivedMessages", Infinity);
      if (moreArchived) extra("more-archived", "archivedMessages", "more", props.labels.loadMore, moreArchived, info ? info.loadingArchived : results.loadingArchived);
      if (info?.viewStatus) note("message-status", info.viewStatus);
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
    const messageCount = (groups.messages?.length ?? 0) + (groups.archivedMessages?.length ?? 0);
    const canShowAll = info ? info.canShowAll : messageCount > 0 || Boolean(more) || Boolean(moreArchived);
    if (messageCount > 0 || canShowAll || info?.status) {
      add("messages", Infinity);
      add("archivedMessages", Infinity, "messages");
      if (canShowAll) extra("all-messages", "messages", "search", props.labels.allMessages, () => mode.set("messages"));
      if (info?.status) note("message-status", info.status, "messages");
    }
    if (loading()) note("searching-files", props.labels.searchingFiles);
    return all;
  });
  const entryMap = computed(() => new Map(rows().map(e => [e.id, e])));
  return (
    <DialogContent accessibilityLabel={props.labels.title} showCloseButton={false} heldToTop
      layerStyle={{ paddingTop: windowSize().height * 0.12 }}
      closeOnEscape={false} class="max-w-[720px] gap-0 overflow-hidden p-0">
      <View style={{ height: Math.min(440, windowSize().height * 0.6) + 32 }}>
        <Command items={rows()} shouldFilter={false} autoFocus loop leavesKeys={props.toggleKeys} query={query()} onQueryChange={query.set}
          testID="omni" accessibilityLabel={props.labels.title} onCancel={() => mode() === "messages" ? back() : props.onOpenChange(false)}
          groupClass={GROUP_CLASS} groupHeadingClass={GROUP_HEADING_CLASS} listClass={mode() === "messages" ? "mt-[37px] pr-1.5" : LIST_CLASS} separatorClass="hidden"
          empty={loading() ? props.labels.loading : remote().status ?? props.labels.empty}
          emptyClass="mt-1"
          placeholder={mode() === "messages" ? props.labels.messagePlaceholder : props.labels.placeholder}
          onSelect={id => entryMap().get(id)?.select()} renderItem={item => {
            const entry = entryMap().get(item.id);
            if (!entry) return null;
            return entry.render ? entry.render() : <PaletteRow entry={entry} />;
          }} />
        {mode() === "messages" ? (
          <View class="absolute top-8 inset-x-0 h-[37px] flex-row items-center border-b border-border px-2.5">
            <Button variant="ghost" size="xs" accessibilityLabel={props.labels.back} onPress={back}>
              <Icon name="arrow-left" class="size-4" />
              <Text>{props.labels.back}</Text>
            </Button>
          </View>
        ) : null}
      </View>
      {props.mobile ? null : <View accessibilityElementsHidden class="flex-row gap-4 border-t border-border px-3 py-1.5 text-[12px] leading-[17px] text-muted-foreground">
        <Text>{`↑↓ ${props.labels.navigate}`}</Text><Text>{`↵ ${props.labels.open}`}</Text><Text>{`esc ${props.labels.close}`}</Text>
      </View>}
    </DialogContent>
  );
}

function EntryIcon(props: { icon: PaletteEntry["icon"] }) {
  return () => {
    const icon = props.icon;
    if (icon === "mcp") return <McpIcon class="me-2 shrink-0 text-muted-foreground" />;
    if (icon === "arrows-merge") return <ArrowsMerge class="me-2 size-4 shrink-0 text-muted-foreground" />;
    return icon ? <Icon name={icon} class="me-2 size-4 shrink-0 text-muted-foreground" /> : null;
  };
}

function PaletteRowIcon(props: { entry: PaletteEntry }) {
  const file = props.entry.filePath;
  const guest = props.entry.guestIcon;
  if (file) return <FileTypeIcon filePath={file} class="me-2 size-4 shrink-0" />;
  if (guest) return <GuestIcon {...guest} resolvedSrc={guest.iconSrc} class="me-2 size-4 shrink-0" />;
  return <EntryIcon icon={props.entry.icon} />;
}

function PaletteRow(props: { entry: PaletteEntry }) {
  const entry = () => props.entry;
  const labelClass = () => entry().fill ? "min-w-0 flex-1 truncate" : entry().path ? "shrink-0 truncate" : "shrink truncate";
  return (
    <>
      {() => <PaletteRowIcon entry={entry()} />}
      <Text class={`${labelClass()} ${entry().muted ? "text-muted-foreground" : ""}`} style={entry().fill ? { writingDirection: "auto", textAlign: "start" } : undefined}>
        <MatchHighlight segments={matchSegments(entry().label, entry().ranges ?? [])} />
      </Text>
      {entry().path ? (
        <Text class="min-w-0 flex-1 truncate text-muted-foreground" style={{ direction: "rtl", textAlign: getInlineStartSide(direction()) }}>
          {LRM}<MatchHighlight segments={matchSegments(entry().path ?? "", entry().pathRanges ?? [])} />{LRM}
        </Text>
      ) : null}
      {entry().detail ? <Text class="max-w-[180px] shrink-0 truncate text-muted-foreground" style={{ writingDirection: "auto" }}>{entry().detail}</Text> : null}
      {entry().branch ? (
        <View class="max-w-[160px] shrink-0 flex-row items-center gap-1">
          <Icon name="git-branch" class="h-3 w-3 shrink-0 text-muted-foreground" />
          <Text class="truncate text-muted-foreground" style={{ writingDirection: "ltr" }}>{entry().branch}</Text>
        </View>
      ) : null}
      {entry().shortcut ? <Text class="ms-auto shrink-0 whitespace-nowrap text-muted-foreground">{entry().shortcut}</Text> : null}
    </>
  );
}

export function CommandPalette(props: Props) {
  const open = computed(() => props.open);
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {() => (open() ? untracked(() => <PaletteBody {...props} />) : null)}
    </Dialog>
  );
}
