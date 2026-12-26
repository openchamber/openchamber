import { cleanup, computed, effect, lifecycle, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import { PROJECT_PLAN_TITLE_MAX_LENGTH } from "@/lib/projectContextApi";
import type { ProjectPlanLink, ProjectPlanProgress, ProjectRef } from "@/lib/projectContextApi";
import { createProjectIdFromPath } from "@/lib/projectId";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import { useUIStore } from "@/stores/useUIStore";

import { cx } from "./class-names";
import { unlessHeldByMenu } from "./dropdown-menu/menu-held-area";
import { Icon } from "./icon";
import { KnowledgeMenu, KnowledgePinToggle, KnowledgeRowContextMenu } from "./knowledge-actions";
import type { KnowledgeMenuItem } from "./knowledge-actions";
import { KnowledgeEntryRefs } from "./knowledge-card";
import { KnowledgeComposer } from "./knowledge-composer";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { select } from "../state/bind";
import { currentIntlLocale, t } from "../lib/i18n";
import { dateToLocaleDateString, dateToLocaleTimeString, formatNumberToLocaleString } from "../lib/i18n/intl";

const REFRESH_INTERVAL_MS = 10_000;
const MICRO = "text-[12px] leading-[17px] text-muted-foreground";
const IMPORT_BUTTON = "size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

const number = (value: number) => formatNumberToLocaleString(value, "en-US", { useGrouping: false });
const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const projectId = (project: ProjectRef) => {
  const path = project.path.trim();
  return path ? createProjectIdFromPath(path) : "";
};

function planDate(timestamp: number) {
  const date = new Date(timestamp);
  const now = new Date();
  return date.toDateString() === now.toDateString()
    ? dateToLocaleTimeString(date, currentIntlLocale(), { hour: "numeric", minute: "2-digit" })
    : dateToLocaleDateString(date, currentIntlLocale(), {
      month: "short",
      day: "numeric",
      year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
    });
}

export function PlanProgressLabel(props: { progress: ProjectPlanProgress; testID?: string }) {
  return () => {
    const { done, total } = props.progress;
    if (done >= total) {
      const label = t("rightSidebar.contextNotesTodo.plans.progress.done");
      return (
        <View testID={props.testID} accessibilityLabel={label} tooltip={rowTooltip(label)} class="shrink-0 flex-row items-center">
          <Icon name="check" class="size-3.5 text-status-success" />
        </View>
      );
    }
    const label = t("rightSidebar.contextNotesTodo.plans.progress.title", { done, total });
    return (
      <View testID={props.testID} class="shrink-0" tooltip={rowTooltip(label)}>
        <Text class={cx(MICRO, "tabular-nums")}>{`${number(done)}/${number(total)}`}</Text>
      </View>
    );
  };
}

type CreateResult =
  | { ok: true; plan: ProjectPlanLink }
  | { ok: false; description?: string };

type ImportResult =
  | { kind: "plan"; title: string; body: string }
  | { kind: "empty" | "cancelled" }
  | { kind: "failed"; description?: string };

export type PlansSectionProps = {
  projectRef: ProjectRef;
  plans: ProjectPlanLink[];
  query: string;
  onOpenPlan: (plan: { id: string; title: string; projectRef: ProjectRef }) => void;
  pinnedPlanIds: ReadonlySet<string>;
  onTogglePinned: (planId: string, pinned: boolean) => Promise<boolean>;
  selectedPlanId: string | null;
  onPlanMoved: (projectId: string, previousId: string, movedId: string) => void;
  createPlan?: (project: ProjectRef, draft: { title: string; body: string }) => Promise<CreateResult>;
  refreshPlans?: (project: ProjectRef, options: { force: true }) => void | Promise<void>;
  readPlanImport?: (request: {
    defaultPath: string;
    fallbackTitle: string;
    filters: { name: string; extensions: string[] }[];
  }) => Promise<ImportResult>;
  planActions?: ReadonlyMap<string, KnowledgeMenuItem[]>;
  movingPlanId?: string | null;
  pendingPlanIds?: ReadonlySet<string>;
  getProjectError?: (project: ProjectRef) => string | null;
  titleMaxLength?: number;
  testID?: string;
};

export function PlansSection(props: PlansSectionProps) {
  const importing = signal(false);
  // React fades the row's meta through `group-has-[[aria-expanded=true]]` while its menu is open; NSH has no `has-[]`.
  const menuOpenFor = signal<string | null>(null);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const registerEntry = KnowledgeEntryRefs();
  let mounted = true;
  cleanup(() => { mounted = false; });

  effect(() => {
    const project = props.projectRef;
    const refresh = props.refreshPlans;
    if (!refresh || lifecycle() !== "active") return;
    const timer = setInterval(() => { void refresh(project, { force: true }); }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  });

  const open = (plan: ProjectPlanLink, projectRef = props.projectRef) => props.onOpenPlan({
    id: plan.id, title: plan.title, projectRef,
  });

  const create = async (title: string) => {
    const target = props.projectRef;
    const result = await props.createPlan?.(target, { title, body: "" });
    if (!result?.ok) {
      toast.error(t("rightSidebar.contextNotesTodo.toast.createPlanFailed"), { description: result?.description });
      return false;
    }
    if (mounted && projectId(untracked(() => props.projectRef)) === projectId(target)) open(result.plan, target);
    return true;
  };

  const importPlan = async () => {
    const read = props.readPlanImport;
    if (!read || importing()) return;
    const target = props.projectRef;
    importing.set(true);
    try {
      const result = await read({
        defaultPath: target.path,
        fallbackTitle: t("rightSidebar.contextNotesTodo.plan.defaultTitle"),
        filters: [
          { name: t("contextTooltips.workspace.plans.filterPlanFiles"), extensions: ["md", "markdown", "txt"] },
          { name: t("contextTooltips.workspace.plans.filterAllFiles"), extensions: ["*"] },
        ],
      });
      switch (result.kind) {
        case "cancelled": return;
        case "empty":
          toast.error(t("rightSidebar.contextNotesTodo.toast.planFileEmpty"));
          return;
        case "failed":
          toast.error(t("rightSidebar.contextNotesTodo.toast.readPlanFileFailed"), { description: result.description });
          return;
        case "plan": {
          const created = await props.createPlan?.(target, { title: result.title, body: result.body });
          if (created?.ok) toast.success(t("rightSidebar.contextNotesTodo.toast.planImported"));
          else toast.error(t("rightSidebar.contextNotesTodo.toast.importPlanFailed"));
        }
      }
    } catch (error) {
      toast.error(t("rightSidebar.contextNotesTodo.toast.readPlanFileFailed"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      importing.set(false);
    }
  };

  const row = (plan: () => ProjectPlanLink) => {
    const planId = untracked(plan).id;
    const id = part(props.testID, `row-${planId}`);
    const pinned = () => props.pinnedPlanIds.has(planId);
    const selected = () => props.selectedPlanId === planId;
    const items = () => props.planActions?.get(planId) ?? [];
    const moving = () => props.movingPlanId === planId;
    const toggle = async () => {
      const project = props.projectRef;
      if (await props.onTogglePinned(planId, !untracked(pinned))) return;
      toast.error(t("rightSidebar.contextNotesTodo.toast.updatePlanFailed"), { description: props.getProjectError?.(project) ?? undefined });
    };
    return (
      <KnowledgeRowContextMenu
        items={items()}
        disabled={moving()}
        render={(children: JSX.Element) => <View testID={id} role="group" accessibilityState={{ selected: selected() }} class={cx("group/knowledge relative flex-row items-center rounded-md", selected() && "bg-interactive-selection/40")}>{children}</View>}
      >
        <View
          ref={(ref) => registerEntry?.(planId, ref)}
          testID={part(id, "open")}
          role="button"
          onPress={() => open(untracked(plan))}
          class={cx(
            "min-h-8 min-w-0 flex-1 flex-row items-center gap-2 rounded-md px-2 py-1 text-start transition-colors",
            selected() ? "text-foreground" : "text-oc-title-rest hover:text-foreground",
          )}
        >
          <Text class="min-w-0 truncate text-[13.5px] leading-[20px]" tooltip={rowTooltip(plan().title)}>{plan().title}</Text>
          {plan().source === "shared" ? <Text class={cx(MICRO, "shrink-0")}>{t("rightSidebar.contextNotesTodo.plans.sharedBadge")}</Text> : null}
          {() => {
            const progress = plan().progress;
            return progress ? <PlanProgressLabel testID={part(id, "progress")} progress={progress} /> : null;
          }}
          <View testID={part(id, "meta")} class={cx(
            "ms-auto shrink-0 flex-row items-center gap-1 transition-opacity",
            !isMobile() && "group-hover/knowledge:opacity-0 group-has-focus-visible/knowledge:opacity-0",
            !isMobile() && menuOpenFor() === planId && "opacity-0",
          )}>
            {pinned() && !isMobile() ? (
              <View accessibilityLabel={t("rightSidebar.contextNotesTodo.pin.attached")} tooltip={rowTooltip(t("rightSidebar.contextNotesTodo.pin.attached"))}>
                <Icon name="pushpin-2-fill" class="size-3 text-muted-foreground" />
              </View>
            ) : null}
            <Text class={MICRO}>{planDate(plan().createdAt)}</Text>
          </View>
        </View>
        <View class={cx(
          "shrink-0 flex-row items-center gap-0.5 pe-1",
          !isMobile() && "pointer-events-none absolute inset-y-0 end-0",
          !isMobile() && unlessHeldByMenu("group-hover/knowledge:pointer-events-auto group-has-focus-visible/knowledge:pointer-events-auto"),
        )}>
          <KnowledgePinToggle testID={part(id, "pin")} pinned={pinned()} onToggle={() => void toggle()} />
          <KnowledgeMenu testID={part(id, "more")} disabled={moving()} items={items()}
            onOpenChange={(open: boolean) => menuOpenFor.set(open ? planId : menuOpenFor() === planId ? null : menuOpenFor())} />
        </View>
      </KnowledgeRowContextMenu>
    );
  };

  const visiblePlans = computed(() => props.plans.filter((plan) => !props.pendingPlanIds?.has(plan.id) && matchesRankQuery([plan.title], props.query)));
  const hasPlans = computed(() => visiblePlans().length > 0);

  return (
    <View testID={props.testID} class="gap-2">
      <KnowledgeComposer
        testID={part(props.testID, "composer")}
        placeholder={t("rightSidebar.contextNotesTodo.plans.newPlaceholder")}
        addLabel={t("rightSidebar.contextNotesTodo.plans.create")}
        maxLength={props.titleMaxLength ?? PROJECT_PLAN_TITLE_MAX_LENGTH}
        projectPath={props.projectRef.path}
        draftKind="plan"
        dictation={false}
        onSubmit={create}
        extraActions={(
          <Tooltip triggerClass="shrink-0" content={<Text>{t("rightSidebar.contextNotesTodo.plans.importFromFile")}</Text>}>
            <TooltipPressable
              testID={part(props.testID, "import")}
              role="button"
              accessibilityLabel={t("rightSidebar.contextNotesTodo.plans.importFromFile")}
              disabled={importing()}
              onPress={() => void importPlan()}
              class={IMPORT_BUTTON}
            >
              <Icon name="upload-2" class="size-3.5" />
            </TooltipPressable>
          </Tooltip>
        )}
      />
      {() => {
        const query = props.query.trim();
        return hasPlans() ? (
          <View role="list">
            <Each of={visiblePlans()} key={(plan) => plan.id}>{(plan) => row(plan)}</Each>
          </View>
        ) : (
          <Text testID={part(props.testID, "empty")} class="px-1 text-[12.5px] leading-[18px] text-muted-foreground">
            {query ? t("rightSidebar.contextNotesTodo.search.noResults", { query }) : t("rightSidebar.contextNotesTodo.plans.empty")}
          </Text>
        );
      }}
    </View>
  );
}
