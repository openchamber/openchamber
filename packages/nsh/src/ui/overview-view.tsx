import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { OverviewData } from "@/components/overview/useOverviewData";
import type { OverviewRemoveOutcome, OverviewWorktreeTarget } from "@/components/overview/overviewActions";
import type { I18nKey } from "@/lib/i18n";
import type { Session } from "@/lib/opencode/model";
import type { OverviewActivity, OverviewDoneSignal, OverviewWaitingReason, OverviewWorktreeLosses } from "@/lib/overview/overviewModel";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SessionActivityDuration } from "./session-activity-duration";
import { SessionActivityIndicator } from "./session-activity-indicator";
import type { Layout, Mark, WorkingRow } from "./overview-model";
import { UI_LABEL, SIGNAL_KEY, VETO_KEY } from "./overview-model";
import { RowMark, OverviewRow, Section } from "./overview-parts";
import { createOverview } from "./overview-state";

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

export type OverviewWaitingPage = { receivedId: string; title: string; senderLabel: string; createdAt: number };
export type OverviewAskingRun = { id: string; name: string; question: string | null; open: () => void };
export type OverviewReviewRequest = { url: string; title: string; number: number; repo: string; directory: string };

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
  const overview = createOverview(props);
  const {
    part, sectionRef, waitingCount, sections, titleOf, askedOf, recapOf, endOf, openButton, openSession, asking, waitingPageRows,
    reviews, reviewsOpen, bulkDone, removalTarget, doneButton, removeButton, removeWorktree, workingCount, groups, groupOpen,
    toggleGroup, data, safeCleanup, bulkRemove, nothingLost, worktreeName, cleanupReason, removeWithLosses, waitingPages,
    sessionsPendingLabel, contentClass, mobile, counts, countText, jumpTo, confirmDialog, bulkDialog,
  } = overview;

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
