import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { Button } from "@/components/ui/button";
import { MultiFileDiffEntry } from "@/components/views/diffView/MultiFileDiffEntry";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { GitPathUnavailableError } from "@/lib/api/git-path-diff";
import { useI18n } from "@/lib/i18n";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import { multiFileDiffEntryStates, multiFileFull, multiFilePatch, renamePatch } from "../../../src/ui/multi-file-diff-entry.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const READ_DEADLINE_MS = 15_000;
const setWindowTimeout = window.setTimeout.bind(window);
window.setTimeout = Object.assign(
  (handler: TimerHandler, delay?: number, ...args: unknown[]) => (delay === READ_DEADLINE_MS ? 0 : setWindowTimeout(handler, delay, ...args)),
  window.setTimeout,
);

const apis = createWebAPIs();
const childStores = new ChildStoreManager();
const runtimeKey = "multi-file-diff-entry-fixture";
const runtime = {
  childStores, runtimeKey,
  sdk: OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json([], { status: 200 }) }),
  messageLoader: new SessionMessageLoader(childStores, {
    sdk: { getSessionMessages: async () => { throw new Error("No sessions in the fixture"); } },
    runtimeKey,
  }),
  currentDirectory: { get: () => "/repo", subscribe: () => () => undefined },
};

const fixtureAPI = {
  ...apis,
  git: {
    ...apis.git,
    getGitDiff: async (_directory: string, input: { path: string }) => {
      const options = multiFileDiffEntryStates.find(({ file }) => file.path === input.path)?.options;
      if (options?.failure?.kind === "error") throw new Error(options.failure.message);
      if (options?.failure?.kind === "unavailable") throw new GitPathUnavailableError("Path unavailable", options.failure.reason);
      if (options?.load === "pending") return new Promise<never>(() => undefined);
      return { diff: options?.load === "rename" ? renamePatch : multiFilePatch, submodule: null };
    },
    getGitFileDiff: async () => ({ original: "before\n", modified: "after\n", isBinary: false, submodule: null }),
    getGitStatus: async () => ({ current: "main", tracking: null, files: [], ahead: 0, behind: 0, isClean: true }),
    stageGitHunk: async () => undefined,
    unstageGitHunk: async () => undefined,
    revertGitHunk: async () => undefined,
  },
};

function DiffState({ state }: { state: (typeof multiFileDiffEntryStates)[number] }) {
  const { id, file, width, direction, options } = state;
  const [expanded, setExpanded] = useState(options.expanded !== false);
  const [selected, setSelected] = useState(options.selected ?? false);
  const [reviewed, setReviewed] = useState(options.actions === "reviewed");
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <MultiFileDiffEntry directory="/repo" file={file} layout={options.sideBySide ? "side-by-side" : "inline"} wrapLines={Boolean(options.sideBySide)}
        hideWhitespace={options.sideBySide} isSelected={selected} isExpanded={expanded} isMounted={options.mounted !== false} staged={options.staged}
        showOpenInEditorAction={Boolean(options.actions)} isOpeningInEditor={options.actions === "opening"} singleFile={options.actions === "single"}
        isReviewed={reviewed} hunkActionsEnabled={options.hunk} fullContext={options.fullContext}
        comparisonDiff={options.comparison} initialDiffData={options.initial}
        findReveal={options.reveal ? { key: file.path, nonce: 1 } : undefined}
        trailingAction={options.actions === "single" ? <Button size="xs">Next</Button> : undefined}
        loadFullComparisonDiff={options.fullContext ? async () => multiFileFull : undefined}
        onExpandedChange={(_, next) => setExpanded(next)} onSelect={() => setSelected(true)}
        onOpenInEditor={() => undefined} onToggleReviewed={options.actions ? () => setReviewed((previous) => !previous) : undefined}
        onRetryComparisonDiff={() => undefined} registerSectionRef={() => undefined} />
    </div>
  );
}

function Frames() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Tagger apply={(root) => {
        for (const { id } of multiFileDiffEntryStates) {
          const entry = root.querySelector(`[data-testid="${id}-frame"] [data-diff-entry]`);
          if (!entry) continue;
          entry.setAttribute("data-testid", id);
          const header = entry.querySelector('[role="button"][aria-expanded]');
          header?.setAttribute("data-testid", `${id}-header`);
          header?.querySelector("[aria-label]")?.setAttribute("data-testid", `${id}-status`);
          header?.querySelector(`button[aria-label="${CSS.escape(t("diffView.actions.openFileInEditorAtChange"))}"]`)?.setAttribute("data-testid", `${id}-editor`);
          entry.querySelector(".h-40")?.setAttribute("data-testid", `${id}-placeholder`);
          for (const action of entry.querySelectorAll("button")) {
            const text = action.textContent?.trim();
            if (text === t("diffView.actions.renderAnyway")) {
              action.setAttribute("data-testid", `${id}-render-anyway`);
              action.parentElement?.setAttribute("data-testid", `${id}-large`);
            }
            if (text === t("diffView.actions.retry")) action.setAttribute("data-testid", `${id}-retry`);
          }
        }
      }} />
      {multiFileDiffEntryStates.map((state) => <DiffState key={state.id} state={state} />)}
    </div>
  );
}

export function MultiFileDiffEntryFixture() {
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={fixtureAPI}>
        <SyncRuntimeContext.Provider value={runtime}><Frames /></SyncRuntimeContext.Provider>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}
