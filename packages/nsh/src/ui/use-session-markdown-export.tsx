import { batch, cleanup, keymap, platform, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Checkbox } from "nsh/base";

import type { SessionNode } from "@/components/session/sidebar/types";
import type { ChildSessionExport, SessionMessageRecord } from "@/lib/exportSession";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { downloadMarkdown } from "../host/download";
import { direction, t } from "../lib/i18n";
import { buildExportFilename, formatSessionAsMarkdown } from "../lib/session-markdown";
import { buildActiveSessionNode } from "../ported/components/session/sidebar/list/sessionCollection";
import { readSessionDescendants } from "../state/read-session-descendants";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { useBridgedSyncRuntime } from "../state/sync-bridge";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { toast } from "./toast";

type ExportTarget = { session: Session; directory: string | null; tree: SessionNode; sameRuntime: () => boolean };
type LoadRecords = (target: { directory: string; sessionID: string }) => Promise<SessionMessageRecord[] | null>;
type RevealLabelKey = "common.revealPath.finder" | "common.revealPath.fileExplorer" | "common.revealPath.fileManager";

type SessionMarkdownExport = {
  requestExport: (session: Session, directory: string | null, knownTree?: SessionNode | null) => void;
  dialog: JSX.Element;
};

export type SessionMarkdownExportOptions = {
  activeSessionTreeFromCache?: (session: Session) => SessionNode;
  childSessionsWindowed?: boolean;
  ensureLineageLoaded?: (rootIds: Iterable<string>) => Promise<boolean>;
  loadExportRecords?: LoadRecords;
  formatSessionAsMarkdown?: (records: SessionMessageRecord[], title: string | null, children?: ChildSessionExport[]) => string;
  buildExportFilename?: (title: string | null) => string;
  saveAsMarkdownDesktop?: (content: string, filename: string) => Promise<string | null>;
  downloadAsMarkdown?: (content: string, filename: string) => void | Promise<void>;
  revealExportedMarkdown?: (path: string) => Promise<boolean>;
  exportRevealLabelKey?: RevealLabelKey;
  sheet?: boolean;
  testID?: string;
};

const countDescendants = (node: SessionNode): number =>
  node.children.reduce((count, child) => count + 1 + countDescendants(child), 0);

const emptyTree = (session: Session): SessionNode => ({ session, worktree: null, children: [] });

async function loadActiveTree(root: Session, directory: string, sameRuntime: () => boolean): Promise<SessionNode> {
  const descendants = await readSessionDescendants(root.id, directory, () => {
    if (!sameRuntime()) throw new Error("Session runtime changed during export");
  });
  const children = new Map<string, Session[]>();
  for (const child of descendants) {
    if (!child.parentID) continue;
    const siblings = children.get(child.parentID);
    if (siblings) siblings.push(child);
    else children.set(child.parentID, [child]);
  }
  return buildActiveSessionNode(children, root);
}

const loadFailed = () => toast.error(t("sessions.sidebar.session.export.failedLoadHistory"));
const nothingToExport = () => toast.error(t("sessions.sidebar.session.export.nothingToExport"));
const saveFailed = () => toast.error(t("filesView.toast.saveFailed"));
// Saving to a file the user picks needs openchamber-native's DesktopNative,
// which the public native module does not have yet. On the web the browser
// downloads the file; elsewhere, unless the owner supplies a save, the menu
// item is off and says why.
export const markdownExportUnavailableReason = (options: Pick<SessionMarkdownExportOptions, "saveAsMarkdownDesktop" | "downloadAsMarkdown"> = {}): string | null => (
  platform.os === "web" || options.saveAsMarkdownDesktop || options.downloadAsMarkdown
    ? null
    : t("sessions.sidebar.session.export.unavailableNative")
);

const revealLabelKey = (): RevealLabelKey => {
  if (platform.os === "macos") return "common.revealPath.finder";
  if (platform.os === "windows") return "common.revealPath.fileExplorer";
  return "common.revealPath.fileManager";
};

export function useSessionMarkdownExport(options: SessionMarkdownExportOptions = {}): SessionMarkdownExport {
  const syncRuntime = useBridgedSyncRuntime();
  const target = signal<ExportTarget | null>(null);
  const open = signal(false);
  const includeSubtasks = signal(true);
  let checkbox: ViewRef | null = null;
  let unbindEnter: (() => void) | undefined;
  const releaseEnter = () => {
    unbindEnter?.();
    unbindEnter = undefined;
  };
  cleanup(releaseEnter);

  const loadExportRecords = async (request: Parameters<LoadRecords>[0], sameRuntime: () => boolean): Promise<SessionMessageRecord[] | null> => {
    const runtime = syncRuntime();
    if (!runtime) return null;
    const { childStores, messageLoader } = runtime;
    const store = childStores.ensureChild(request.directory, { bootstrap: false });
    const release = messageLoader.retainSessionHistory(request);
    try {
      if (messageLoader.getSnapshot(request).resolved) {
        await messageLoader.ensure(request, { force: true });
        if (!sameRuntime() || messageLoader.getSnapshot(request).status === "error") return null;
      }
      await messageLoader.loadComplete(request);
      if (!sameRuntime()) return null;
      const session = await opencodeClient.getSession(request.sessionID, request.directory);
      const state = store.getState();
      const messages = state.message[request.sessionID] ?? [];
      const revert = session.revert?.messageID;
      const boundary = revert ? messages.findIndex((message) => message.id === revert) : -1;
      return (boundary < 0 ? messages : messages.slice(0, boundary)).map((info) => ({ info, parts: state.part[info.id] ?? [] }));
    } finally {
      release();
    }
  };

  const runExport = async ({ session, directory, tree, sameRuntime }: ExportTarget, withSubtasks: boolean) => {
    if (!directory) {
      nothingToExport();
      return;
    }

    const readRecords = async (sessionID: string) => {
      if (!sameRuntime()) return null;
      try {
        const request = { directory, sessionID };
        const records = options.loadExportRecords
          ? await options.loadExportRecords(request)
          : await loadExportRecords(request, sameRuntime);
        return sameRuntime() ? records : null;
      } catch {
        return null;
      }
    };
    const records = await readRecords(session.id);
    if (!records) {
      loadFailed();
      return;
    }
    if (records.length === 0) {
      nothingToExport();
      return;
    }

    let skipped = 0;
    const collect = async (nodes: SessionNode[]): Promise<ChildSessionExport[]> => {
      const children: ChildSessionExport[] = [];
      for (const node of nodes) {
        const childRecords = await readRecords(node.session.id);
        if (!childRecords) {
          skipped += 1 + countDescendants(node);
          continue;
        }
        const child = useGlobalSessionsStore.getState().entityById.get(node.session.id) ?? node.session;
        children.push({
          title: child.title || t("sessions.sidebar.session.export.untitledSubagent"),
          agent: child.agent,
          records: childRecords,
          children: await collect(node.children),
        });
      }
      return children;
    };
    const children = withSubtasks && tree.children.length > 0 ? await collect(tree.children) : undefined;
    if (!sameRuntime()) {
      loadFailed();
      return;
    }
    const save = options.saveAsMarkdownDesktop;
    const download = options.downloadAsMarkdown ?? (platform.os === "web" ? downloadMarkdown : undefined);
    if (!save && !download) {
      saveFailed();
      return;
    }
    const title = session.title ?? null;
    const markdown = (options.formatSessionAsMarkdown ?? formatSessionAsMarkdown)(records, title, children);
    const filename = (options.buildExportFilename ?? buildExportFilename)(title);
    let savedPath: string | null | undefined;
    try {
      savedPath = await save?.(markdown, filename);
    } catch {
      saveFailed();
      return;
    }
    if (savedPath) {
      const reveal = options.revealExportedMarkdown;
      toast.success(t("sessions.sidebar.session.export.success"), reveal ? {
        action: {
          label: t(options.exportRevealLabelKey ?? revealLabelKey()),
          onClick: () => {
            void (async () => {
              if (!await reveal(savedPath).catch(() => false)) {
                toast.error(t("sessions.sidebar.session.export.failedRevealPath"));
              }
            })();
          },
        },
      } : undefined);
    } else if (download) {
      try {
        await download(markdown, filename);
      } catch {
        saveFailed();
        return;
      }
      toast.success(t("sessions.sidebar.session.export.success"));
    } else {
      return;
    }
    if (skipped > 0) {
      toast.warning(skipped === 1
        ? t("sessions.sidebar.session.export.skippedSubtaskSingle", { count: skipped })
        : t("sessions.sidebar.session.export.skippedSubtaskMany", { count: skipped }));
    }
  };

  const openExport = (cached: SessionNode, directory: string | null, sameRuntime: () => boolean, knownTree?: SessionNode | null) => {
    if (!sameRuntime()) {
      loadFailed();
      return;
    }
    const tree = knownTree?.children.length && countDescendants(knownTree) >= countDescendants(cached) ? knownTree : cached;
    const next = { session: cached.session, directory, tree, sameRuntime };
    if (tree.children.length === 0) {
      void runExport(next, false);
      return;
    }
    batch(() => {
      target.set(next);
      includeSubtasks.set(true);
      open.set(true);
    });
  };

  const requestExport = (session: Session, directory: string | null, knownTree?: SessionNode | null) => {
    const sameRuntime = captureRuntimeInstance();
    const suppliedTree = () => options.activeSessionTreeFromCache?.(session) ?? emptyTree(session);
    if (options.childSessionsWindowed === false || !directory) {
      openExport(suppliedTree(), directory, sameRuntime, knownTree);
      return;
    }
    void (async () => {
      try {
        if (options.ensureLineageLoaded && !await options.ensureLineageLoaded([session.id])) {
          loadFailed();
          return;
        }
        const discovered = options.activeSessionTreeFromCache ? suppliedTree() : await loadActiveTree(session, directory, sameRuntime);
        openExport(discovered, directory, sameRuntime, knownTree);
      } catch {
        loadFailed();
      }
    })();
  };

  const close = () => {
    releaseEnter();
    open.set(false);
  };
  const confirm = () => {
    if (!open()) return;
    close();
    const next = target();
    if (next) void runExport(next, includeSubtasks());
  };
  const title = () => t("sessions.sidebar.session.export.dialog.title");
  const description = () => {
    const current = target();
    const count = current ? countDescendants(current.tree) : 0;
    return count === 1
      ? t("sessions.sidebar.session.export.dialog.descriptionSingle", { count })
      : t("sessions.sidebar.session.export.dialog.descriptionMany", { count });
  };
  const label = () => t("sessions.sidebar.session.export.dialog.includeSubtasks");
  const sheet = () => options.sheet ?? platform.idiom === "phone";
  const id = (part: string) => options.testID ? `${options.testID}-${part}` : undefined;
  const dialog = (
    <Dialog open={open()} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent
        testID={id("popup")}
        backdropTestID={id("backdrop")}
        showCloseButton={false}
        sheet={sheet()}
        accessibilityLabel={title()}
        accessibilityDescription={description()}
        closeOnEscape
        closeOnBackdropPress
        class={sheet() ? "max-w-lg gap-5" : "max-w-sm gap-5"}
        layerStyle={{ direction: direction() }}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{title()}</DialogTitle>
          <DialogDescription testID={id("description")} class={sheet() ? "text-start" : "text-center sm:text-start"}>{description()}</DialogDescription>
        </DialogHeader>
        <View
          testID={id("label")}
          class="flex-row items-center gap-2 cursor-pointer"
          focusable={false}
          onPress={() => {
            checkbox?.focus();
            includeSubtasks.set(!includeSubtasks());
          }}
          onFocusIn={() => {
            releaseEnter();
            unbindEnter = keymap.bind("enter", () => {}, { forFocus: true, when: "always", overFocused: true });
          }}
          onFocusOut={releaseEnter}
        >
          <Checkbox
            ref={(node) => { checkbox = node; }}
            testID={id("checkbox")}
            accessibilityLabel={label()}
            checked={includeSubtasks()}
            onChange={({ checked }) => includeSubtasks.set(checked)}
            class="size-4 shrink-0 items-center justify-center rounded-[3px]"
            indicator={includeSubtasks() ? <Icon name="check" class="size-3" /> : null}
            indicatorClass={`size-4 items-center justify-center rounded-[3px] ${includeSubtasks()
              ? "bg-primary text-primary-foreground"
              : "border border-muted-foreground bg-background"}`}
          />
          <Text class="shrink text-[13.5px] leading-[20px]">{label()}</Text>
        </View>
        <DialogFooter testID={id("footer")}>
          <Button testID={id("cancel")} class={FOCUS_FILL} variant="outline" size="sm" label={t("sessions.sidebar.dialogs.cancel")} onPress={close} />
          <Button testID={id("confirm")} class={FOCUS_FILL} size="sm" label={t("sessions.sidebar.session.export.dialog.confirm")} onPress={confirm} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { requestExport, dialog };
}
