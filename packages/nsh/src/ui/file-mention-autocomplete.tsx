import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import type { JSX, ScrollRef, ViewRef, ViewStyle } from "nsh";
import { isFileMissingError } from "@/lib/api/files-errors";
import { resolveGuestIconName } from "@/lib/guests/icon";
import type { GuestMention } from "@/lib/guests/mentions";
import type { ProjectFileSearchHit } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { matchesRankQuery, rankByQuery } from "@/lib/search/fuzzySearch";
import { useGuestsStore } from "@/lib/guests/store";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import {
  filterStaleRecentFiles,
  mentionListState,
  mentionSearchKey,
  mentionServerQuery,
  rankFileMentionResults,
} from "@/components/chat/fileMentionResults";
import type { FileMentionHit } from "@/components/chat/fileMentionResults";

import { AutocompleteLoadingRow, AutocompleteRowDetail, autocompleteRowText } from "./autocomplete-row-parts";
import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { animateHeightOn } from "./size-morph";
import { t } from "../lib/i18n";

const AGENTS_SHOWN_WITHOUT_QUERY = 6;
const DEBOUNCE_MS = 180;

type FileInfo = ProjectFileSearchHit;

export type FileMentionAgent = {
  name: string;
  displayName: string;
  description?: string;
  mode?: string | null;
};

export type FileMentionProjectTabs = {
  selectedPath: string | null;
  openPaths: readonly string[];
};

export type FileMentionSearchOptions = {
  includeHidden?: boolean;
  respectGitignore?: boolean;
  type?: "file" | "directory";
  signal?: AbortSignal;
};

type MentionRows = {
  key: string | null;
  agents: FileMentionAgent[];
  moreAgents: boolean;
  recentFiles: FileInfo[];
  results: FileMentionHit[];
  sessions: readonly Session[];
  extensions: readonly GuestMention[];
};

export interface FileMentionHandle {
  handleKeyDown: (key: string) => void;
}

export type FileMentionAutocompleteProps = {
  searchQuery: string;
  onFileSelect: (file: FileInfo) => void;
  onAgentSelect?: (agentName: string) => void;
  onSessionSelect?: (session: Session) => void;
  onExtensionMentionSelect?: (mention: GuestMention) => void;
  currentSessionId?: string | null;
  onClose: () => void;
  style?: ViewStyle;
  ref?: (handle: FileMentionHandle) => void;
  directory?: string;
  subagents?: readonly FileMentionAgent[];
  projectTabs?: FileMentionProjectTabs | null;
  onStaleRecentPath?: (projectRoot: string, filePath: string) => void;
  statFile?: (filePath: string, options: { directory: string }) => Promise<{ isFile: boolean } | null>;
  searchFiles?: (directory: string, query: string, limit: number, options: FileMentionSearchOptions) => Promise<FileInfo[]>;
  invalidateDirectory?: (directory: string) => void;
  showHidden?: boolean;
  showGitignored?: boolean;
  sessions?: readonly Session[];
  extensionMentions?: readonly GuestMention[];
  guestIconSrc?: (guestId: string, icon: string) => string | undefined;
  displayPath?: (relativePath: string) => string;
  mobileMaxHeight?: number;
  testID?: string;
};

const EMPTY_AGENTS: readonly FileMentionAgent[] = [];
const EMPTY_SESSIONS: readonly Session[] = [];
const EMPTY_MENTIONS: readonly GuestMention[] = [];

const mentionRowIds = ({ agents, recentFiles, results, sessions, extensions }: MentionRows): string[] => [
  ...agents.map((agent) => `agent:${agent.name}`),
  ...recentFiles.map((file) => `file:${file.path}`),
  ...results.map((file) => `file:${file.path}`),
  ...sessions.map((session) => `session:${session.id}`),
  ...extensions.map((mention) => `extension:${mention.guestId}:${mention.id}`),
];

const ROW = "flex-row items-center gap-2 px-2 py-1.5 rounded-lg";
const SEPARATOR = "my-1 border-t border-edge";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function FileIcon(props: { file: FileInfo }) {
  return () => {
    switch (props.file.extension?.toLowerCase()) {
      case "ts":
      case "tsx":
      case "js":
      case "jsx":
        return <Icon name="code" class="h-3.5 w-3.5 text-status-info" />;
      case "json":
        return <Icon name="code" class="h-3.5 w-3.5 text-status-warning" />;
      case "md":
      case "mdx":
        return <Icon name="file" class="h-3.5 w-3.5 text-muted-foreground" />;
      case "png":
      case "jpg":
      case "jpeg":
      case "gif":
      case "svg":
        return <Icon name="file-image" class="h-3.5 w-3.5 text-status-success" />;
      default:
        return <Icon name="file-pdf" class="h-3.5 w-3.5 text-muted-foreground" />;
    }
  };
}

function ExtensionMentionIcon(props: { guestId: string; iconSrc?: (guestId: string, icon: string) => string | undefined }) {
  const icon = () => useGuestsStore((state) => state.guests.find((guest) => guest.id === props.guestId)?.icon) ?? "";
  return () => (
    <GuestIcon icon={resolveGuestIconName(icon())} iconSrc={props.iconSrc?.(props.guestId, icon())} class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
  );
}

const MARQUEE_FADE = 24;
const MARQUEE_SPEED = 110;
const MARQUEE_SLACK = 8;

function PathLabel(props: { relativePath: string; displayPath: string; selected: boolean; testID?: string }) {
  const labelWidth = signal(0);
  const fullWidth = signal(0);
  const moving = signal(false);
  const overflow = () => Math.max(0, fullWidth() - labelWidth());
  const marquee = () => props.selected && overflow() > MARQUEE_SLACK;
  effect(() => {
    if (!marquee()) {
      moving.set(false);
      return;
    }
    const timer = setTimeout(() => moving.set(true), 0);
    return () => clearTimeout(timer);
  });
  const mask = () => {
    const width = labelWidth();
    if (width <= MARQUEE_FADE) return undefined;
    return `linear-gradient(to right, #000 ${(((width - MARQUEE_FADE) / width) * 100).toFixed(2)}%, transparent 100%)`;
  };
  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.relativePath}
      class="relative min-w-0 flex-1 overflow-hidden"
      style={{ direction: "ltr", maskImage: mask() }}
      onLayout={(event) => labelWidth.set(event.bounds.size.width)}
    >
      <Text
        accessibilityElementsHidden
        class="pointer-events-none absolute start-0 top-0 whitespace-nowrap opacity-0"
        onLayout={(event) => fullWidth.set(event.bounds.size.width)}
      >
        {props.relativePath}
      </Text>
      {marquee() ? (
        <Text
          class="self-start whitespace-nowrap"
          style={{
            transform: moving() ? `translateX(${-overflow()}px)` : "translateX(0px)",
            transitionProperty: "transform",
            transitionDuration: `${Math.max(0.6, overflow() / MARQUEE_SPEED)}s`,
            transitionDelay: "200ms",
            transitionTimingFunction: "linear",
          }}
        >
          {props.relativePath}
        </Text>
      ) : (
        <Text class="truncate">{props.displayPath}</Text>
      )}
    </View>
  );
}

export function FileMentionAutocomplete(props: FileMentionAutocompleteProps) {
  const directory = () => props.directory ?? "";
  const activeProjectPath = () =>
    useProjectsStore((state) => state.projects.find((project) => project.id === state.activeProjectId)?.path ?? null);
  const projectRoot = () => {
    const candidate = activeProjectPath() || directory();
    return candidate ? candidate.replace(/\\/g, "/").replace(/\/+$/, "") : null;
  };
  const isMobile = () => useUIStore((state) => state.isMobile);
  const options = () => ({ includeHidden: props.showHidden === true, respectGitignore: props.showGitignored !== true });

  const debouncedQuery = signal(untracked(() => props.searchQuery));
  effect(() => {
    const query = props.searchQuery;
    const timer = setTimeout(() => debouncedQuery.set(query), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  const staleRecentPaths = signal<ReadonlySet<string>>(new Set());
  const verifiedPaths = new Set<string>();
  effect(() => {
    projectRoot();
    staleRecentPaths.set(new Set());
    verifiedPaths.clear();
  });
  effect(() => {
    const current = directory();
    if (current) untracked(() => props.invalidateDirectory?.(current));
  });

  const search = signal<{ key: string; files: FileInfo[]; directories: FileInfo[] } | null>(null);
  const sessionsOnly = () => (props.searchQuery ?? "").includes(" ");
  const normalizedQuery = () => (props.searchQuery ?? "").trim();
  const subagents = () => props.subagents ?? EMPTY_AGENTS;
  const agents = () =>
    sessionsOnly() ? [] : rankByQuery([...subagents()], props.searchQuery ?? "", (agent) => [agent.name, agent.displayName, agent.description]);
  const wantedSearchKey = () => mentionSearchKey(directory(), props.searchQuery ?? "", options());
  const debouncedSearchKey = () => mentionSearchKey(directory(), debouncedQuery() ?? "", options());
  const searchPending = () => wantedSearchKey() !== null && search()?.key !== wantedSearchKey();

  const recentFiles = (): FileInfo[] => {
    const root = projectRoot();
    const tabs = props.projectTabs;
    if (sessionsOnly() || !root || !tabs) return [];
    const ordered = [tabs.selectedPath, ...tabs.openPaths.slice().reverse()].filter(
      (value): value is string => value !== null && value.length > 0,
    );
    const seen = new Set<string>();
    return ordered
      .filter((filePath) => {
        if (seen.has(filePath)) return false;
        seen.add(filePath);
        const relative = filePath.startsWith(`${root}/`) ? filePath.slice(root.length + 1) : filePath;
        return matchesRankQuery([relative], normalizedQuery());
      })
      .slice(0, 6)
      .map((filePath) => {
        const normalizedPath = filePath.replace(/\\/g, "/");
        const name = normalizedPath.split("/").filter(Boolean).pop() || normalizedPath;
        const relativePath = normalizedPath.startsWith(`${root}/`) ? normalizedPath.slice(root.length + 1) : normalizedPath;
        return { name, path: normalizedPath, relativePath, extension: name.includes(".") ? name.split(".").pop()?.toLowerCase() : undefined };
      });
  };

  const markStale = (root: string, filePath: string) => {
    const previous = staleRecentPaths();
    if (!previous.has(filePath)) staleRecentPaths.set(new Set(previous).add(filePath));
    props.onStaleRecentPath?.(root, filePath);
  };

  effect(() => {
    const root = projectRoot();
    const stat = props.statFile;
    const candidates = recentFiles().map((file) => file.path);
    if (!root || !stat || candidates.length === 0) return;
    const unverified = candidates.filter((filePath) => !verifiedPaths.has(filePath));
    if (unverified.length === 0) return;
    let cancelled = false;
    for (const filePath of unverified) {
      stat(filePath, { directory: root }).then(
        (result) => {
          if (cancelled) return;
          verifiedPaths.add(filePath);
          if (result && !result.isFile) markStale(root, filePath);
        },
        (error: Error) => {
          if (cancelled) return;
          verifiedPaths.add(filePath);
          if (isFileMissingError(error)) markStale(root, filePath);
        },
      );
    }
    return () => {
      cancelled = true;
    };
  });

  const visibleAgents = () => (normalizedQuery().length > 0 ? agents() : agents().slice(0, AGENTS_SHOWN_WITHOUT_QUERY));
  const visibleSessions = () => (props.onSessionSelect !== undefined ? props.sessions ?? EMPTY_SESSIONS : EMPTY_SESSIONS);
  const visibleRecentFiles = () => filterStaleRecentFiles(recentFiles(), staleRecentPaths());
  const settledSearch = () => {
    const current = search();
    const wanted = wantedSearchKey();
    return wanted !== null && current?.key === wanted ? current : null;
  };
  const visibleResults = () => {
    const settled = settledSearch();
    if (!settled) return [];
    const recentSet = new Set(visibleRecentFiles().map((file) => file.path));
    const files = settled.files.filter((hit) => !recentSet.has(hit.path));
    return rankFileMentionResults(files, settled.directories, normalizedQuery(), 20);
  };
  const extensionRows = () => (props.onExtensionMentionSelect !== undefined ? props.extensionMentions ?? EMPTY_MENTIONS : EMPTY_MENTIONS);

  const liveView = (): MentionRows => {
    const shownAgents = visibleAgents();
    return {
      key: settledSearch()?.key ?? null,
      agents: shownAgents,
      moreAgents: shownAgents.length < agents().length,
      recentFiles: visibleRecentFiles(),
      results: visibleResults(),
      sessions: visibleSessions(),
      extensions: extensionRows(),
    };
  };
  const heldView = signal<MentionRows | null>(null);
  const view = (): MentionRows => {
    if (searchPending()) return heldView() ?? liveView();
    return liveView();
  };
  effect(() => {
    if (!searchPending()) heldView.set(liveView());
  });
  const rowCount = (rows: MentionRows) => rows.agents.length + rows.recentFiles.length + rows.results.length + rows.sessions.length + rows.extensions.length;
  const listState = () => mentionListState(rowCount(view()), searchPending());

  effect(() => {
    const key = debouncedSearchKey();
    if (key === null) return;
    const query = untracked(() => debouncedQuery() ?? "");
    const current = untracked(directory);
    const searchOptions = untracked(options);
    const find = props.searchFiles ?? (() => Promise.resolve<FileInfo[]>([]));
    let cancelled = false;
    let answered = false;
    const serverQuery = mentionServerQuery(query);
    const directorySearch = find(current, serverQuery, 20, { ...searchOptions, type: "directory" }).catch((): FileInfo[] => []);
    void Promise.all([find(current, serverQuery, 80, { type: "file" }).catch((): FileInfo[] => []), directorySearch]).then(
      ([files, directories]) => {
        if (!cancelled && !answered && files.length + directories.length > 0) search.set({ key, files, directories });
      },
    );
    const walk = new AbortController();
    void Promise.all([
      find(current, serverQuery, 80, { ...searchOptions, type: "file", signal: walk.signal }).catch((): FileInfo[] => []),
      directorySearch,
    ]).then(([files, directories]) => {
      answered = true;
      if (!cancelled) search.set({ key, files, directories });
    });
    return () => {
      cancelled = true;
      walk.abort();
    };
  });

  const selectedIndex = signal(0);
  let previousView: MentionRows | null = null;
  effect(() => {
    const next = view();
    const previous = previousView;
    previousView = next;
    const selectedId =
      previous && next.key !== null && previous.key === next.key ? mentionRowIds(previous)[untracked(selectedIndex)] : undefined;
    selectedIndex.set(selectedId === undefined ? 0 : Math.max(mentionRowIds(next).indexOf(selectedId), 0));
  });

  let popup: ViewRef | undefined;
  animateHeightOn(() => `${rowCount(view())} ${view().moreAgents} ${listState()}`, () => popup);

  const rowRefs: (ViewRef | undefined)[] = [];
  const reveal = (index: number) => rowRefs[index]?.reveal({ vertical: "nearest", animated: false });

  const pickAgent = (agentName: string) => props.onAgentSelect?.(agentName);

  const handle: FileMentionHandle = {
    handleKeyDown: (key) => {
      if (key === "Escape") {
        props.onClose();
        return;
      }
      const rows = untracked(view);
      const total = rowCount(rows);
      if (total === 0) return;
      if (key === "ArrowDown") {
        const next = (selectedIndex() + 1) % total;
        selectedIndex.set(next);
        reveal(next);
        return;
      }
      if (key === "ArrowUp") {
        const next = (selectedIndex() - 1 + total) % total;
        selectedIndex.set(next);
        reveal(next);
        return;
      }
      if (key !== "Enter" && key !== "Tab") return;
      const safeIndex = ((selectedIndex() % total) + total) % total;
      if (safeIndex < rows.agents.length) {
        const agent = rows.agents[safeIndex];
        if (agent) pickAgent(agent.name);
        return;
      }
      const recentIndex = safeIndex - rows.agents.length;
      const fileCount = rows.recentFiles.length + rows.results.length;
      if (recentIndex >= fileCount + rows.sessions.length) {
        const mention = rows.extensions[recentIndex - fileCount - rows.sessions.length];
        if (mention) props.onExtensionMentionSelect?.(mention);
        return;
      }
      if (recentIndex >= fileCount) {
        const session = rows.sessions[recentIndex - fileCount];
        if (session) props.onSessionSelect?.(session);
        return;
      }
      const file = recentIndex < rows.recentFiles.length ? rows.recentFiles[recentIndex] : rows.results[recentIndex - rows.recentFiles.length];
      if (file) props.onFileSelect(file);
    },
  };
  effect(() => {
    const ref = props.ref;
    untracked(() => ref?.(handle));
  });
  cleanup(() => rowRefs.splice(0));

  const row = (index: number, onPress: () => void, children: JSX.Element) => (
    <View
      testID={part(props.testID, `row-${index}`)}
      ref={(ref) => {
        rowRefs[index] = ref;
      }}
      role="button"
      focusable={false}
      onPress={onPress}
      onMouseMove={() => {
        if (selectedIndex() !== index) selectedIndex.set(index);
      }}
      class={cx(ROW, autocompleteRowText(isMobile()), selectedIndex() === index && "bg-interactive-selection")}
    >
      {children}
    </View>
  );

  const fileRow = (file: FileInfo | FileMentionHit, rowIndex: number, icon: JSX.Element) => {
    const relativePath = file.relativePath || file.name;
    return row(
      rowIndex,
      () => props.onFileSelect(file),
      <>
        {icon}
        <PathLabel
          testID={part(props.testID, `row-${rowIndex}-label`)}
          relativePath={relativePath}
          displayPath={props.displayPath?.(relativePath) ?? relativePath}
          selected={selectedIndex() === rowIndex}
        />
      </>,
    );
  };

  const rows = () => {
    const rowsView = view();
    const agentCount = rowsView.agents.length;
    const recentCount = rowsView.recentFiles.length;
    const resultCount = rowsView.results.length;
    const sessionCount = rowsView.sessions.length;
    return (
      <View
        testID={part(props.testID, "list")}
        accessibilityState={{ busy: searchPending() }}
        class={cx("transition-opacity duration-150", searchPending() && "opacity-60 delay-150")}
      >
        {rowsView.agents.map((agent, index) => (
          row(
            index,
            () => pickAgent(agent.name),
            <>
              <Text class="max-w-[60%] shrink-0 truncate font-semibold">{`@${agent.name}`}</Text>
              <AutocompleteRowDetail description={agent.description} />
            </>,
          )
        ))}
        {rowsView.moreAgents ? (
          <Text testID={part(props.testID, "more-agents")} class="px-2 py-1 text-[12.5px] leading-[18px] text-muted-foreground">
            {t("chat.fileMentionAutocomplete.searchMoreAgents")}
          </Text>
        ) : null}
        {agentCount > 0 && (recentCount > 0 || resultCount > 0 || sessionCount > 0) ? <View class={SEPARATOR} /> : null}
        {rowsView.recentFiles.map((file, index) => fileRow(file, agentCount + index, <FileIcon file={file} />))}
        {recentCount > 0 && resultCount > 0 ? <View class={SEPARATOR} /> : null}
        {rowsView.results.map((file, index) =>
          fileRow(
            file,
            agentCount + recentCount + index,
            file.kind === "directory" ? <Icon name="folder-3-fill" class="h-3.5 w-3.5 text-primary/60" /> : <FileIcon file={file} />,
          ),
        )}
        {sessionCount > 0 && (recentCount > 0 || resultCount > 0) ? <View class={SEPARATOR} /> : null}
        {rowsView.sessions.map((session, index) => {
          const sessionDirectory = resolveGlobalSessionDirectory(session);
          const project = sessionDirectory ? sessionDirectory.split("/").filter(Boolean).pop() : null;
          const detail = [project, session.time.archived ? t("chat.fileMentionAutocomplete.sessionArchived") : null].filter(Boolean).join(" · ");
          const rowIndex = agentCount + recentCount + resultCount + index;
          return row(
            rowIndex,
            () => props.onSessionSelect?.(session),
            <>
              <Icon name="chat-3" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <Text class="max-w-[60%] shrink-0 truncate font-medium">{session.title}</Text>
              <AutocompleteRowDetail description={detail} />
            </>,
          );
        })}
        {rowsView.extensions.length > 0 && (agentCount > 0 || recentCount > 0 || resultCount > 0 || sessionCount > 0) ? (
          <View class={SEPARATOR} />
        ) : null}
        {rowsView.extensions.map((mention, index) => {
          const rowIndex = agentCount + recentCount + resultCount + sessionCount + index;
          return row(
            rowIndex,
            () => props.onExtensionMentionSelect?.(mention),
            <>
              <ExtensionMentionIcon guestId={mention.guestId} iconSrc={props.guestIconSrc} />
              <Text class="max-w-[60%] shrink-0 truncate font-medium">{mention.title}</Text>
              <AutocompleteRowDetail description={mention.subtitle ?? mention.label} />
            </>,
          );
        })}
      </View>
    );
  };

  const containerStyle = (): ViewStyle => {
    const style: ViewStyle = { ...props.style };
    if (props.mobileMaxHeight !== undefined) style.maxHeight = props.mobileMaxHeight;
    return style;
  };

  return (
    <View
      ref={(ref) => { popup = ref; }}
      testID={props.testID}
      class={`absolute bottom-full ${props.style?.left === undefined ? "start-0" : ""} z-[100] mb-2 max-h-64 w-full min-w-0 max-w-[560px] flex-col rounded-xl bg-oc-glass-popover text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}
      style={containerStyle()}
    >
      {listState() === "empty" ? (
        <View class="shrink-0 p-1">
          <Text testID={part(props.testID, "empty")} class={`px-2 py-1.5 ${autocompleteRowText(isMobile())} text-muted-foreground`}>
            {t("chat.fileMentionAutocomplete.empty")}
          </Text>
        </View>
      ) : (
        <ScrollableOverlay preventOverscroll fillContainer={false} outerClass="shrink" class="min-h-0 shrink" contentClass="p-1">
          {listState() === "loading" ? (
            <AutocompleteLoadingRow testID={part(props.testID, "loading")} mobile={isMobile()} />
          ) : (
            rows()
          )}
        </ScrollableOverlay>
      )}
      {isMobile() ? null : (
        <Text testID={part(props.testID, "hint")} class="border-t border-border px-3 py-1.5 text-[12.5px] leading-[18px] text-muted-foreground">
          {t("chat.autocomplete.keyboardHint")}
        </Text>
      )}
    </View>
  );
}
