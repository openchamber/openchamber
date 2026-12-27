import { Image, platform, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { LoadedSkill } from "@/components/chat/work-status/loadedSkills";
import type { TrackerItemEvent, TrackerItemOpened } from "@/components/sourceBoard/openTrackerItem";
import { getRepositoryThreadRef, isLinkedChange, type LinkedIssue } from "@/lib/linkedIssues";
import type { ProjectPlanLink } from "@/lib/projectContextApi";
import type { SessionKnowledgeSummary } from "@/lib/sessionKnowledgeApi";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { unknownProviderDescriptor, type ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";
import type { RepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { trackerPresentation } from "@/lib/trackers/presentation";

import { t, translate } from "../lib/i18n";
import { customColor, cx, tokenTextClass } from "./class-names";
import { icons } from "./icons";
import { plainToast as toast } from "./toast";
import { TooltipContent, TooltipView } from "./tooltip";
import { useReportWorkStatusPresence } from "./work-status-presence";
import { createWorkStatusImages, type WorkStatusGallery } from "./work-status-images";
import { WorkStatusCollapsibleSection, WorkStatusRow, WorkStatusValue } from "./work-status-primitives";
import { WorkStatusTouch } from "./work-status-touch";

export type WorkStatusLinkedLook = { color: string; reference: string; status: string | null };

export type WorkStatusContextSectionProps = {
  sessionId: string | null;
  directory: string | null;
  isDraft?: boolean;
  linked?: readonly LinkedIssue[];
  urlMatcher?: RepositoryUrlMatcher;
  linkedLooks?: ReadonlyMap<string, WorkStatusLinkedLook>;
  linkedRepository?: (url: string) => string | null;
  trackerNames?: ReadonlyMap<string, string>;
  linkedPlans?: readonly ProjectPlanLink[];
  knowledge?: SessionKnowledgeSummary;
  loadedSkills?: readonly LoadedSkill[];
  skillCount?: number;
  mcpCount?: number;
  images?: WorkStatusGallery;
  canOpenPlans?: boolean;
  onOpenPlan?: (plan: ProjectPlanLink) => void;
  onUnpinNote?: (noteId: string) => void;
  onUnpinPlan?: (planId: string) => void;
  onUnlink?: (entry: LinkedIssue) => Promise<void> | void;
  onOpenLinked?: (entry: LinkedIssue, event: TrackerItemEvent) => TrackerItemOpened | void;
  onCopyLink?: (url: string) => void;
  onOpenSkill?: (skill: LoadedSkill) => "settings" | "file" | void;
  testID?: string;
};

const EMPTY_KNOWLEDGE: SessionKnowledgeSummary = { notes: [], plans: [], memory: { global: 0, project: 0 } };
const NO_MATCHES: RepositoryUrlMatcher = { match: () => null, descriptorOf: unknownProviderDescriptor };
const iconSources = new Map(Object.entries(icons));
const coarsePointer = platform.idiom === "phone" || platform.idiom === "pad";
const SEPARATOR = " · ";
const GLYPH = "size-[0.8125rem] shrink-0 tint-current";
const TOUCH_UNLINK = "min-w-11 items-center justify-center p-2";
const TOUCH_GLYPH = "size-4 shrink-0 tint-current";

export const hasContextSources = ({ linked, linkedPlans, loadedSkills, skillCount = 0, mcpCount = 0, knowledge = EMPTY_KNOWLEDGE }: Pick<WorkStatusContextSectionProps,
  "linked" | "linkedPlans" | "loadedSkills" | "skillCount" | "mcpCount" | "knowledge">): boolean => (
  Boolean(linked?.length || linkedPlans?.length || loadedSkills?.length) || skillCount > 0 || mcpCount > 0
  || knowledge.notes.length > 0 || knowledge.plans.length > 0 || knowledge.memory.global + knowledge.memory.project > 0
);

const isRepositoryEntry = (entry: LinkedIssue): entry is Extract<LinkedIssue, { kind: "issue" | "pull" }> => (
  entry.kind === "issue" || entry.kind === "pull"
);

function IconButton(props: {
  testID?: string;
  label: string;
  icon: string;
  disabled?: boolean;
  class: string;
  iconClass: string;
  glyph?: string;
  onPress: () => void;
}) {
  return (
    <TooltipView
      testID={props.testID}
      role="button"
      focusable
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled === true }}
      disabled={props.disabled}
      onPress={props.onPress}
      tooltip={<TooltipContent side="top" sideOffset={4}><Text>{props.label}</Text></TooltipContent>}
      class={props.class}
    >
      <Image src={iconSources.get(props.icon)} accessibilityElementsHidden class={cx(props.glyph ?? GLYPH, props.iconClass)} />
    </TooltipView>
  );
}

export function WorkStatusContextSection(props: WorkStatusContextSectionProps) {
  const leadingGlyph = WorkStatusTouch() ? TOUCH_GLYPH : GLYPH;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const knowledge = () => props.knowledge ?? EMPTY_KNOWLEDGE;
  const linked = () => props.linked ?? [];
  const linkedPlans = () => props.linkedPlans ?? [];
  const loadedSkills = () => props.loadedSkills ?? [];
  const skillCount = () => props.skillCount ?? 0;
  const mcpCount = () => props.mcpCount ?? 0;
  const matcher = () => props.urlMatcher ?? NO_MATCHES;
  const memoryCount = () => knowledge().memory.global + knowledge().memory.project;
  const pinnedCount = () => knowledge().notes.length + knowledge().plans.length;
  const images = createWorkStatusImages({ gallery: () => props.images, testID: props.testID });
  const present = () => hasContextSources(props) || images.present();

  useReportWorkStatusPresence(() => "context-sources", present);

  const unlink = (entry: LinkedIssue) => {
    if (!props.directory || !props.sessionId) return;
    void Promise.resolve(props.onUnlink?.(entry)).catch(() => {
      toast.error(t("chat.workStatus.linkedIssues.unlinkFailed"));
    });
  };

  const summary = () => {
    const changes = linked().filter(isLinkedChange);
    const prCount = changes.length;
    const terms = new Set<ChangeRequestTerm>(changes.map((entry) => {
      const ref = getRepositoryThreadRef(entry, matcher());
      return ref ? matcher().descriptorOf(ref.provider).terminology.changeRequest : "pullRequest";
    }));
    const changeTerm: ChangeRequestTerm = terms.size === 1 ? [...terms][0] ?? "pullRequest" : "pullRequest";
    const issueCount = linked().length - prCount;
    const plans = linkedPlans().length;
    const parts: string[] = [];
    if (plans > 0) {
      parts.push(plans === 1
        ? t("chat.workStatus.breakdown.planCountSingle", { count: plans })
        : t("chat.workStatus.breakdown.planCountPlural", { count: plans }));
    }
    if (issueCount > 0) {
      parts.push(issueCount === 1
        ? t("chat.workStatus.breakdown.issueCountSingle", { count: issueCount })
        : t("chat.workStatus.breakdown.issueCountPlural", { count: issueCount }));
    }
    if (prCount > 0) {
      parts.push(prCount === 1
        ? translate(changeRequestCopy("chat.workStatus.breakdown.prCountSingle", changeTerm), { count: prCount })
        : translate(changeRequestCopy("chat.workStatus.breakdown.prCountPlural", changeTerm), { count: prCount }));
    }
    if (parts.length === 0 && pinnedCount() > 0) {
      parts.push(pinnedCount() === 1
        ? t("chat.workStatus.breakdown.pinnedKnowledgeSingle", { count: pinnedCount() })
        : t("chat.workStatus.breakdown.pinnedKnowledgePlural", { count: pinnedCount() }));
    }
    if (parts.length === 0) {
      if (skillCount() > 0) {
        parts.push(skillCount() === 1
          ? t("chat.workStatus.breakdown.skillCountSingle", { count: skillCount() })
          : t("chat.workStatus.breakdown.skillCountPlural", { count: skillCount() }));
      }
      if (mcpCount() > 0) {
        parts.push(mcpCount() === 1
          ? t("chat.workStatus.breakdown.mcpCountSingle", { count: mcpCount() })
          : t("chat.workStatus.breakdown.mcpCountPlural", { count: mcpCount() }));
      }
    }
    return parts.join(SEPARATOR);
  };

  const lookOf = (entry: LinkedIssue) => {
    if (entry.kind === "tracker") return props.linkedLooks?.get(entry.id.toLowerCase());
    const ref = getRepositoryThreadRef(entry, matcher());
    return ref ? props.linkedLooks?.get(ref.key) : undefined;
  };
  const identifierOf = (entry: LinkedIssue) => {
    const ref = getRepositoryThreadRef(entry, matcher());
    if (ref) {
      const descriptor = matcher().descriptorOf(ref.provider);
      return ref.thread === "pull" ? formatChangeRequestReference(descriptor, ref.number) : `${descriptor.terminology.issuePrefix}${ref.number}`;
    }
    return isRepositoryEntry(entry) ? `#${entry.number}` : entry.identifier;
  };
  const openLabelOf = (entry: LinkedIssue) => {
    if (entry.kind === "tracker") {
      return t("chat.workStatus.linkedIssues.openTrackerItem", {
        identifier: entry.identifier,
        provider: props.trackerNames?.get(entry.provider) ?? entry.provider,
      });
    }
    if (entry.kind === "guest" || entry.kind === "external") return t("chat.workStatus.linkedIssues.openGuest", { id: entry.identifier });
    const ref = getRepositoryThreadRef(entry, matcher());
    return ref
      ? t("chat.workStatus.linkedIssues.openOnProvider", { reference: identifierOf(entry), provider: matcher().descriptorOf(ref.provider).label })
      : t("chat.workStatus.linkedIssues.openGuest", { id: identifierOf(entry) });
  };
  const linkedIcon = (entry: LinkedIssue): JSX.Element => {
    const color = lookOf(entry)?.color;
    const name = isLinkedChange(entry) ? "git-pull-request" : entry.kind === "tracker" ? trackerPresentation(entry.provider).icon : "record-circle";
    return (
      <Image
        src={iconSources.get(name)}
        accessibilityElementsHidden
        class={cx(leadingGlyph, color ? tokenTextClass(color) : "text-muted-foreground")}
        style={{ tintColor: customColor(color) }}
      />
    );
  };
  const linkedLabel = (entry: LinkedIssue, className?: string): JSX.Element => {
    const look = lookOf(entry);
    const reference = [look?.reference ?? identifierOf(entry), props.linkedRepository?.(entry.url) ?? null, look?.status ?? null]
      .filter(Boolean)
      .join(SEPARATOR);
    return (
      <Text class={className}>
        <Text class={cx("tabular-nums", tokenTextClass(look?.color))} style={{ color: customColor(look?.color) }}>{reference}</Text>
        {entry.title ? `${SEPARATOR}${entry.title}` : null}
      </Text>
    );
  };
  const unpinButton = (testID: string | undefined, unpin: () => void) => (
    <IconButton
      testID={testID}
      label={t("chat.workStatus.breakdown.unpin")}
      icon="pushpin-2-fill"
      disabled={!props.isDraft && (!props.sessionId || !props.directory)}
      class="-m-0.5 shrink-0 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
      iconClass="text-primary"
      glyph={leadingGlyph}
      onPress={unpin}
    />
  );

  const section = () => {
    if (!present()) return null;
    const pinnedPlanIds = new Set(knowledge().plans.map((plan) => plan.id));
    const linkedPlanIds = new Set(linkedPlans().map((plan) => plan.id));
    const pinnedOnlyPlans = knowledge().plans.filter((plan) => !linkedPlanIds.has(plan.id));
    const canOpenPlans = props.canOpenPlans ?? false;
    return (
      <WorkStatusCollapsibleSection
        testID={props.testID}
        id="context-sources"
        title={t("chat.workStatus.section.contextBreakdown")}
        icon="stack"
        summary={summary()}
        pressCoversBody={linkedPlans().length === 0 && linked().length === 0}
      >
        {images.rows}
        {linkedPlans().map((plan, index) => (
          <WorkStatusRow
            testID={part(`plan-${index}`)}
            muted
            leading={pinnedPlanIds.has(plan.id)
              ? unpinButton(part(`plan-${index}-unpin`), () => props.onUnpinPlan?.(plan.id))
              : <Image src={icons["file-text"]} accessibilityElementsHidden class={cx(leadingGlyph, "text-muted-foreground")} />}
            label={plan.title}
            tooltip={plan.title}
            onClick={canOpenPlans ? () => props.onOpenPlan?.(plan) : undefined}
            ariaLabel={t("chat.workStatus.linkedPlans.open", { title: plan.title })}
            value={plan.progress ? (
              plan.progress.done >= plan.progress.total
                ? <WorkStatusValue tone="success">{t("rightSidebar.contextNotesTodo.plans.progress.done")}</WorkStatusValue>
                : <WorkStatusValue tone="muted">{`${plan.progress.done}/${plan.progress.total}`}</WorkStatusValue>
            ) : <WorkStatusValue tone="muted">{t("chat.workStatus.breakdown.pinnedPlan")}</WorkStatusValue>}
          />
        ))}
        {linked().map((entry, index) => (
          <WorkStatusRow
            testID={part(`linked-${index}`)}
            leading={linkedIcon(entry)}
            label={linkedLabel(entry, "min-w-0 shrink truncate")}
            tooltip={entry.title ? linkedLabel(entry) : undefined}
            muted
            onClick={({ modifiers }) => void props.onOpenLinked?.(entry, { metaKey: modifiers.platform, ctrlKey: modifiers.control, shiftKey: modifiers.shift, altKey: modifiers.alt })}
            class="group/linked"
            ariaLabel={openLabelOf(entry)}
            value={(
              <>
                <IconButton
                  testID={part(`linked-${index}-copy`)}
                  label={t("references.link.copy")}
                  icon="link"
                  class={cx(
                    "shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground",
                    coarsePointer ? "p-2" : "hidden group-focus-within/linked:flex group-hover/linked:flex",
                  )}
                  iconClass=""
                  onPress={() => props.onCopyLink?.(entry.url)}
                />
                <IconButton
                  testID={part(`linked-${index}-unlink`)}
                  label={t("chat.workStatus.linkedIssues.unlink")}
                  icon="close"
                  disabled={!props.sessionId || !props.directory}
                  class={cx(
                    "shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground",
                    coarsePointer && TOUCH_UNLINK,
                  )}
                  iconClass=""
                  onPress={() => unlink(entry)}
                />
              </>
            )}
          />
        ))}
        {knowledge().notes.map((note, index) => (
          <WorkStatusRow
            testID={part(`note-${index}`)}
            muted
            leading={unpinButton(part(`note-${index}-unpin`), () => props.onUnpinNote?.(note.id))}
            label={note.body.trim().split("\n")[0] || note.body.trim()}
            value={<WorkStatusValue tone="muted">{t("chat.workStatus.breakdown.pinnedNote")}</WorkStatusValue>}
          />
        ))}
        {pinnedOnlyPlans.map((plan, index) => (
          <WorkStatusRow
            testID={part(`pinned-plan-${index}`)}
            muted
            leading={unpinButton(part(`pinned-plan-${index}-unpin`), () => props.onUnpinPlan?.(plan.id))}
            label={plan.title}
            value={<WorkStatusValue tone="muted">{t("chat.workStatus.breakdown.pinnedPlan")}</WorkStatusValue>}
          />
        ))}
        {loadedSkills().map((skill, index) => (
          <WorkStatusRow
            testID={part(`skill-${index}`)}
            muted
            icon="book"
            label={skill.name}
            tooltip={skill.name}
            onClick={() => props.onOpenSkill?.(skill)}
            ariaLabel={t("chat.workStatus.loadedSkills.open", { name: skill.name })}
          />
        ))}
        {memoryCount() > 0 ? (
          <WorkStatusRow
            testID={part("memory")}
            muted
            label={t("chat.workStatus.breakdown.memory")}
            value={<WorkStatusValue>{memoryCount()}</WorkStatusValue>}
          />
        ) : null}
        <WorkStatusRow
          testID={part("skills")}
          muted
          label={t("chat.workStatus.breakdown.skills")}
          value={<WorkStatusValue>{skillCount()}</WorkStatusValue>}
        />
        <WorkStatusRow
          testID={part("mcp")}
          muted
          label={t("chat.workStatus.breakdown.mcp")}
          value={<WorkStatusValue>{mcpCount()}</WorkStatusValue>}
        />
      </WorkStatusCollapsibleSection>
    );
  };
  return (
    <>
      {section}
      {images.viewer}
    </>
  );
}
