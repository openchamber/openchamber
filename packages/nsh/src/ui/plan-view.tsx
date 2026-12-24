import { Clipboard, cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import type { TodoSendExecution } from "@/components/session/todoSendExecution";
import { createPlanSaveQueue } from "@/lib/planSaveQueue";
import type { ProjectPlanProgress, SavedProjectPlanTarget } from "@/lib/projectContextApi";
import type { SimpleMarkdownRendererProps } from "@/components/chat/MarkdownRendererImpl";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectories";
import { useGitStore } from "@/stores/useGitStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { ActionToolbar, type ToolbarAction } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { cx } from "./class-names";
import { CodeMirrorEditor } from "./code-mirror-editor/code-mirror-editor";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FilePreviewCommentMenu } from "./file-preview-comment-menu";
import { Icon } from "./icon";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import type { InlineCommentsHost } from "./inline-comments";
import { PlanComments } from "./plan-comments";
import { PlanTodos } from "./plan-todos";
import { PlanProgressLabel } from "./plans-section";
import { toast } from "./toast";
import { TodoSendDialog } from "./todo-send-dialog";

type Mode = "preview" | "edit";
type SendTarget = "session" | "worktree";
type SendAction = "implement" | "improve";
type PendingSend = { action: SendAction; target: SendTarget };
type EditorProps = Parameters<typeof CodeMirrorEditor>[0];

export type PlanDocument =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; key: string; raw: string; path: string | null };

type PlanPayload = {
  plan: SavedProjectPlanTarget | null;
  title: string;
  path: string | null;
  content: string;
};

export type PlanViewProps = {
  visible?: boolean;
  savedProjectPlan?: SavedProjectPlanTarget | null;
  onNavigatedToChat?: () => void;
  leading?: JSX.Element;
  onClose?: () => void;
  inPanelHeader?: boolean;
  document?: PlanDocument | null;
  parsePlanMarkdown?: (raw: string, fallback: string) => { title: string; body: string };
  savePlan?: (target: SavedProjectPlanTarget, text: string) => Promise<void>;
  onRegisterOpenPlan?: (target: SavedProjectPlanTarget, options: { setHeld: (held: boolean) => void; flush: () => Promise<boolean> }) => () => void;
  readDocument?: () => Promise<string | null>;
  subscribeChanges?: (onChange: () => void) => () => void;
  pollIntervalMs?: number;
  defaultMode?: Mode;
  onModeChange?: (mode: Mode) => void;
  projectDirectory?: string | null;
  canCreateWorktree?: boolean;
  isManagedChatPlan?: boolean;
  parallelRunOff?: boolean;
  progress?: ProjectPlanProgress | null;
  entryActions?: (onDeleted?: () => void) => readonly ToolbarAction[];
  showMessageTTSButtons?: boolean;
  isTTSPlaying?: boolean;
  playTTS?: (content: string) => void;
  stopTTS?: () => void;
  confirmPlanSend?: (request: PlanPayload & PendingSend & {
    projectDirectory: string;
    execution: TodoSendExecution;
    routeToChat: () => void;
  }) => Promise<boolean>;
  runOnSeveralModels?: (request: PlanPayload & {
    plan: SavedProjectPlanTarget;
    isolate: true;
    routeToChat: () => void;
  }) => Promise<void> | void;
  documentAssets?: SimpleMarkdownRendererProps["documentAssets"];
  previewError?: boolean;
  editorFontSize?: number;
  editorLabels?: EditorProps["labels"];
  comments?: InlineCommentsHost;
  onEditorSelection?: EditorProps["onSelectionChange"];
  onEditorReady?: EditorProps["onViewReady"];
  onEditorDestroy?: EditorProps["onViewDestroy"];
  testID?: string;
};

type OpenDocument = {
  key: string;
  target: SavedProjectPlanTarget | null;
  write: PlanViewProps["savePlan"];
  raw: string;
  revision: number;
  savedRevision: number;
};

export const planSaves = createPlanSaveQueue();
let revision = 0;

const LEADING_HEADING = /^\s*#\s+.+?(?:\n+|$)/;

export function PlanView(props: PlanViewProps = {}) {
  const keyOf = (part: string) => props.testID ? `${props.testID}-${part}` : part;
  const content = signal("");
  const mode = signal<Mode>(props.defaultMode ?? "preview");
  const startsEmpty = signal(false);
  const heldForMove = signal(false);
  const saveError = signal<string | null>(null);
  const pending = signal<PendingSend | null>(null);
  const submitting = signal(false);
  let active: OpenDocument | null = null;
  let lastRead: string | null = null;

  const target = () => props.savedProjectPlan ?? null;
  const loaded = computed(() => props.document?.status === "ready");
  const projectDirectory = () => target()?.projectRef.path ?? props.projectDirectory ?? null;
  // React derives both from the plan's project rather than taking them as props: a saved plan under
  // the chat draft project cannot start a session, and a worktree needs the sent project to be a repo.
  const gitDirectories = select(useGitStore, (state) => state.directories);
  const isManagedChatPlan = () => props.isManagedChatPlan ?? target()?.projectRef.id === CHAT_DRAFT_PROJECT_ID;
  const canCreateWorktree = () => {
    if (props.canCreateWorktree !== undefined) return props.canCreateWorktree;
    const path = projectDirectory();
    return path ? gitDirectories().get(path)?.isGitRepo === true : false;
  };
  // An item is only actionable when the host that runs it is present; React always has both callbacks.
  const canSendPlan = () => Boolean(props.confirmPlanSend);
  const canSendToWorktree = () => canSendPlan() && canCreateWorktree();
  const planPath = () => props.document?.status === "ready" ? props.document.path : null;
  const viewMode = () => startsEmpty() ? "edit" : mode();
  const title = () => props.parsePlanMarkdown?.(content(), t("planView.title.default")).title ?? t("planView.title.default");
  const preview = () => content().replace(LEADING_HEADING, "");
  const cantSend = () => !preview().trim() || isManagedChatPlan();
  const routeToChat = () => {
    useUIStore.getState().setSessionSwitcherOpen(false);
    props.onNavigatedToChat?.();
  };

  const save = async (): Promise<void> => {
    const doc = active;
    if (!doc?.target || !doc.write || doc.savedRevision >= doc.revision) return;
    const { key, target: plan, write, revision: pendingRevision, raw } = doc;
    try {
      await planSaves.schedule(key, pendingRevision, () => write(plan, raw));
      if (active !== doc) return;
      doc.savedRevision = Math.max(doc.savedRevision, pendingRevision);
      saveError.set(null);
    } catch (error) {
      if (active === doc) saveError.set(error instanceof Error ? error.message : String(error));
    }
  };

  effect(() => {
    const document = props.document;
    const visible = props.visible !== false;
    untracked(() => {
      if (document?.status !== "ready") {
        void save();
        active = null;
        content.set("");
        startsEmpty.set(false);
        return;
      }
      if (active?.key === document.key) {
        if (visible && document.raw !== lastRead && active.savedRevision === active.revision) {
          lastRead = document.raw;
          active.raw = document.raw;
          content.set(document.raw);
        }
        return;
      }
      void save();
      lastRead = document.raw;
      active = { key: document.key, target: target(), write: props.savePlan, raw: document.raw, revision, savedRevision: revision };
      saveError.set(null);
      heldForMove.set(false);
      content.set(document.raw);
      const body = props.parsePlanMarkdown?.(document.raw, "").body ?? document.raw.replace(LEADING_HEADING, "");
      startsEmpty.set(!body.trim());
    });
  });

  effect(() => {
    const ready = loaded();
    content();
    if (!ready) return;
    const timer = setTimeout(() => { void save(); }, 350);
    return () => clearTimeout(timer);
  });
  cleanup(() => { void save(); });

  effect(() => {
    const plan = target();
    if (!plan || !loaded()) return;
    return props.onRegisterOpenPlan?.(plan, {
      setHeld: heldForMove.set,
      flush: async () => {
        const captured = active;
        await save();
        if (!captured || active !== captured) return false;
        await planSaves.pendingFor(captured.key);
        return active === captured && captured.savedRevision >= captured.revision;
      },
    });
  });

  effect(() => {
    const read = props.readDocument;
    const key = props.document?.status === "ready" ? props.document.key : null;
    if (!read || !key || props.visible === false) return;
    const doc = untracked(() => active);
    if (!doc || doc.key !== key) return;
    let disposed = false;
    let polling = false;
    let again = false;
    const poll = async () => {
      if (disposed) return;
      if (polling) {
        again = true;
        return;
      }
      polling = true;
      try {
        await planSaves.pendingFor(doc.key);
        const base = doc.revision;
        if (doc.savedRevision < base) return;
        const raw = await read();
        if (disposed || active !== doc || raw === null) return;
        if (doc.revision !== base || doc.savedRevision < doc.revision || raw === doc.raw) return;
        doc.raw = raw;
        content.set(raw);
      } catch {
        return;
      } finally {
        polling = false;
        if (again && !disposed) {
          again = false;
          void poll();
        }
      }
    };
    const release = props.subscribeChanges?.(() => { void poll(); });
    const interval = setInterval(() => { void poll(); }, props.pollIntervalMs ?? 2000);
    return () => {
      disposed = true;
      clearInterval(interval);
      release?.();
    };
  });

  const edit = (raw: string) => {
    if (!active || heldForMove() || active.raw === raw) return;
    active.raw = raw;
    active.revision = ++revision;
    content.set(raw);
  };
  const toggleMode = () => {
    const next = viewMode() === "preview" ? "edit" : "preview";
    startsEmpty.set(false);
    mode.set(next);
    props.onModeChange?.(next);
  };
  const payload = (): PlanPayload => ({ plan: target(), title: title(), path: planPath(), content: content() });

  const confirm = async (execution: TodoSendExecution) => {
    const request = pending();
    const directory = projectDirectory();
    if (!request || !directory || !props.confirmPlanSend || submitting() || cantSend()) return;
    if (request.target === "worktree" && !canCreateWorktree()) return;
    submitting.set(true);
    try {
      const sent = await props.confirmPlanSend({
        ...payload(), ...request, projectDirectory: directory, routeToChat,
        execution: { ...execution, runAsGoal: request.action === "implement" && execution.runAsGoal === true },
      });
      if (sent && pending() === request) pending.set(null);
    } finally {
      submitting.set(false);
    }
  };

  const runParallel = () => {
    const plan = target();
    if (plan && !cantSend() && !props.parallelRunOff) void props.runOnSeveralModels?.({ ...payload(), plan, isolate: true, routeToChat });
  };

  const sendMenu = (action: SendAction) => (
    <>
      <DropdownMenuItem
        testID={keyOf(`${action}-session`)}
        label={t("planView.actions.sendToNewSession")}
        disabled={isManagedChatPlan() || !canSendPlan()}
        onSelect={() => pending.set({ action, target: "session" })}
      />
      <DropdownMenuItem
        testID={keyOf(`${action}-worktree`)}
        label={t("planView.actions.sendToNewWorktreeSession")}
        disabled={!canSendToWorktree()}
        onSelect={() => pending.set({ action, target: "worktree" })}
      />
      {action === "implement" && !props.parallelRunOff ? (
        <DropdownMenuItem
          testID={keyOf("parallel")}
          label={t("planView.actions.runOnSeveralModels")}
          disabled={isManagedChatPlan() || !props.runOnSeveralModels}
          onSelect={runParallel}
        />
      ) : null}
    </>
  );
  const toggleTTS = () => {
    if (props.isTTSPlaying) props.stopTTS?.();
    else if (content().trim()) props.playTTS?.(content());
  };
  const copy = async () => {
    if ((await Clipboard.writeText(content())) !== "failed") toast.success(t("planView.toast.copied"));
  };

  const comments = props.comments ? PlanComments(props.comments, { content, path: planPath }) : null;
  const highlighted = () => comments?.selection() ?? undefined;

  const unavailable = () => (
    <View testID={keyOf("preview-error")} class="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2">
      <Text class="mb-1 font-medium text-destructive">{t("planView.error.previewUnavailable")}</Text>
      <Text class="text-[14px] text-muted-foreground">{t("planView.error.switchToEditMode")}</Text>
    </View>
  );

  const editorLabels = () => props.editorLabels ?? {
    find: t("filesView.editor.findInFile"), next: t("filesView.preview.find.nextAria"),
    previous: t("filesView.preview.find.previousAria"), close: t("filesView.preview.find.closeAria"),
    replace: "", replaceAll: "", caseSensitive: "", wholeWord: "", regex: "",
  };
  const todos = () => {
    const plan = target();
    return plan && loaded() ? <PlanTodos projectRef={plan.projectRef} planId={plan.planId} /> : null;
  };

  return (
    <View testID={props.testID} class="relative h-full min-h-0 min-w-0 w-full overflow-hidden bg-background">
      <ContextPanelHeaderToolbar>
        <View testID={keyOf("header")} class={cx("min-w-0 flex-row items-center gap-2", props.inPanelHeader ? "flex-1 py-1 pe-1" : "shrink-0 border-b border-oc-edge-muted px-3 py-1.5")}>
          {props.leading}
          <ActionToolbar
            class="flex-1"
            moreLabel={t("documentToolbar.moreActions")}
            start={
              <View class="min-w-0 flex-1">
                <View class="min-w-0 flex-row items-center gap-2">
                  <Text testID={keyOf("title")} class="min-w-0 truncate text-[13.5px] leading-[20px] font-medium" style={{ writingDirection: "auto", textAlign: "start" }}>{title()}</Text>
                  {props.progress ? <PlanProgressLabel progress={props.progress} /> : null}
                </View>
                {props.document?.status === "error" ? <Text testID={keyOf("load-error")} class="truncate text-[12px] leading-[17px] text-status-error" tooltip={props.document.error}>{t("planView.error.loadFailed")}</Text> : null}
                {saveError() ? <Text testID={keyOf("save-error")} class="truncate text-[12px] leading-[17px] text-status-error" tooltip={saveError() ?? undefined}>{t("planView.error.saveFailed")}</Text> : null}
              </View>
            }
            status={loaded() ? (
              <DropdownMenu align="end" contentClass="w-56" trigger={
                <Button testID={keyOf("implement")} size="xs" variant="outline" disabled={cantSend()} accessibilityLabel={t("planView.actions.implement")}>
                  <Text class="text-[12px] leading-[17px]">{t("planView.actions.implement")}</Text>
                  <Icon name="arrow-down-s" class="size-3.5 text-muted-foreground" />
                </Button>
              }>{sendMenu("implement")}</DropdownMenu>
            ) : undefined}
            groups={loaded() ? [[{
              id: keyOf("mode"),
              label: t("documentToolbar.preview"),
              icon: "eye",
              pressed: viewMode() === "preview",
              onSelect: toggleMode,
              pinned: true,
            }]] : []}
            menuOnly={loaded() ? [
              { id: "improve", label: t("planView.actions.improve"), icon: "loop-right-ai", disabled: cantSend(), menu: () => sendMenu("improve") },
              props.showMessageTTSButtons && {
                id: "read-aloud", label: props.isTTSPlaying ? t("planView.tts.stopSpeaking") : t("planView.tts.readAloud"),
                icon: "volume-up", iconClass: props.isTTSPlaying ? "text-primary-text" : undefined, onSelect: toggleTTS,
              },
              { id: "copy-contents", label: t("planView.actions.copyPlanContents"), icon: "file-copy", onSelect: () => { void copy(); } },
              ...(props.entryActions?.(props.onClose) ?? []),
            ] : []}
          />
        </View>
      </ContextPanelHeaderToolbar>

      <TodoSendDialog
        testID={keyOf("send")}
        open={pending() !== null}
        target={pending()?.target ?? "session"}
        projectDirectory={projectDirectory()}
        submitting={submitting()}
        onOpenChange={(open: boolean) => { if (!open && !submitting()) pending.set(null); }}
        allowRunAsGoal={pending()?.action === "implement"}
        onConfirm={confirm}
      />

      <View class="relative min-h-0 min-w-0 flex-1">
        {props.document?.status === "loading" ? <Text testID={keyOf("loading")} class="p-3 text-muted-foreground">{t("planView.state.loading")}</Text>
          : viewMode() === "preview" ? (
            <OverlayScroll class="h-full min-w-0" contentClass="p-3">
              <View testID={keyOf("preview")} class="min-w-0">
                {props.previewError ? unavailable() : (
                  <ErrorBoundary fallback={unavailable()}>
                    <FilePreviewCommentMenu filePath={planPath() ?? t("planView.file.defaultName")} fileContent={content()} />
                    <SimpleMarkdownRenderer content={preview()} documentAssets={props.documentAssets} frontmatter="properties" enableFileReferences={false} hostsDiagramPreview />
                  </ErrorBoundary>
                )}
              </View>
            </OverlayScroll>
          ) : (
            <CodeMirrorEditor
              testID={keyOf("editor")}
              label={t("planView.file.defaultName")}
              labels={editorLabels()}
              enableSearch={Boolean(props.editorLabels)}
              language="markdown"
              fontSize={props.editorFontSize}
              value={content()}
              onChange={edit}
              onViewReady={props.onEditorReady}
              onViewDestroy={props.onEditorDestroy}
              readOnly={heldForMove()}
              blockWidgets={comments?.widgets()}
              highlightLines={highlighted()}
              onLineNumberPress={comments ? ({ line }) => comments.pressLine(line + 1) : undefined}
              onSelectionChange={props.onEditorSelection}
            />
          )}
      </View>
      {todos()}
    </View>
  );
}
