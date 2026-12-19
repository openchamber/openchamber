import { computed, effect, signal, untracked, windowSize } from "nsh";
import type { ViewRef } from "nsh";
import { Emoji } from "openchamber-native";

import { reservedComposerCommandNames } from "@/components/chat/composer/submit/guestCommands";
import { rankSessionMentions } from "@/components/chat/sessionMentionResults";
import { rankSkillAutocompleteItems } from "@/components/chat/skillAutocompleteItems";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useDirectoryShowHidden } from "@/lib/directoryShowHidden";
import { useFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import type { GuestCommandEntry } from "@/lib/guests/commands";
import { withoutSnippetToken } from "@/lib/snippetNames";
import { useConfigStore } from "@/stores/useConfigStore";
import { useFileSearchStore } from "@/stores/useFileSearchStore";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { ensureGlobalSessionsLoaded, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { isCommandOfferedInComposer, selectCommandsForDirectory, useCommandsStore } from "@/stores/useCommandsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { selectAvailableSkillsForDirectory, selectSkillsLoadedForDirectory, useSkillsStore } from "@/stores/useSkillsStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { CommandAutocompleteHandle, CommandInfo } from "../../ui/command-autocomplete";
import type { ComposerAutocompletePopupsProps } from "../../ui/composer-autocomplete-popups";
import type { ComposerApi, ComposerAutocompleteState, ComposerProps } from "../../ui/composer/Composer";
import { sessionLink } from "../../ui/composer/suggestions";
import type { EmojiAutocompleteHandle } from "../../ui/emoji-autocomplete";
import type { FileMentionAgent, FileMentionHandle } from "../../ui/file-mention-autocomplete";
import type { SkillAutocompleteHandle } from "../../ui/skill-autocomplete";
import type { SnippetAutocompleteHandle } from "../../ui/snippet-autocomplete";

const WIDTH = { mention: 560, command: 560, snippet: 420, skill: 420, emoji: 280 } as const;
const GAP = 6;
const EDGE = 8;
const MIN_HEIGHT = 120;
const PREFERRED_HEIGHT = 260;
const TEXT_INSET = 12;
const EMOJI_RESULT_LIMIT = 40;
const EMOJI_TABLE = { loaded: true, failed: false };

type Key = "ArrowUp" | "ArrowDown" | "Enter" | "Tab" | "Escape";
type Handle = { handleKeyDown: (key: string) => boolean | void };
type PopupOrigins = { frameTop: number; inputTop: number };

/** React's useAutocompletePosition and placeCaretPopup, in the composer surface's box. */
function placement(state: ComposerAutocompleteState, origins: PopupOrigins | null) {
  const caretHeight = state.pageCaret.bottom - state.pageCaret.top;
  const pageTop = origins ? origins.inputTop + state.caret.localTop : state.pageCaret.top;
  const spaceAbove = pageTop - GAP - EDGE;
  const spaceBelow = windowSize().height - pageTop - caretHeight - GAP - EDGE;
  const place = spaceAbove >= PREFERRED_HEIGHT || spaceAbove >= spaceBelow ? "above" : "below";
  const width = Math.max(0, Math.min(WIDTH[state.kind], state.editor.width));
  const start = state.caret.startLeft - TEXT_INSET;
  const top = origins ? pageTop - origins.frameTop : state.caret.top;
  return {
    left: Math.max(0, Math.min(start, state.editor.width - width)),
    top: place === "above" ? top - GAP : top + caretHeight + GAP,
    place,
    width,
    maxHeight: Math.max(MIN_HEIGHT, Math.min(PREFERRED_HEIGHT, place === "above" ? spaceAbove : spaceBelow)),
  } as const;
}

/**
 * React's composer completions on the live composer: the editor reports its trigger, this draws
 * React's popups (commands, skills, snippets, mentions, emoji) with the directory's commands and
 * skills, hands them the list keys and writes their pick back as React's useComposerCompletions does.
 */
export function createComposerAutocomplete(options: {
  directory: () => string;
  sessionId: () => string | null;
  api: () => ComposerApi | null;
  guestCommands: () => readonly GuestCommandEntry[];
  runCommand?: (command: CommandInfo) => boolean;
}) {
  const state = signal<ComposerAutocompleteState | null>(null);
  const frame = signal<ViewRef | null>(null);
  const origins = signal<PopupOrigins | null>(null);
  const frameLayout = signal(0);
  const input = computed(() => state()?.editor.ref ?? null);
  const caretTop = computed(() => state()?.pageCaret.top ?? null);
  effect(() => {
    const view = frame();
    const editor = input();
    if (caretTop() === null || !view || !editor) {
      origins.set(null);
      return;
    }
    frameLayout();
    let current = true;
    void Promise.all([view.measure(), editor.measure()]).then(([container, field]) => {
      if (current) origins.set(container && field ? { frameTop: container.pagePosition.y, inputTop: field.pagePosition.y } : null);
    }, () => {
      if (current) origins.set(null);
    });
    return () => { current = false; };
  });
  const handles: Partial<Record<ComposerAutocompleteState["kind"], Handle | null>> = {};
  const goalModeEnabled = select(useUIStore, (ui) => ui.sessionGoalEnabled);
  const mobile = select(useUIStore, (ui) => ui.isMobile);
  const commands = select(useCommandsStore, (store) => selectCommandsForDirectory(store, options.directory() || null));
  const commandNames = computed(() => {
    const names = reservedComposerCommandNames(commands());
    if (mobile()) names.delete("handoff-review");
    for (const entry of options.guestCommands()) names.add(entry.command.name);
    return [...names];
  });
  const skills = select(useSkillsStore, (store) => selectAvailableSkillsForDirectory(store, options.directory() || null));
  const skillNames = computed(() => skills().map((skill) => skill.name.toLowerCase()));
  const snippets = select(useSnippetsStore, (store) => store.snippets);
  const snippetNames = computed(() => [...new Set(snippets().flatMap((snippet) => [snippet.name, ...(snippet.aliases ?? [])].map((name) => name.toLowerCase())))]);
  const skillsLoaded = select(useSkillsStore, (store) => selectSkillsLoadedForDirectory(store, options.directory() || null));
  const configAgents = select(useConfigStore, (config) => config.agents);
  const subagents = computed((): FileMentionAgent[] => configAgents()
    .filter((agent) => {
      const extended = agent as typeof agent & { hidden?: boolean; options?: { hidden?: boolean } };
      return extended.hidden !== true && extended.options?.hidden !== true && Boolean(agent.mode) && agent.mode !== "primary";
    })
    .map((agent) => ({ name: agent.name, displayName: agent.displayName, description: agent.description, mode: agent.mode }))
    .sort((a, b) => a.name.localeCompare(b.name)));
  const kind = computed(() => state()?.kind ?? null);
  const emojiResults = computed(() => {
    const current = state();
    return current?.kind === "emoji" ? Emoji.search(current.query, EMOJI_RESULT_LIMIT).map((match) => ({ emoji: match.emoji, names: [match.name], tags: [] })) : [];
  });
  const query = computed(() => state()?.query ?? "");
  const sessionsLoaded = select(useGlobalSessionsStore, (store) => store.hasLoaded);
  const activeSessions = select(useGlobalSessionsStore, (store) => store.activeSessions);
  const archivedSessions = select(useGlobalSessionsStore, (store) => store.archivedSessions);
  const mentionSessions = computed(() => {
    if (kind() !== "mention" || !sessionsLoaded()) return [];
    return rankSessionMentions([...activeSessions(), ...archivedSessions()], query().trim(), {
      currentSessionId: options.sessionId(),
      projectRoot: options.directory().replace(/\/+$/, "") || null,
    });
  });

  // React's FileMentionAutocomplete lists the project's open file tabs as recent files: the
  // project's root (the active project, else the chat's directory) keys the Files view's tabs.
  const activeProjectPath = select(useProjectsStore, (store) => store.projects.find((project) => project.id === store.activeProjectId)?.path ?? null);
  const projectRoot = computed(() => {
    const candidate = activeProjectPath() || options.directory();
    return candidate ? candidate.replace(/\\/g, "/").replace(/\/+$/, "") : null;
  });
  const tabsByRoot = select(useFilesViewTabsStore, (store) => store.byRoot);
  const projectTabs = computed(() => {
    const root = projectRoot();
    return root ? tabsByRoot()[root] ?? null : null;
  });
  const showHidden = useHook(() => useDirectoryShowHidden());
  const showGitignored = useHook(() => useFilesViewShowGitignored());
  const statFile = (filePath: string, statOptions: { directory: string }) =>
    getRegisteredRuntimeAPIs()?.files.statFile?.(filePath, statOptions) ?? Promise.resolve(null);
  const dropStaleRecentPath = (root: string, filePath: string) => useFilesViewTabsStore.getState().removeUnselectedOpenPath(root, filePath);

  effect(() => {
    if (kind() === "mention") void untracked(() => ensureGlobalSessionsLoaded()).catch(() => undefined);
  });

  effect(() => {
    const directory = options.directory();
    if (kind() === "skill" && directory) void untracked(() => useSkillsStore.getState().loadSkills(directory));
  });

  const close = () => {
    options.api()?.dismissAutocomplete();
    state.set(null);
  };
  const complete = (insert: string, extra?: { whole?: boolean; confirms?: string }) => {
    options.api()?.complete({ insert, ...extra });
    state.set(null);
  };

  const composerProps: NonNullable<ComposerProps["autocomplete"]> = {
    commandNames,
    skillNames,
    snippetNames,
    takesKeys: () => kind() !== "emoji" || emojiResults().length > 0,
    onChange: (next) => state.set(next),
    onKey: (key: Key) => {
      const open = untracked(kind);
      const handle = open ? handles[open] : null;
      if (handle) return handle.handleKeyDown(key);
      if (key === "Escape") close();
    },
  };

  const ref = <H extends Handle>(name: ComposerAutocompleteState["kind"]) => (handle: H | null) => {
    handles[name] = handle;
  };

  const frameBinding = { ref: frame.set, onLayout: () => frameLayout.update((revision) => revision + 1) };
  const popups = (): Omit<ComposerAutocompletePopupsProps, "currentSessionId"> & { frame: typeof frameBinding } => {
    const current = state();
    return {
      open: current?.kind ?? null,
      query: query(),
      frame: frameBinding,
      overlayPosition: current ? placement(current, origins()) : null,
      commandRef: ref<CommandAutocompleteHandle>("command"),
      skillRef: ref<SkillAutocompleteHandle>("skill"),
      snippetRef: ref<SnippetAutocompleteHandle>("snippet"),
      mentionRef: ref<FileMentionHandle>("mention"),
      emojiRef: ref<EmojiAutocompleteHandle>("emoji"),
      onCommandSelect: (command) => {
        if (options.runCommand?.(command)) {
          close();
          return;
        }
        complete(`/${command.name} `, { whole: true });
      },
      onSkillSelect: (name) => complete(`$${name} `),
      onSnippetSelect: (_snippet, trigger) => complete(`#${trigger} `),
      snippetDraftText: current?.kind === "snippet" ? withoutSnippetToken(options.api()?.text() ?? "", current.query) : undefined,
      onSnippetDraftSaved: (name) => {
        const api = untracked(options.api);
        if (api) api.setText(withoutSnippetToken(api.text(), name));
      },
      onFileSelect: (file) => {
        const path = file.relativePath?.trim() || file.path || file.name;
        complete(`@${path} `, { confirms: path });
      },
      onAgentSelect: (name) => complete(`@${name} `, { confirms: name.toLowerCase() }),
      onSessionSelect: (session) => {
        options.api()?.complete({ insert: `${sessionLink(session.id)} `, session: { id: session.id, title: session.title } });
        state.set(null);
      },
      onEmojiSelect: (emoji) => complete(`${emoji} `),
      onClose: close,
      commandProps: {
        guestCommands: options.guestCommands(),
        commandsWithMetadata: commands().filter((command) => isCommandOfferedInComposer(command, goalModeEnabled())),
        refreshCommands: () => {
          const directory = untracked(options.directory);
          if (directory) void useCommandsStore.getState().loadCommands(directory);
        },
      },
      mentionProps: {
        directory: options.directory() || undefined,
        subagents: subagents(),
        sessions: mentionSessions(),
        projectTabs: projectTabs(),
        statFile,
        onStaleRecentPath: dropStaleRecentPath,
        showHidden: showHidden(),
        showGitignored: showGitignored(),
        searchFiles: (directory, search, limit, searchOptions) => useFileSearchStore.getState().searchFiles(directory, search, limit, searchOptions),
        invalidateDirectory: (directory) => useFileSearchStore.getState().invalidateDirectory(directory),
      },
      emojiProps: {
        results: emojiResults(),
        emojiTable: EMOJI_TABLE,
      },
      skillProps: {
        filteredSkills: current?.kind === "skill" ? rankSkillAutocompleteItems(skills(), current.query) : [],
        skillsLoading: current?.kind === "skill" && Boolean(options.directory()) && !skillsLoaded(),
      },
    };
  };

  return { composerProps, popups };
}
