import { computed, effect, keymap, signal, Text, View, windowSize } from "nsh";
import { Command } from "nsh/base";
import type { CommandRef } from "nsh/base";
import { Dialog, DialogContent } from "../dialog/dialog";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { FileContentMatchSummary } from "../file-content-match-summary";
import { t } from "../../lib/i18n";
import { TooltipContent, TooltipView } from "../tooltip";

export type FileContentMatch = {
  path: string;
  relativePath: string;
  line: number;
  column: number;
  text: string;
  ranges: [number, number][];
  cutStart: boolean;
};

export type SearchOptions = {
  directory: string;
  regex: boolean;
  includeHidden: boolean;
  respectGitignore: boolean;
  limit: number;
  signal: AbortSignal;
};

export type SearchOutcome =
  | { status: "ok"; matches: FileContentMatch[]; stopped: "limit" | "deadline" | null }
  | { status: "invalid-pattern"; message: string }
  | { status: "unavailable" };

type Answer = SearchOutcome | { status: "failed"; message: string };
type Results = Extract<Answer, { status: "ok" }>;

export type FileContentSearchPaletteProps = {
  visible: boolean;
  onOpenChange: (open: boolean) => void;
  directory: string;
  search?: (query: string, options: SearchOptions) => Promise<SearchOutcome>;
  open: (hit: FileContentMatch, scope: { directory: string; signal: AbortSignal }) => boolean | Promise<boolean>;
  mobile?: boolean;
  defaultQuery?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";

function key(hit: FileContentMatch) {
  return JSON.stringify([hit.path, hit.line, hit.column]);
}

function Toggle(props: { id: string; label: string; hint?: string; icon?: IconName; pressed: boolean; onPress: () => void }) {
  return (
    <TooltipView
      testID={props.id}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.pressed }}
      onPress={props.onPress}
      tooltip={<TooltipContent side="bottom" sideOffset={6}><Text>{props.hint ?? props.label}</Text></TooltipContent>}
      class={`size-6 shrink-0 items-center justify-center rounded-[5px] ${props.pressed ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground hover:text-foreground focus-visible:text-foreground"}`}
    >
      {props.icon ? <Icon name={props.icon} class="size-3.5" /> : <Text class={`font-mono font-medium ${MICRO}`}>.*</Text>}
    </TooltipView>
  );
}

function StatusNote(props: { text: string; error?: boolean }) {
  return <View accessibilityLiveRegion="polite" accessibilityLabel={props.text} class="px-4 py-2">
    <Text class={`${META} ${props.error ? "text-status-error" : "text-muted-foreground"}`}>{props.text}</Text>
  </View>;
}

function Note(props: { answer?: Answer; available: boolean }) {
  const answer = props.answer;
  if (!props.available || answer?.status === "unavailable") return <StatusNote text={t("sidebarFilesTree.contentSearch.unavailable")} />;
  if (answer?.status === "invalid-pattern") {
    const title = t("sidebarFilesTree.contentSearch.invalidPattern");
    return <View accessibilityLiveRegion="polite" accessibilityLabel={`${title} ${answer.message}`} class="gap-0.5 px-4 py-2">
      <Text class={`${META} text-status-error`}>{title}</Text>
      <Text class={`${MICRO} font-mono`} style={{ writingDirection: "ltr" }}>{answer.message}</Text>
    </View>;
  }
  if (answer?.status === "failed") return <StatusNote error text={t("sidebarFilesTree.contentSearch.failed", { message: answer.message })} />;
  if (answer?.status !== "ok" || answer.matches.length > 0) return null;
  return <StatusNote text={answer.stopped === "deadline" ? t("sidebarFilesTree.contentSearch.deadline") : t("sidebarFilesTree.contentSearch.empty")} />;
}

const STOPPED = "stopped";

function stoppedNote(answer: Answer | undefined): string | null {
  if (answer?.status !== "ok" || answer.matches.length === 0) return null;
  if (answer.stopped === "limit") return t("sidebarFilesTree.contentSearch.limit", { count: answer.matches.length });
  return answer.stopped === "deadline" ? t("sidebarFilesTree.contentSearch.deadline") : null;
}

export function FileContentSearchPalette(props: FileContentSearchPaletteProps) {
  const query = signal(props.defaultQuery ?? "");
  const regex = signal(false);
  const hidden = signal(false);
  const ignored = signal(false);
  const answer = signal<{ directory: string; query: string; value: Answer } | null>(null);
  const previous = signal<{ directory: string; value: Results } | null>(null);
  let command: CommandRef | undefined;
  let opening: AbortController | undefined;
  let settledQuery = props.defaultQuery ?? "";

  function reset() {
    settledQuery = "";
    query.set("");
    regex.set(false);
    hidden.set(false);
    ignored.set(false);
    answer.set(null);
    previous.set(null);
  }

  effect(() => {
    const directory = props.directory;
    const visible = props.visible;
    opening?.abort();
    opening = undefined;
    previous.set(null);
    if (!visible) reset();
    return () => { opening?.abort(); opening = undefined; };
  });

  const active = () => props.visible && !!props.search && !!props.directory && !!query().trim();
  const optionKey = () => JSON.stringify([query(), regex(), hidden(), ignored()]);
  const shownAnswer = () => {
    const current = answer();
    return active() && current?.directory === props.directory && current.query === optionKey() ? current.value : undefined;
  };
  const busy = () => active() && !shownAnswer();

  effect(() => {
    const search = props.search;
    const directory = props.directory;
    const input = query();
    const request = optionKey();
    const options = { directory, regex: regex(), includeHidden: hidden(), respectGitignore: !ignored(), limit: 200 };
    answer.set(null);
    if (!input.trim()) settledQuery = input;
    if (!active() || !search) return;
    const controller = new AbortController();
    function publish(value: Answer) {
      if (controller.signal.aborted || !props.visible || directory !== props.directory || request !== optionKey()) return;
      answer.set({ directory, query: request, value });
      if (value.status === "ok") previous.set({ directory, value });
    }
    const run = async () => {
      try {
        publish(await search(input, { ...options, signal: controller.signal }));
      } catch (error) {
        publish({ status: "failed", message: error instanceof Error ? error.message : String(error) });
      }
    };
    const timer = input === settledQuery ? undefined : setTimeout(() => {
      settledQuery = input;
      void run();
    }, 200);
    if (timer === undefined) void run();
    return () => { clearTimeout(timer); controller.abort(); };
  });

  const hits = computed(() => {
    const value = shownAnswer();
    const cached = previous();
    const matches = value?.status === "ok" ? value.matches : busy() && cached?.directory === props.directory ? cached.value.matches : [];
    return new Map(matches.map((hit) => [key(hit), hit]));
  });

  function close() {
    opening?.abort();
    reset();
    props.onOpenChange(false);
  }

  async function select(id: string) {
    const hit = hits().get(id);
    const directory = props.directory;
    if (!props.visible || !hit || !directory || opening) return;
    const controller = new AbortController();
    opening = controller;
    try {
      if (await props.open(hit, { directory, signal: controller.signal }) && !controller.signal.aborted && props.directory === directory && props.visible) close();
    } catch {
      return;
    } finally {
      if (opening === controller) opening = undefined;
    }
  }

  effect(() => {
    if (props.visible) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });

  const listHeight = () => Math.min(440, windowSize().height * 0.6);

  const toggle = (setting: typeof regex) => {
    setting.set(!setting());
    command?.focus();
  };

  const items = () => {
    const rows: { id: string; label: string; disabled?: boolean }[] = [...hits()]
      .map(([id, hit]) => ({ id, label: `${hit.relativePath}:${hit.line} ${hit.text}` }));
    const note = stoppedNote(shownAnswer());
    if (note) rows.push({ id: STOPPED, label: note, disabled: true });
    return rows;
  };

  return (
    <Dialog open={props.visible} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent testID="search-popup" accessibilityLabel={t("fileContentSearchPalette.title")} accessibilityDescription={t("fileContentSearchPalette.description")} showCloseButton={false} heldToTop
        initialFocus={() => command}
        class="max-w-[720px] gap-0 overflow-hidden p-0" layerStyle={{ paddingTop: windowSize().height * 0.12 }}>
        <Command
          ref={(ref) => { command = ref; }}
          filterable={false}
          autoFocus
          accessibilityLabel={t("fileContentSearchPalette.title")}
          searchAccessibilityLabel={t("sidebarFilesTree.search.contentsPlaceholder")}
          placeholder={t("sidebarFilesTree.search.contentsPlaceholder")}
          query={query()}
          onQueryChange={({ query: next }) => query.set(next)}
          onCancel={close}
          loading={busy()}
          items={items()}
          onSelect={({ id }) => void select(id)}
          class="w-full text-surface-elevated-foreground"
          searchBarClass="h-8 flex-row items-center gap-2 border-b border-border px-3"
          searchClass={`h-8 min-w-0 flex-1 bg-transparent placeholder:text-muted-foreground ${META}`}
          searchPrefix={busy() ? <View testID="search-leading" accessibilityLabel={t("sidebarFilesTree.state.searching")} accessibilityLiveRegion="polite"><Icon name="loader-4" class="animate-spin opacity-50 motion-reduce:animate-none" /></View> : <View testID="search-leading" class="opacity-50"><Icon name="search" /></View>}
          searchSuffix={<View class="flex-row items-center gap-0.5">
            <Toggle id="search-regex" label={t("sidebarFilesTree.search.regexTitle")} hint={regex() ? t("contextTooltips.files.searchPlainText") : undefined} pressed={regex()} onPress={() => toggle(regex)} />
            <Toggle id="search-hidden" label={t("fileContentSearchPalette.hiddenFiles")} icon="eye-off" pressed={hidden()} onPress={() => toggle(hidden)} />
            <Toggle id="search-ignored" label={t("fileContentSearchPalette.ignoredFiles")} icon="file-forbid" pressed={ignored()} onPress={() => toggle(ignored)} />
          </View>}
          listClass="pe-1.5"
          listStyle={{ height: listHeight() }}
          itemClass="group rounded-[9px] px-2 py-1.5 hover:bg-interactive-hover focus:bg-interactive-selection focus:text-interactive-selection-foreground disabled:bg-transparent"
          renderItem={({ id, label }) => {
            if (id === STOPPED) return <Text class={`px-2 py-0.5 ${META} text-muted-foreground`}>{label}</Text>;
            const hit = hits().get(id);
            return hit ? <View testID={`search-hit:${hit.relativePath}:${hit.line}:${hit.column}`} class="w-full"><FileContentMatchSummary match={hit} /></View> : null;
          }}
          footer={<>
            {props.mobile ? null : <View accessibilityElementsHidden class="flex-row items-center justify-end gap-4 border-t border-border px-3 py-1.5 text-muted-foreground">
              <Text class={MICRO}>{`↑↓ ${t("commandPalette.footer.navigate")}`}</Text><Text class={MICRO}>{`↵ ${t("commandPalette.footer.open")}`}</Text><Text class={MICRO}>{`esc ${t("commandPalette.footer.close")}`}</Text>
            </View>}
          </>}
        />
        {hits().size === 0 ? <View class="absolute top-8 start-0 end-0">
          <Note answer={shownAnswer()} available={!!props.search} />
        </View> : null}
      </DialogContent>
    </Dialog>
  );
}
