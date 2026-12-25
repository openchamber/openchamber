import { signal, Text, untracked, View, type JSX, type ViewRef } from "nsh";

import type { OverviewWorktreeTarget } from "@/components/overview/overviewActions";
import type { OverviewWorktree } from "@/components/overview/useOverviewData";
import type { I18nKey } from "@/lib/i18n";
import type { Session } from "@/lib/opencode/model";
import type { OverviewCleanupRow, OverviewWorktreeLosses } from "@/lib/overview/overviewModel";
import { normalizePath } from "@/lib/pathNormalization";
import { getCurrentSessionAssist } from "@/lib/sessionAssistMetadata";
import { isSessionInWork } from "@/lib/sessionWorkMetadata";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { currentIntlLocale, t, template } from "../lib/i18n";
import { ListFormat } from "../lib/i18n/intl";
import { snapshot } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { Icon } from "./icon";
import { groupByProject, LEFT_AS_IS_KEY, NOT_READY, SIGNAL_KEY, VETO_KEY, type ProjectGroup, type SectionId } from "./overview-model";
import { OverviewRow, ProjectLabel, RowMark, useBulkConfirm } from "./overview-parts";
import type { OverviewPageProps } from "./overview-view";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

export function createOverview(props: OverviewPageProps) {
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

  return {
    part, sectionRef, waitingCount, sections, titleOf, askedOf, recapOf, endOf, openButton, openSession, asking, waitingPageRows,
    reviews, reviewsOpen, bulkDone, removalTarget, doneButton, removeButton, removeWorktree, workingCount, groups, groupOpen,
    toggleGroup, data, safeCleanup, bulkRemove, nothingLost, worktreeName, cleanupReason, removeWithLosses, waitingPages,
    sessionsPendingLabel, contentClass, mobile, counts, countText, jumpTo, confirmDialog, bulkDialog,
  };
}

export type OverviewState = ReturnType<typeof createOverview>;
