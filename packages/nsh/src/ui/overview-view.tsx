import { signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import type { OverviewData, OverviewWorktree } from "@/components/overview/useOverviewData";
import type { OverviewRemoveOutcome, OverviewWorktreeTarget } from "@/components/overview/overviewActions";
import type { I18nKey } from "@/lib/i18n";
import type { Session } from "@/lib/opencode/model";
import type {
  OverviewActivity,
  OverviewCleanupRow,
  OverviewDoneSignal,
  OverviewSessionSections,
  OverviewVeto,
  OverviewWaitingReason,
  OverviewWorktreeLosses,
} from "@/lib/overview/overviewModel";
import { normalizePath } from "@/lib/pathNormalization";
import { getCurrentSessionAssist } from "@/lib/sessionAssistMetadata";
import { isSessionInWork } from "@/lib/sessionWorkMetadata";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { currentIntlLocale, t, template } from "../lib/i18n";
import { ListFormat } from "../lib/i18n/intl";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SessionActivityDuration } from "./session-activity-duration";
import { SessionActivityIndicator } from "./session-activity-indicator";
import { SidebarRowMarkTooltip } from "./sidebar-row-mark-tooltip";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

type Layout = "page" | "mobile";

type Mark = { icon: IconName; color: string; tint?: boolean };

const WAITING_MARK = {
  permission: { icon: "shield", color: "text-status-warning", tint: true },
  question: { icon: "question", color: "text-status-warning", tint: true },
  error: { icon: "error-warning", color: "text-status-error" },
  conflict: { icon: "git-pull-request", color: "text-pr-blocked" },
  checks: { icon: "git-pull-request", color: "text-pr-blocked" },
  finished: { icon: "checkbox-circle", color: "text-status-success" },
} satisfies Record<OverviewWaitingReason, Mark>;

const SIGNAL_MARK = {
  merged: { icon: "git-merge", color: "text-pr-merged" },
  issueClosed: { icon: "record-circle", color: "text-pr-merged" },
  issueDropped: { icon: "close-circle", color: "text-pr-closed" },
  hint: { icon: "sparkling", color: "text-status-info" },
} satisfies Record<OverviewDoneSignal, Mark>;

const WAITING_KEY = {
  permission: "overview.reason.permission",
  question: "overview.reason.question",
  error: "overview.reason.error",
  conflict: "overview.reason.conflict",
  checks: "overview.reason.checks",
  finished: "overview.reason.finished",
} satisfies Record<OverviewWaitingReason, I18nKey>;

const NAMED_WAITING = new Set<OverviewWaitingReason>(["permission", "question", "error", "conflict", "checks"]);

const ACTIVITY_KEY = {
  running: "overview.activity.running",
  subagent: "overview.activity.subagent",
  shell: "overview.activity.shell",
  image: "overview.activity.image",
  pullRequest: "sessions.sidebar.session.status.waitingOnPullRequest",
  extensionWait: "sessions.sidebar.session.status.waitingOnExtension",
} satisfies Record<OverviewActivity, I18nKey>;

const SIGNAL_KEY = {
  merged: "overview.signal.merged",
  issueClosed: "overview.signal.issueClosed",
  issueDropped: "overview.signal.issueDropped",
  hint: "overview.signal.hint",
} satisfies Record<OverviewDoneSignal, I18nKey>;

const VETO_KEY = {
  failed: "overview.veto.failed",
  suggestion: "overview.veto.suggestion",
  uncommitted: "overview.veto.uncommitted",
} satisfies Record<OverviewVeto, I18nKey>;

const LEFT_AS_IS_KEY = {
  busy: "overview.toast.busy",
  inUse: "overview.toast.inUse",
  unknown: "overview.toast.unknown",
  changed: "overview.toast.changed",
} satisfies Record<Exclude<OverviewRemoveOutcome["kind"], "removed" | "failed">, I18nKey>;

type SectionId = "waiting" | "running" | "done" | "working" | "cleanup";

const UI_LABEL = "text-[13.5px] leading-[20px]";
const MICRO = "text-[12px] leading-[17px]";

function RowMark(props: { mark: Mark; label: string; testID?: string }) {
  return (
    <SidebarRowMarkTooltip
      label={props.label}
      testID={props.testID}
      renderTrigger={(bindings) => (
        <View
          {...bindings}
          accessibilityLabel={props.label}
          class={cx("shrink-0 items-center justify-center rounded", props.mark.color, props.mark.tint && "bg-status-warning/12 px-1 py-0.5")}
        >
          <Icon name={props.mark.icon} class="size-3" />
        </View>
      )}
    />
  );
}

function OverviewRow(props: {
  layout: Layout;
  mark?: JSX.Element;
  title: string;
  strong?: boolean;
  plain?: boolean;
  note?: string | null;
  noteClass?: string;
  sub?: string | null;
  end?: JSX.Element | null;
  actions?: JSX.Element;
  onOpen?: () => void;
  testID?: string;
}) {
  const touch = () => props.layout === "mobile";
  const body = () => (
    <>
      <View class="min-h-6 min-w-0 flex-row items-center gap-2">
        <View class="w-4 shrink-0 flex-row justify-center">{props.mark}</View>
        <Text
          class={cx(
            "min-w-0 shrink truncate text-foreground",
            UI_LABEL,
            props.strong ? "font-semibold" : props.plain ? "font-normal" : "font-medium",
          )}
        >
          {props.title}
        </Text>
        {props.note ? <Text class={cx("shrink-0 whitespace-nowrap text-muted-foreground", MICRO, props.noteClass)}>{props.note}</Text> : null}
      </View>
      {props.sub ? (
        <Text accessibilityHint={props.sub} class={cx("truncate ps-6 text-muted-foreground", MICRO)}>
          {props.sub}
        </Text>
      ) : null}
    </>
  );
  const bodyClass = "min-w-0 flex-1 gap-0.5";
  return (
    <View testID={props.testID} class="group min-w-0 flex-row items-center gap-4 rounded-lg px-2 py-1.5">
      {props.onOpen ? (
        <View testID={props.testID ? `${props.testID}-open` : undefined} role="button" accessibilityLabel={props.title} onPress={props.onOpen} class={bodyClass}>
          {body()}
        </View>
      ) : (
        <View class={bodyClass}>{body()}</View>
      )}
      {props.end ? (
        <View class={cx("min-h-6 shrink-0 flex-row items-center gap-3 whitespace-nowrap tabular-nums text-muted-foreground", MICRO)}>
          {props.end}
        </View>
      ) : null}
      {props.actions ? (
        <View class={cx("min-h-6 shrink-0 flex-row items-center gap-1", !touch() && "opacity-70 group-hover:opacity-100 focus-within:opacity-100")}>
          {props.actions}
        </View>
      ) : null}
    </View>
  );
}

function ProjectLabel(props: { label: string; color: string | null }) {
  return (
    <View class="max-w-44 flex-row items-center gap-1.5">
      {props.color ? <View class="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: props.color }} /> : null}
      <Text class="truncate">{props.label}</Text>
    </View>
  );
}

function Section(props: {
  label: string;
  count: string;
  hint?: string;
  action?: JSX.Element | null;
  divider?: boolean;
  sectionRef?: (node: ViewRef) => void;
  testID?: string;
  children: JSX.Element;
}) {
  return (
    <View testID={props.testID} ref={props.sectionRef} class={cx("min-w-0 gap-0.5", props.divider !== false && "border-t border-edge pt-5")}>
      <View class="mb-0.5 min-h-7 flex-row items-center gap-2 px-2">
        <Text role="header" class={cx("font-medium text-foreground", UI_LABEL)}>{props.label}</Text>
        <Text class={cx("tabular-nums text-muted-foreground", UI_LABEL)}>{props.count}</Text>
        {props.hint ? <Text class={cx("min-w-0 truncate text-muted-foreground", MICRO)}>{props.hint}</Text> : null}
        <View class="flex-1" />
        {props.action}
      </View>
      <View>{props.children}</View>
    </View>
  );
}

type BulkItem = { key: string; title: string; reason: string };
type BulkRequest = { title: string; description: string; action: string; items: BulkItem[]; leftOut: BulkItem[] };

function BulkConfirmDialog(props: { request: BulkRequest | null; onSettle: (confirmed: boolean) => void; testID?: string }) {
  const showLeftOut = signal(false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const itemLine = (item: BulkItem) => (
    <View class="min-w-0 flex-row items-baseline gap-2 py-0.5">
      <Text class={cx("min-w-0 flex-1 truncate text-foreground", UI_LABEL)}>{item.title}</Text>
      <Text class={cx("shrink-0 text-muted-foreground", MICRO)}>{item.reason}</Text>
    </View>
  );
  return (
    <Dialog
      open={props.request !== null}
      onOpenChange={(open) => {
        if (open) return;
        showLeftOut.set(false);
        props.onSettle(false);
      }}
    >
      <DialogContent testID={props.testID} class="max-w-md">
        <DialogHeader>
          <DialogTitle>{props.request?.title ?? ""}</DialogTitle>
          <DialogDescription>{props.request?.description ?? ""}</DialogDescription>
        </DialogHeader>
        <ScrollableOverlay outerClass="max-h-64" disableHorizontal>
          {(props.request?.items ?? []).map(itemLine)}
        </ScrollableOverlay>
        {props.request && props.request.leftOut.length > 0 ? (
          <View class="gap-1">
            <View
              testID={part("left-out")}
              role="button"
              accessibilityState={{ expanded: showLeftOut() }}
              onPress={() => showLeftOut.set(!showLeftOut())}
              class={cx("flex-row items-center gap-1 self-start text-muted-foreground hover:text-foreground", MICRO)}
            >
              <Icon name="arrow-right-s" class={cx("size-3.5 transition-transform", showLeftOut() && "rotate-90 rtl:-rotate-90")} />
              <Text>{t("overview.bulk.leftOut", { count: props.request.leftOut.length })}</Text>
            </View>
            {showLeftOut() ? (
              <ScrollableOverlay outerClass="max-h-40" disableHorizontal>
                {props.request.leftOut.map(itemLine)}
              </ScrollableOverlay>
            ) : null}
          </View>
        ) : null}
        <DialogFooter>
          <Button
            testID={part("cancel")}
            size="sm"
            variant="outline"
            label={t("dialog.common.actions.cancel")}
            onPress={() => {
              showLeftOut.set(false);
              props.onSettle(false);
            }}
          />
          <Button
            testID={part("confirm")}
            size="sm"
            label={props.request?.action ?? ""}
            onPress={() => {
              showLeftOut.set(false);
              props.onSettle(true);
            }}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useBulkConfirm(testID?: string) {
  const request = signal<BulkRequest | null>(null);
  let pending: ((confirmed: boolean) => void) | null = null;
  const settle = (confirmed: boolean) => {
    const resolve = pending;
    pending = null;
    request.set(null);
    resolve?.(confirmed);
  };
  const ask = (next: BulkRequest) => {
    pending?.(false);
    return new Promise<boolean>((resolve) => {
      pending = resolve;
      request.set(next);
    });
  };
  return { ask, dialog: <BulkConfirmDialog testID={testID} request={request()} onSettle={settle} /> };
}

type WorkingRow = OverviewSessionSections["working"][number];
type ProjectGroup = { label: string; color: string | null; rows: WorkingRow[]; stalled: number };

const groupByProject = (data: OverviewData, sections: OverviewSessionSections): ProjectGroup[] => {
  const groups = new Map<string, ProjectGroup>();
  for (const row of [...sections.working, ...sections.stalled]) {
    const project = data.projectOf(row.session);
    let group = groups.get(project.label);
    if (!group) {
      group = { label: project.label, color: project.color, rows: [], stalled: 0 };
      groups.set(project.label, group);
    }
    group.rows.push(row);
    if (row.stalled) group.stalled += 1;
  }
  return [...groups.values()].sort((left, right) => right.rows.length - left.rows.length);
};

export type OverviewWaitingPage = { receivedId: string; title: string; senderLabel: string; createdAt: number };
export type OverviewAskingRun = { id: string; name: string; question: string | null; open: () => void };
export type OverviewReviewRequest = { url: string; title: string; number: number; repo: string; directory: string };

const EMPTY_SECTIONS: OverviewSessionSections = { waiting: [], running: [], done: [], working: [], stalled: [] };

const NOT_READY: OverviewData = {
  ready: false,
  failed: false,
  sections: EMPTY_SECTIONS,
  leftOut: [],
  cleanup: [],
  worktreeOf: () => null,
  gitOf: () => null,
  sessionsIn: () => [],
  isWorktreeInUse: () => false,
  projectOf: () => ({ label: "", color: null }),
  machineOf: () => null,
  refreshGit: () => undefined,
};

export type OverviewPageProps = {
  layout: Layout;
  onLeave: () => void;
  data?: OverviewData;
  reviews?: { items: readonly OverviewReviewRequest[]; hasMore: boolean };
  askingRuns?: readonly OverviewAskingRun[];
  waitingPages?: readonly OverviewWaitingPage[];
  openReceivedPage?: (receivedId: string, title: string) => void;
  askedOf?: (session: Session) => string | null;
  openTrackerItem?: (url: string, directory: string | null) => void;
  revealPanelQuestion?: (sessionId: string, directory: string | null) => void;
  markSessionsDone?: (sessions: readonly Session[]) => Promise<readonly Session[]>;
  removeWorktree?: (request: { target: OverviewWorktreeTarget; agreed: OverviewWorktreeLosses; skipTeardown: boolean }) => Promise<OverviewRemoveOutcome>;
  isNothingLost?: (losses: OverviewWorktreeLosses) => boolean;
  worktreeDisplayName?: (target: OverviewWorktreeTarget) => string;
  formatSessionCompactDateLabel?: (time: number) => string;
  testID?: string;
};

export function OverviewPage(props: OverviewPageProps) {
  const { confirm, dialog: confirmDialog } = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") });
  const { ask, dialog: bulkDialog } = useBulkConfirm(props.testID ? `${props.testID}-bulk` : undefined);
  const pending = signal<ReadonlySet<string>>(new Set());
  const reviewsOpen = signal(false);
  const openProjects = signal<ReadonlySet<string>>(new Set());
  const sectionNodes = new Map<SectionId, ViewRef>();
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const data = () => props.data ?? NOT_READY;
  const sections = () => data().sections;
  const mobile = () => props.layout === "mobile";
  const nothingLost = (losses: OverviewWorktreeLosses) => props.isNothingLost?.(losses) ?? false;
  const worktreeName = (target: OverviewWorktreeTarget) =>
    target.worktree.branch?.trim() || (props.worktreeDisplayName ? props.worktreeDisplayName(target) : target.worktree.path);
  const compactDate = (time: number) => props.formatSessionCompactDateLabel?.(time) ?? "";

  const run = async (keys: readonly string[], task: () => Promise<void>) => {
    pending.set(new Set([...untracked(pending), ...keys]));
    try {
      await task();
    } finally {
      const next = new Set(untracked(pending));
      for (const key of keys) next.delete(key);
      pending.set(next);
    }
  };

  const titleOf = (session: Session) => session.title || t("sessions.sidebar.session.untitled");
  const recapOf = (session: Session) => getCurrentSessionAssist(session)?.recap || null;
  const askedOf = (session: Session) => props.askedOf?.(session) ?? null;

  const removalTarget = (session: Session): OverviewWorktree | null => {
    const current = data();
    const entry = current.worktreeOf(session);
    if (!entry || entry.pr !== "merged" || current.isWorktreeInUse(entry.worktree.path)) return null;
    const git = current.gitOf(entry.worktree.path);
    if (!git || !nothingLost(git.losses)) return null;
    const othersInWork = current.sessionsIn(entry.worktree.path).some((other) => other.id !== session.id && !other.parentID && isSessionInWork(other));
    return othersInWork ? null : entry;
  };

  const manyProjects = () => {
    const s = sections();
    const listed = [...s.waiting, ...s.running, ...s.done, ...s.working, ...s.stalled].map((row) => row.session);
    return new Set(listed.map((session) => data().projectOf(session).label)).size > 1;
  };

  const endOf = (session: Session, time?: JSX.Element, project = manyProjects()) => {
    const entry = data().projectOf(session);
    const machine = data().machineOf(session);
    return (
      <>
        {project ? <ProjectLabel label={entry.label} color={entry.color} /> : null}
        {machine ? (
          <View class="max-w-32 flex-row items-center gap-1">
            <Icon name="server" class="size-3 shrink-0" />
            <Text class="truncate">{machine}</Text>
          </View>
        ) : null}
        {time ?? <Text>{compactDate(session.time.updated)}</Text>}
      </>
    );
  };

  const openSession = (session: Session) => {
    const directory = normalizePath(resolveGlobalSessionDirectory(session));
    snapshot(useSessionUIStore).setCurrentSession(session.id, directory ?? undefined);
    props.onLeave();
    props.revealPanelQuestion?.(session.id, directory ?? null);
  };

  const markDone = (rows: readonly Session[]) =>
    run(rows.map((session) => session.id), async () => {
      const failed = (await props.markSessionsDone?.(rows)) ?? rows;
      for (const session of failed) toast.error(t("overview.toast.doneFailed", { title: titleOf(session) }));
    });

  const removeOne = async (target: OverviewWorktreeTarget, agreed: OverviewWorktreeLosses, skipTeardown = false) => {
    const name = worktreeName(target);
    const outcome = props.removeWorktree ? await props.removeWorktree({ target, agreed, skipTeardown }) : null;
    if (!outcome) {
      toast.error(t("overview.toast.removeFailed", { name }));
    } else if (outcome.kind === "removed") {
      toast.success(t("overview.toast.removed", { name }));
    } else if (outcome.kind === "failed") {
      toast.error(t("overview.toast.removeFailed", { name }), { description: outcome.error.message });
    } else {
      toast.info(t(LEFT_AS_IS_KEY[outcome.kind], { name }));
    }
  };

  const removeWorktree = (target: OverviewWorktreeTarget, agreed: OverviewWorktreeLosses) =>
    run([target.worktree.path], async () => {
      await removeOne(target, agreed);
      data().refreshGit();
    });

  const lossLines = (losses: OverviewWorktreeLosses): string[] => {
    const lines: string[] = [];
    if (losses.uncommittedFiles === 1) lines.push(t("overview.losses.uncommittedOne"));
    else if (losses.uncommittedFiles > 1) lines.push(t("overview.losses.uncommittedMany", { count: losses.uncommittedFiles }));
    if (losses.unpushed === true) lines.push(t("overview.losses.unpushed"));
    else if (losses.unpushed === null) lines.push(t("overview.losses.unknown"));
    return lines;
  };

  const removeWithLosses = async (row: OverviewCleanupRow) => {
    const confirmed = await confirm({
      title: t("overview.removeRisky.title", { name: worktreeName(row.facts) }),
      message: [t("overview.removeRisky.message"), ...lossLines(row.losses).map((line) => `• ${line}`)].join("\n"),
      action: t("overview.action.remove"),
      destructive: true,
    });
    if (confirmed) await removeWorktree(row.facts, row.losses);
  };

  const removalTooltip = (target: OverviewWorktreeTarget) => {
    const count = data().sessionsIn(target.worktree.path).length;
    const name = worktreeName(target);
    if (count === 0) return t("overview.action.removeHintNoSessions", { name });
    return count === 1 ? t("overview.action.removeHintOne", { name }) : t("overview.action.removeHintMany", { name, count });
  };

  const openButton = (session: Session, label = t("overview.action.open"), testID?: string) => (
    <Button testID={testID} size="xs" variant="ghost" label={label} onPress={() => openSession(session)} />
  );

  const doneButton = (session: Session, testID?: string) => (
    <Button testID={testID} size="xs" variant="ghost" label={t("overview.action.done")} disabled={pending().has(session.id)} onPress={() => void markDone([session])} />
  );

  const removeButton = (target: OverviewWorktreeTarget, onPress: () => void, variant: "outline" | "ghost" = "outline", testID?: string) => (
    <Tooltip side="top" class="max-w-72" content={removalTooltip(target)}>
      <Button testID={testID} size="xs" variant={variant} label={t("overview.action.remove")} disabled={pending().has(target.worktree.path)} onPress={onPress} />
    </Tooltip>
  );

  const bulkDone = async () => {
    const s = untracked(sections);
    const items = s.done.map((row) => ({ key: row.session.id, title: titleOf(row.session), reason: t(SIGNAL_KEY[row.signal]) }));
    const leftOut = untracked(data).leftOut.map((row) => ({ key: row.session.id, title: titleOf(row.session), reason: row.veto ? t(VETO_KEY[row.veto]) : "" }));
    const confirmed = await ask({
      title: items.length === 1 ? t("overview.bulkDone.titleOne") : t("overview.bulkDone.titleMany", { count: items.length }),
      description: t("overview.bulkDone.description"),
      action: t("overview.action.done"),
      items,
      leftOut,
    });
    if (confirmed) await markDone(s.done.map((row) => row.session));
  };

  const cleanupReason = (row: OverviewCleanupRow) =>
    nothingLost(row.losses)
      ? t(row.kind === "merged" ? "overview.cleanup.merged" : "overview.cleanup.stale")
      : new ListFormat(currentIntlLocale(), { type: "conjunction" }).format(lossLines(row.losses));

  const safeCleanup = () => data().cleanup.filter((row) => nothingLost(row.losses));
  const bulkRemove = async () => {
    const safe = untracked(safeCleanup);
    const asItem = (row: OverviewCleanupRow) => ({ key: row.facts.worktree.path, title: worktreeName(row.facts), reason: cleanupReason(row) });
    const confirmed = await ask({
      title: safe.length === 1 ? t("overview.bulkRemove.titleOne") : t("overview.bulkRemove.titleMany", { count: safe.length }),
      description: t("overview.bulkRemove.description"),
      action: t("overview.action.remove"),
      items: safe.map(asItem),
      leftOut: untracked(data).cleanup.filter((row) => !nothingLost(row.losses)).map(asItem),
    });
    if (!confirmed) return;
    await run(safe.map((row) => row.facts.worktree.path), async () => {
      for (const row of safe) await removeOne(row.facts, row.losses);
    });
    untracked(data).refreshGit();
  };

  const waitingPages = () => props.waitingPages ?? [];
  const waitingPageRows = () =>
    waitingPages().map((page) => {
      const title = page.title || t("chat.sharedPage.untitled");
      return (
        <OverviewRow
          testID={part(`page-${page.receivedId}`)}
          layout={props.layout}
          mark={<RowMark mark={{ icon: "pages", color: "text-status-warning", tint: true }} label={t("chat.sharedPage.status.waiting")} />}
          strong
          title={title}
          sub={t("chat.sharedPage.account.from", { label: page.senderLabel })}
          end={page.createdAt > 0 ? <Text>{Date.now() - page.createdAt < 60_000 ? t("common.relative.justNow") : compactDate(page.createdAt)}</Text> : null}
          onOpen={() => {
            props.onLeave();
            props.openReceivedPage?.(page.receivedId, title);
          }}
        />
      );
    });

  const contentClass = () => cx("mx-auto w-full", mobile() ? "gap-5 px-2 pt-4" : "max-w-[52rem] gap-6 px-8 py-8");
  const sessionsPendingLabel = () =>
    data().failed ? t("sessions.sidebar.group.empty.loadFailed") : t("sessions.sidebar.group.empty.loadingSessions");

  const asking = () => props.askingRuns ?? [];
  const reviews = () => props.reviews ?? { items: [], hasMore: false };
  const waitingCount = () => sections().waiting.length + asking().length + waitingPages().length;
  const workingCount = () => sections().working.length + sections().stalled.length;
  const groups = () => groupByProject(data(), sections());
  const groupOpen = (group: ProjectGroup) => groups().length === 1 || openProjects().has(group.label);
  const toggleGroup = (label: string) => {
    const next = new Set(untracked(openProjects));
    if (!next.delete(label)) next.add(label);
    openProjects.set(next);
  };

  type CountEntry = { id: SectionId; count: number; one: I18nKey; many: I18nKey; dot: string };
  const counts = () =>
    (
      [
        { id: "waiting", count: waitingCount(), one: "overview.count.waitingOne", many: "overview.count.waitingMany", dot: "bg-status-error" },
        { id: "running", count: sections().running.length, one: "overview.count.runningOne", many: "overview.count.runningMany", dot: "bg-status-info" },
        { id: "done", count: sections().done.length, one: "overview.count.doneOne", many: "overview.count.doneMany", dot: "bg-pr-merged" },
        { id: "working", count: workingCount(), one: "overview.count.workingOne", many: "overview.count.workingMany", dot: "bg-muted-foreground" },
        { id: "cleanup", count: data().cleanup.length, one: "overview.count.cleanupOne", many: "overview.count.cleanupMany", dot: "bg-muted-foreground" },
      ] satisfies CountEntry[]
    ).filter((entry) => entry.count > 0);
  const jumpTo = (id: SectionId) => sectionNodes.get(id)?.reveal({ vertical: "start" });
  const sectionRef = (id: SectionId) => (node: ViewRef) => {
    sectionNodes.set(id, node);
  };
  const countText = (entry: CountEntry) => {
    if (entry.count === 1) return template(entry.one);
    switch (entry.id) {
      case "waiting":
        return t("overview.count.waitingMany", { count: entry.count });
      case "running":
        return t("overview.count.runningMany", { count: entry.count });
      case "done":
        return t("overview.count.doneMany", { count: entry.count });
      case "working":
        return t("overview.count.workingMany", { count: entry.count });
      default:
        return t("overview.count.cleanupMany", { count: entry.count });
    }
  };

  const waitingSection = (divider: boolean) => (
    <Section testID={part("waiting")} sectionRef={sectionRef("waiting")} divider={divider} label={t("overview.section.waiting")} count={String(waitingCount())}>
      {sections().waiting.map((row) => {
        const asks = row.reason === "permission" || row.reason === "question";
        return (
          <OverviewRow
            testID={part(`row-${row.session.id}`)}
            layout={props.layout}
            mark={
              row.reason === "finished" ? (
                <SessionActivityIndicator state="unread" tooltip />
              ) : (
                <RowMark mark={WAITING_MARK[row.reason]} label={t(WAITING_KEY[row.reason])} />
              )
            }
            strong
            title={titleOf(row.session)}
            note={NAMED_WAITING.has(row.reason) ? t(WAITING_KEY[row.reason]) : null}
            noteClass={asks ? undefined : WAITING_MARK[row.reason].color}
            sub={row.reason === "question" ? askedOf(row.session) : row.reason === "finished" ? recapOf(row.session) : null}
            end={endOf(row.session)}
            actions={
              <>
                {row.pr?.url ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    label={t("overview.action.openPr")}
                    onPress={() => props.openTrackerItem?.(row.pr?.url ?? "", resolveGlobalSessionDirectory(row.session))}
                  />
                ) : null}
                {openButton(row.session, asks ? t("overview.action.answer") : undefined, part(`open-${row.session.id}`))}
              </>
            }
            onOpen={() => openSession(row.session)}
          />
        );
      })}
      {asking().map((askingRun) => (
        <OverviewRow
          testID={part(`run-${askingRun.id}`)}
          layout={props.layout}
          mark={<RowMark mark={WAITING_MARK.question} label={t("workflows.needsYou.question")} />}
          strong
          title={askingRun.name}
          note={t("workflows.needsYou.question")}
          sub={askingRun.question}
          actions={
            <Button
              size="xs"
              variant="ghost"
              label={t("overview.action.answer")}
              onPress={() => {
                askingRun.open();
                props.onLeave();
              }}
            />
          }
          onOpen={() => {
            askingRun.open();
            props.onLeave();
          }}
        />
      ))}
      {waitingPageRows()}
      {reviews().items.length > 0 ? (
        <>
          <OverviewRow
            testID={part("reviews")}
            layout={props.layout}
            mark={<Icon name="git-pull-request" class="size-3 text-muted-foreground" />}
            plain
            title={t("overview.reviews.summary", { count: reviews().hasMore ? `${reviews().items.length}+` : String(reviews().items.length) })}
            end={<Icon name="arrow-right-s" class={cx("size-4 transition-transform", reviewsOpen() && "rotate-90 rtl:-rotate-90")} />}
            onOpen={() => reviewsOpen.set(!reviewsOpen())}
          />
          {reviewsOpen()
            ? reviews().items.map((request) => (
                <OverviewRow
                  layout={props.layout}
                  title={request.title}
                  end={<Text>{`${request.repo} #${request.number}`}</Text>}
                  onOpen={() => props.openTrackerItem?.(request.url, request.directory)}
                />
              ))
            : null}
        </>
      ) : null}
    </Section>
  );

  const runningSection = (divider: boolean) => (
    <Section testID={part("running")} sectionRef={sectionRef("running")} divider={divider} label={t("overview.section.running")} count={String(sections().running.length)}>
      {sections().running.map((row) => (
        <OverviewRow
          testID={part(`row-${row.session.id}`)}
          layout={props.layout}
          mark={<SessionActivityIndicator state={row.activity} tooltip />}
          title={titleOf(row.session)}
          note={t(ACTIVITY_KEY[row.activity])}
          end={endOf(row.session, <SessionActivityDuration sessionId={row.session.id} running />)}
          actions={openButton(row.session)}
          onOpen={() => openSession(row.session)}
        />
      ))}
    </Section>
  );

  const doneSection = (divider: boolean) => (
    <Section
      testID={part("done")}
      sectionRef={sectionRef("done")}
      divider={divider}
      label={t("overview.section.done")}
      count={String(sections().done.length)}
      action={
        sections().done.length > 1 ? (
          <Button testID={part("done-all")} size="xs" variant="outline" label={t("overview.action.doneAll")} onPress={() => void bulkDone()} />
        ) : null
      }
    >
      {sections().done.map((row) => {
        const target = removalTarget(row.session);
        return (
          <OverviewRow
            testID={part(`row-${row.session.id}`)}
            layout={props.layout}
            mark={<RowMark mark={SIGNAL_MARK[row.signal]} label={t(SIGNAL_KEY[row.signal])} />}
            title={titleOf(row.session)}
            note={t(SIGNAL_KEY[row.signal])}
            noteClass={SIGNAL_MARK[row.signal].color}
            sub={recapOf(row.session)}
            end={endOf(row.session)}
            actions={
              <>
                {doneButton(row.session, part(`done-${row.session.id}`))}
                {target ? removeButton(target, () => void removeWorktree(target, { uncommittedFiles: 0, unpushed: false })) : null}
              </>
            }
            onOpen={() => openSession(row.session)}
          />
        );
      })}
    </Section>
  );

  const workingRow = (row: WorkingRow, project: boolean) => (
    <OverviewRow
      testID={part(`row-${row.session.id}`)}
      layout={props.layout}
      title={titleOf(row.session)}
      plain
      note={row.veto ? t(VETO_KEY[row.veto]) : row.stalled ? t("overview.row.stalled") : null}
      noteClass={row.veto ? "text-status-warning" : undefined}
      end={endOf(row.session, undefined, project)}
      actions={doneButton(row.session, part(`done-${row.session.id}`))}
      onOpen={() => openSession(row.session)}
    />
  );

  const workingSection = (divider: boolean) => (
    <Section testID={part("working")} sectionRef={sectionRef("working")} divider={divider} label={t("overview.section.working")} count={String(workingCount())}>
      {groups().map((group) => {
        const stats = [
          group.rows.length === 1 ? t("overview.count.workingOne") : t("overview.count.workingMany", { count: group.rows.length }),
          ...(group.stalled > 0 ? [group.stalled === 1 ? t("overview.count.stalledOne") : t("overview.count.stalledMany", { count: group.stalled })] : []),
        ];
        return (
          <View>
            {groups().length > 1 ? (
              <OverviewRow
                testID={part(`group-${group.label}`)}
                layout={props.layout}
                mark={<Icon name="arrow-right-s" class={cx("size-4 text-muted-foreground transition-transform", groupOpen(group) && "rotate-90 rtl:-rotate-90")} />}
                title={group.label}
                end={
                  <View class="flex-row items-center gap-3">
                    {stats.map((stat) => (
                      <Text>{stat}</Text>
                    ))}
                  </View>
                }
                onOpen={() => toggleGroup(group.label)}
              />
            ) : null}
            {groupOpen(group) ? <View class={cx(groups().length > 1 && "ps-6")}>{group.rows.map((row) => workingRow(row, false))}</View> : null}
          </View>
        );
      })}
    </Section>
  );

  const cleanupSection = (divider: boolean) => (
    <Section
      testID={part("cleanup")}
      sectionRef={sectionRef("cleanup")}
      divider={divider}
      label={t("overview.section.cleanup")}
      count={String(data().cleanup.length)}
      action={
        safeCleanup().length > 1 ? (
          <Button
            testID={part("remove-all")}
            size="xs"
            variant="outline"
            label={t("overview.action.removeAllCount", { count: safeCleanup().length })}
            onPress={() => void bulkRemove()}
          />
        ) : null
      }
    >
      {data().cleanup.map((row) => {
        const safe = nothingLost(row.losses);
        return (
          <OverviewRow
            testID={part(`cleanup-${row.facts.worktree.path}`)}
            layout={props.layout}
            mark={<Icon name="git-branch" class="size-3 text-muted-foreground" />}
            plain
            title={worktreeName(row.facts)}
            note={cleanupReason(row)}
            noteClass={safe ? (row.kind === "merged" ? "text-pr-merged" : undefined) : "text-status-warning"}
            end={<Text>{row.facts.project.path.split("/").pop() ?? ""}</Text>}
            actions={removeButton(row.facts, () => void (safe ? removeWorktree(row.facts, row.losses) : removeWithLosses(row)), "ghost")}
          />
        );
      })}
    </Section>
  );

  const shownSections = () => {
    const shown: JSX.Element[] = [];
    const add = (render: (divider: boolean) => JSX.Element) => shown.push(render(shown.length > 0));
    if (waitingCount() > 0 || reviews().items.length > 0) add(waitingSection);
    if (sections().running.length > 0) add(runningSection);
    if (sections().done.length > 0) add(doneSection);
    if (workingCount() > 0) add(workingSection);
    if (data().cleanup.length > 0) add(cleanupSection);
    return shown;
  };

  return () => {
    if (!data().ready && waitingPages().length === 0) {
      return (
        <View testID={props.testID} class="h-full flex-1 items-center justify-center">
          <Text class={cx("text-muted-foreground", UI_LABEL)}>{sessionsPendingLabel()}</Text>
        </View>
      );
    }
    if (!data().ready) {
      return (
        <View testID={props.testID} class="h-full flex-1">
          <ScrollableOverlay outerClass="h-full" disableHorizontal>
            <View class={contentClass()}>
              <Section label={t("overview.section.waiting")} count={String(waitingPages().length)} divider={false}>
                {waitingPageRows()}
              </Section>
              <Text class={cx("px-2 text-muted-foreground", UI_LABEL)}>{sessionsPendingLabel()}</Text>
            </View>
          </ScrollableOverlay>
        </View>
      );
    }
    return (
      <View testID={props.testID} class="h-full flex-1">
        <ScrollableOverlay outerClass="h-full" contentClass={mobile() ? "pb-4" : undefined} disableHorizontal>
          <View class={contentClass()}>
            <View testID={part("counts")} class="flex-row flex-wrap items-baseline gap-x-4 gap-y-1 px-2">
              {counts().length === 0 ? (
                <Text class={cx("text-foreground", UI_LABEL)}>{t("overview.count.calm")}</Text>
              ) : (
                counts().map((entry) => (
                  <View
                    testID={part(`count-${entry.id}`)}
                    role="button"
                    accessibilityLabel={countText(entry)}
                    onPress={() => jumpTo(entry.id)}
                    class={cx("flex-row items-center gap-1.5 text-foreground/80 hover:text-foreground", UI_LABEL)}
                  >
                    <View class={cx("size-1.5 shrink-0 rounded-full", entry.dot)} />
                    <Text class="tabular-nums">{countText(entry)}</Text>
                  </View>
                ))
              )}
            </View>
            {shownSections()}
          </View>
        </ScrollableOverlay>
        {confirmDialog}
        {bulkDialog}
      </View>
    );
  };
}

export type OverviewViewProps = Omit<OverviewPageProps, "layout" | "onLeave">;

export function OverviewView(props: OverviewViewProps) {
  const open = select(useUIStore, (state) => state.isOverviewOpen);
  const leave = () => snapshot(useUIStore).setOverviewOpen(false);
  return () =>
    open() ? (
      <View class="absolute inset-0 z-10 bg-background">
        <OverviewPage {...props} layout="page" onLeave={leave} />
      </View>
    ) : null;
}
