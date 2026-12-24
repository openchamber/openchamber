import { effect, keymap, Overlay, PanResponder, signal, Text, untracked, View, windowSize } from "nsh";
import { Input as BaseInput } from "nsh/base";
import type { JSX, ViewRef } from "nsh";

import { projectPathFromId } from "@/lib/projectId";
import { resolveGuestIconName } from "@/lib/guests/icon";
import {
  createSidebarSectionFromTemplate,
  DEFAULT_PIN_LIST,
  hasSidebarSectionConditions,
  SIDEBAR_SECTION_ACTIVITY,
  SIDEBAR_SECTION_KINDS,
  SIDEBAR_SECTION_LINKS,
  SIDEBAR_SECTION_NAME_MAX,
  SIDEBAR_SECTION_PHRASES_MAX,
  SIDEBAR_SECTION_STATES,
  SIDEBAR_SECTION_TEXT_MAX,
  SIDEBAR_SECTION_WORK_STATES,
  SIDEBAR_SESSION_BATCH_DEFAULT,
  SIDEBAR_SESSION_BATCH_MAX,
  SIDEBAR_SESSION_BATCH_MIN,
} from "@/lib/sidebarSections";
import type {
  BuiltinSidebarSectionId,
  CustomSidebarSection,
  SidebarPinList,
  SidebarSectionActivity,
  SidebarSectionEntry,
  SidebarSectionFilter,
  SidebarSectionTemplate,
} from "@/lib/sidebarSections";

import { Button } from "./button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub } from "./dropdown-menu/dropdown-menu";
import { FLOATING_SHADOW } from "./elevation";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { NumberInput } from "./number-input/number-input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsChipGroup } from "./settings-section";
import { Switch } from "./switch";
import { Tooltip, TooltipPressable } from "./tooltip";
import { direction, t, type I18nKey } from "../lib/i18n";

const BUILTIN_TITLE_KEY = {
  pages: "sessions.sidebar.activity.pagesTitle",
  chats: "sessions.sidebar.activity.chatsTitle",
  pinned: "sessions.sidebar.activity.pinnedTitle",
  work: "sessions.sidebar.work.title",
  projects: "sessions.sidebar.activity.projectsTitle",
} as const satisfies Record<BuiltinSidebarSectionId, I18nKey>;

const TEMPLATE_KEY = {
  recent: "sessions.sidebar.sections.template.recent",
  waiting: "sessions.sidebar.sections.template.waiting",
  running: "sessions.sidebar.sections.template.running",
  prs: "sessions.sidebar.sections.template.prs",
  stalled: "sessions.sidebar.sections.template.stalled",
  today: "sessions.sidebar.sections.template.today",
  projects: "sessions.sidebar.sections.template.projects",
  blank: "sessions.sidebar.sections.template.blank",
} as const satisfies Record<SidebarSectionTemplate, I18nKey>;

const STATE_KEY = {
  running: "sessions.sidebar.sections.state.running",
  "needs-answer": "sessions.sidebar.sections.state.needsAnswer",
  unread: "sessions.sidebar.sections.state.unread",
  failed: "sessions.sidebar.sections.state.failed",
  "looks-done": "sessions.sidebar.sections.state.looksDone",
} as const satisfies Record<SidebarSectionFilter["states"][number], I18nKey>;
const WORK_KEY = {
  "in-work": "sessions.sidebar.sections.work.inWork",
  done: "sessions.sidebar.sections.work.done",
} as const satisfies Record<SidebarSectionFilter["work"][number], I18nKey>;
const KIND_KEY = {
  session: "sessions.sidebar.sections.kind.session",
  lead: "sessions.sidebar.session.leadMark",
  worktree: "sessions.sidebar.sections.kind.worktree",
  space: "sessions.sidebar.sections.kind.space",
  run: "sessions.sidebar.sections.kind.run",
  scheduled: "sessions.sidebar.sections.kind.scheduled",
} as const satisfies Record<SidebarSectionFilter["kinds"][number], I18nKey>;
const LINK_KEY = {
  pr: "sessions.sidebar.sections.link.pr",
  issue: "sessions.sidebar.sections.link.issue",
  tracker: "sessions.sidebar.sections.link.tracker",
  plan: "sessions.sidebar.sections.link.plan",
  goal: "sessions.sidebar.sections.link.goal",
} as const satisfies Record<SidebarSectionFilter["links"][number], I18nKey>;
const ACTIVITY_KEY = {
  any: "sessions.sidebar.sections.activity.any",
  today: "sessions.sidebar.sections.activity.today",
  "two-days": "sessions.sidebar.sections.activity.twoDays",
  week: "sessions.sidebar.sections.activity.week",
  stalled: "sessions.sidebar.sections.activity.stalled",
} as const satisfies Record<SidebarSectionActivity, I18nKey>;

const SECTIONS_PANEL_CLASS = `relative bg-surface-elevated rounded-xl ${FLOATING_SHADOW}`;

const TILE = "bg-oc-tile";
const TILE_INSET = "bg-tile-inset";
const ADD_VALUE_CLASS =
  "h-5 flex-row items-center gap-0.5 rounded border border-dashed border-foreground/24 px-1.5 text-[12px] leading-[17px] text-muted-foreground hover:border-foreground/40 hover:text-foreground";

const toggleIn = <T extends string>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]);

const arrayMove = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

export type SidebarSectionsUiState = {
  managerOpen: boolean;
  draft: CustomSidebarSection | null;
  draftIsNew: boolean;
  draftMatchCount: number | null;
  pagesListOpen: boolean;
};

export type SidebarSectionsActions = {
  canAddSidebarSection: (sections: readonly SidebarSectionEntry[]) => boolean;
  closeSectionsManager: () => void;
  closeSidebarPagesList: () => void;
  commitSectionDraft: () => void;
  deleteSidebarPinList: (id: string) => void;
  deleteSidebarSection: (id: string) => void;
  discardSectionDraft: () => void;
  editSection: (section: CustomSidebarSection, isNew: boolean) => void;
  openSidebarPagesList: () => void;
  saveSidebarPageOrder: (ids: string[]) => void;
  saveSidebarSections: (sections: SidebarSectionEntry[]) => void;
  setSidebarPageHidden: (id: string, hidden: boolean) => void;
  setSidebarSectionHidden: (id: string, hidden: boolean) => void;
  updateSectionDraft: (section: CustomSidebarSection) => void;
};

export type SidebarDisplayState = {
  sections: readonly SidebarSectionEntry[];
  pinLists: readonly SidebarPinList[];
  hiddenSections: readonly string[];
  hiddenPages: readonly string[];
  showChatsSection: boolean;
  showPinnedSection: boolean;
  showWorkSection: boolean;
  keepWorkInPlace: boolean;
  keepPinnedInPlace: boolean;
  pinnedInWork: boolean;
  sessionBatchSize: number | null;
};

export type SidebarDisplayChange =
  | { key: "showChatsSection" | "showPinnedSection" | "showWorkSection" | "keepWorkInPlace" | "keepPinnedInPlace" | "pinnedInWork"; value: boolean }
  | { key: "sessionBatchSize"; value: number };

export type SidebarSectionsProject = { id: string; path: string; label: string };

export type SidebarSectionsFolder = { id: string; name: string; parentId?: string | null };

export type SidebarSectionsPage = { id: string; label: string; icon: string; iconSrc?: string | null };

export type SidebarSectionsManagerProps = {
  anchor?: ViewRef | null;
  pages: boolean;
  ui?: SidebarSectionsUiState;
  actions?: SidebarSectionsActions;
  display?: SidebarDisplayState;
  onDisplayChange?: (change: SidebarDisplayChange) => void;
  sessionWorkEnabled?: boolean;
  projects?: readonly SidebarSectionsProject[];
  foldersByProject?: Readonly<Record<string, readonly SidebarSectionsFolder[]>>;
  arrangedPages?: readonly SidebarSectionsPage[];
  directoryName?: (path: string) => string;
  testID?: string;
};

const CLOSED_UI: SidebarSectionsUiState = { managerOpen: false, draft: null, draftIsNew: false, draftMatchCount: null, pagesListOpen: false };

const EMPTY_DISPLAY: SidebarDisplayState = {
  sections: [],
  pinLists: [],
  hiddenSections: [],
  hiddenPages: [],
  showChatsSection: true,
  showPinnedSection: true,
  showWorkSection: true,
  keepWorkInPlace: false,
  keepPinnedInPlace: false,
  pinnedInWork: false,
  sessionBatchSize: null,
};

const noop = () => undefined;

const NO_ACTIONS: SidebarSectionsActions = {
  canAddSidebarSection: () => false,
  closeSectionsManager: noop,
  closeSidebarPagesList: noop,
  commitSectionDraft: noop,
  deleteSidebarPinList: noop,
  deleteSidebarSection: noop,
  discardSectionDraft: noop,
  editSection: noop,
  openSidebarPagesList: noop,
  saveSidebarPageOrder: noop,
  saveSidebarSections: noop,
  setSidebarPageHidden: noop,
  setSidebarSectionHidden: noop,
  updateSectionDraft: noop,
};

type Model = {
  ui: () => SidebarSectionsUiState;
  actions: () => SidebarSectionsActions;
  display: () => SidebarDisplayState;
  change: (change: SidebarDisplayChange) => void;
  workEnabled: () => boolean;
  projects: () => readonly SidebarSectionsProject[];
  folders: () => Readonly<Record<string, readonly SidebarSectionsFolder[]>>;
  pages: () => readonly SidebarSectionsPage[];
  directoryName: (path: string) => string;
  partID: (part: string) => string | undefined;
};

type ReorderBox = { y: number; height: number };

function createReorder(ids: () => readonly string[], onMove: (from: number, to: number) => void) {
  const boxes = signal(new Map<string, ReorderBox>());
  const drag = signal<{ id: string; dy: number } | null>(null);
  const measure = (id: string, box: ReorderBox) => {
    const current = untracked(boxes).get(id);
    if (current?.y !== box.y || current.height !== box.height) boxes.set(new Map(untracked(boxes)).set(id, box));
  };
  const finish = (id: string, commit: boolean) => {
    const moved = untracked(drag);
    drag.set(null);
    if (!commit || !moved || moved.id !== id) return;
    const measured = untracked(boxes);
    const source = measured.get(id);
    if (!source) return;
    const center = source.y + source.height / 2 + moved.dy;
    let closest = id;
    let distance = Math.abs(moved.dy);
    for (const other of ids()) {
      const box = measured.get(other);
      if (!box) continue;
      const next = Math.abs(center - box.y - box.height / 2);
      if (next < distance) {
        distance = next;
        closest = other;
      }
    }
    const list = ids();
    const from = list.indexOf(id);
    const to = list.indexOf(closest);
    if (from >= 0 && to >= 0 && from !== to) onMove(from, to);
  };
  const handlers = (id: string) =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dy) >= 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderGrant: (_event, gesture) => drag.set({ id, dy: gesture.dy }),
      onPanResponderMove: (_event, gesture) => drag.set({ id, dy: gesture.dy }),
      onPanResponderRelease: () => finish(id, true),
      onPanResponderTerminate: () => finish(id, false),
    }).panHandlers;
  const offset = (id: string) => (drag()?.id === id ? (drag()?.dy ?? 0) : undefined);
  return { measure, handlers, offset };
}

function SortableRow(props: {
  id: string;
  reorder: ReturnType<typeof createReorder>;
  class: string;
  testID?: string;
  children?: JSX.Element;
}) {
  const handlers = props.reorder.handlers(props.id);
  return (
    <View
      testID={props.testID}
      {...handlers}
      onLayout={({ bounds }) => props.reorder.measure(props.id, { y: bounds.origin.y, height: bounds.size.height })}
      class={`${props.class} ${props.reorder.offset(props.id) === undefined ? "" : `${TILE} relative z-10`}`}
      style={{ transform: props.reorder.offset(props.id) === undefined ? undefined : [{ translateY: props.reorder.offset(props.id) ?? 0 }] }}
    >
      {props.children}
    </View>
  );
}

function IconButton(props: { label: string; icon: "edit" | "delete-bin" | "arrow-left-s" | "close"; iconClass?: string; class?: string; testID?: string; onPress: () => void }) {
  return (
    <Button testID={props.testID} variant="ghost" size="icon" class={`size-6 ${props.class ?? ""}`} accessibilityLabel={props.label} onPress={props.onPress}>
      <Icon name={props.icon} class={props.iconClass ?? "size-3.5"} />
    </Button>
  );
}

function SectionChip(props: { on: boolean; set: (on: boolean) => void; label: string; hint: string; testID?: string }) {
  return (
    <Tooltip side="top" content={props.hint}>
      <TooltipPressable
        testID={props.testID}
        role="button"
        accessibilityLabel={props.label}
        accessibilityState={{ pressed: props.on }}
        onPress={() => props.set(!props.on)}
        class={`h-5 shrink-0 flex-row items-center gap-1 rounded px-1.5 text-[12px] leading-[17px] ${props.on ? `${TILE_INSET} text-foreground` : `${TILE} text-muted-foreground hover:text-foreground`}`}
      >
        <Icon name={props.on ? "check" : "add"} class="size-3" />
        <Text>{props.label}</Text>
      </TooltipPressable>
    </Tooltip>
  );
}

function SectionRow(props: { entry: SidebarSectionEntry; model: Model; reorder: ReturnType<typeof createReorder> }) {
  const { model } = props;
  const entry = props.entry;
  const display = model.display;
  const name = () => (entry.kind === "builtin" ? t(BUILTIN_TITLE_KEY[entry.id]) : entry.name);
  const visibility = (): { shown: boolean; set: (shown: boolean) => void } | null => {
    if (entry.kind === "custom" || entry.id === "pages") {
      return { shown: !display().hiddenSections.includes(entry.id), set: (shown) => model.actions().setSidebarSectionHidden(entry.id, !shown) };
    }
    if (entry.id === "chats") return { shown: display().showChatsSection, set: (shown) => model.change({ key: "showChatsSection", value: shown }) };
    if (entry.id === "pinned") return { shown: display().showPinnedSection, set: (shown) => model.change({ key: "showPinnedSection", value: shown }) };
    if (entry.id === "work" && model.workEnabled()) return { shown: display().showWorkSection, set: (shown) => model.change({ key: "showWorkSection", value: shown }) };
    return null;
  };
  const inPlace = (): { keep: boolean; set: (keep: boolean) => void } | null => {
    if (entry.kind === "builtin" && entry.id === "work" && display().showWorkSection) {
      return { keep: display().keepWorkInPlace, set: (keep) => model.change({ key: "keepWorkInPlace", value: keep }) };
    }
    if (entry.kind === "builtin" && entry.id === "pinned" && display().showPinnedSection) {
      return { keep: display().keepPinnedInPlace, set: (keep) => model.change({ key: "keepPinnedInPlace", value: keep }) };
    }
    return null;
  };
  const inWork = () =>
    entry.kind === "builtin" && entry.id === "pinned" && model.workEnabled()
      ? { keep: display().pinnedInWork, set: (keep: boolean) => model.change({ key: "pinnedInWork", value: keep }) }
      : null;
  const rowID = (part?: string) => model.partID(part ? `section-${entry.id}-${part}` : `section-${entry.id}`);
  return () => {
    if (entry.kind === "builtin" && entry.id === "work" && !model.workEnabled()) return null;
    const shown = visibility();
    const place = inPlace();
    const work = inWork();
    return (
      <SortableRow id={entry.id} reorder={props.reorder} testID={rowID()} class="flex-col rounded-md">
        <View class="min-h-8 flex-row items-center gap-1.5 py-1 ps-2 pe-1">
          <Text testID={rowID("name")} class={`min-w-0 flex-1 truncate text-[13.5px] leading-[20px] ${shown?.shown === false ? "text-muted-foreground" : "text-foreground"}`}>
            {name()}
          </Text>
          {entry.kind === "builtin" && entry.id === "pages" ? (
            <IconButton testID={rowID("choose-pages")} label={t("sessions.sidebar.sections.choosePages")} icon="edit" onPress={() => model.actions().openSidebarPagesList()} />
          ) : null}
          {entry.kind === "custom" ? (
            <>
              <IconButton testID={rowID("edit")} label={t("sessions.sidebar.sections.edit", { name: name() })} icon="edit" onPress={() => model.actions().editSection(entry, false)} />
              <IconButton testID={rowID("delete")} label={t("sessions.sidebar.sections.delete", { name: name() })} icon="delete-bin" onPress={() => model.actions().deleteSidebarSection(entry.id)} />
            </>
          ) : null}
          {work ? (
            <SectionChip testID={rowID("in-work")} on={work.keep} set={work.set} label={t("sessions.sidebar.sections.alsoInWorkShort")} hint={t("sessions.sidebar.sections.alsoInWork")} />
          ) : null}
          {place ? (
            <SectionChip testID={rowID("in-projects")} on={place.keep} set={place.set} label={t("sessions.sidebar.sections.alsoInProjectsShort")} hint={t("sessions.sidebar.sections.alsoInProjects")} />
          ) : null}
          {shown ? (
            <Switch testID={rowID("show")} size="sm" checked={shown.shown} onChange={shown.set} label={t("sessions.sidebar.sections.show", { name: name() })} />
          ) : null}
        </View>
      </SortableRow>
    );
  };
}

const SECTION_PRESETS = ["recent", "waiting", "running", "prs", "stalled", "today"] as const satisfies readonly SidebarSectionTemplate[];

function SessionBatchSizeRow(props: { model: Model }) {
  const label = () => t("sessions.sidebar.sections.batchSize");
  return (
    <View class="flex-row items-center gap-2 ps-2 pe-1">
      <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] text-foreground">{label()}</Text>
      <NumberInput
        testID={props.model.partID("batch-size")}
        label={label()}
        value={props.model.display().sessionBatchSize ?? SIDEBAR_SESSION_BATCH_DEFAULT}
        min={SIDEBAR_SESSION_BATCH_MIN}
        max={SIDEBAR_SESSION_BATCH_MAX}
        class="h-7 w-24"
        deferExternalValueWhileFocused
        onValueChange={(next) => props.model.change({ key: "sessionBatchSize", value: next })}
      />
    </View>
  );
}

function SectionList(props: { pages: boolean; model: Model }) {
  const { model } = props;
  const sections = () => model.display().sections;
  const reorder = createReorder(
    () => sections().map((entry) => entry.id),
    (from, to) => model.actions().saveSidebarSections(arrayMove(sections(), from, to)),
  );
  const create = (template: SidebarSectionTemplate, name: string) => model.actions().editSection(createSidebarSectionFromTemplate(template, name), true);
  return (
    <ScrollableOverlay outerClass="shrink" class="min-h-0 shrink" contentClass="flex-col gap-3 p-3" fillContainer={false} disableHorizontal>
      <View class="flex-row items-center justify-between gap-2">
        <Text class="text-[13.5px] leading-[20px] font-medium text-foreground">{t("sessions.sidebar.sections.title")}</Text>
        <DropdownMenu
          testID={model.partID("new-menu")}
          align="end"
          contentClass="min-w-[180px]"
          trigger={
            <Button testID={model.partID("new")} variant="outline" size="xs" class="px-1.5" accessibilityLabel={t("sessions.sidebar.sections.new")} disabled={!model.actions().canAddSidebarSection(sections())}>
              <Icon name="add" class="size-3.5" />
              <Text>{t("sessions.sidebar.sections.new")}</Text>
              <Icon name="arrow-down-s" class="size-3.5 text-muted-foreground" />
            </Button>
          }
        >
          {SECTION_PRESETS.map((preset) => (
            <DropdownMenuItem testID={model.partID(`template-${preset}`)} label={t(TEMPLATE_KEY[preset])} onSelect={() => create(preset, t(TEMPLATE_KEY[preset]))} />
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem testID={model.partID("template-projects")} label={t(TEMPLATE_KEY.projects)} onSelect={() => create("projects", t(TEMPLATE_KEY.projects))} />
          <DropdownMenuItem testID={model.partID("template-blank")} label={t(TEMPLATE_KEY.blank)} onSelect={() => create("blank", t("sessions.sidebar.sections.customName"))} />
        </DropdownMenu>
      </View>
      <View class="flex-col gap-0.5">
        {sections().map((entry) =>
          entry.kind === "builtin" && entry.id === "pages" && !props.pages ? null : <SectionRow entry={entry} model={model} reorder={reorder} />,
        )}
      </View>
      <Text class="text-[12px] leading-[17px] text-muted-foreground">{t("sessions.sidebar.sections.orderHint")}</Text>
      <SessionBatchSizeRow model={model} />
      {model.display().pinLists.length > 0 ? (
        <View class="flex-col gap-0.5">
          <Text class="text-[12px] leading-[17px] text-muted-foreground">{t("sessions.sidebar.sections.pinLists")}</Text>
          {model.display().pinLists.map((list) => (
            <View testID={model.partID(`pin-list-${list.id}`)} class="flex-row items-center gap-2 rounded-md px-1 py-1">
              <Icon name="pushpin" class="size-3.5 shrink-0 text-muted-foreground" />
              <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px]">{list.name}</Text>
              <IconButton
                testID={model.partID(`pin-list-${list.id}-delete`)}
                label={t("sessions.sidebar.sections.deletePinList", { name: list.name })}
                icon="delete-bin"
                onPress={() => model.actions().deleteSidebarPinList(list.id)}
              />
            </View>
          ))}
        </View>
      ) : null}
    </ScrollableOverlay>
  );
}

function PageList(props: { model: Model }) {
  const { model } = props;
  const pages = () => model.pages();
  const reorder = createReorder(
    () => pages().map((page) => page.id),
    (from, to) => model.actions().saveSidebarPageOrder(arrayMove(pages().map((page) => page.id), from, to)),
  );
  return (
    <ScrollableOverlay outerClass="shrink" class="min-h-0 shrink" contentClass="flex-col gap-3 p-3" fillContainer={false} disableHorizontal>
      <View class="flex-row items-center gap-1">
        <IconButton testID={model.partID("pages-back")} label={t("sessions.sidebar.sections.back")} icon="arrow-left-s" iconClass="size-4" onPress={() => model.actions().closeSidebarPagesList()} />
        <Text class="text-[13.5px] leading-[20px] font-medium text-foreground">{t("sessions.sidebar.activity.pagesTitle")}</Text>
      </View>
      <View class="flex-col gap-0.5">
        {pages().map((page) => {
          const shown = () => !model.display().hiddenPages.includes(page.id);
          return (
            <SortableRow id={page.id} reorder={reorder} testID={model.partID(`page-${page.id}`)} class="min-h-7 flex-row items-center gap-1.5 rounded-md py-0.5 ps-2 pe-1">
              <View class="size-3.5 shrink-0 items-center justify-center text-muted-foreground">
                <GuestIcon icon={resolveGuestIconName(page.icon)} iconSrc={page.iconSrc ?? undefined} class="size-3.5" />
              </View>
              <Text class={`min-w-0 flex-1 truncate text-[13.5px] leading-[20px] ${shown() ? "text-foreground" : "text-muted-foreground"}`}>{page.label}</Text>
              <Switch
                testID={model.partID(`page-${page.id}-show`)}
                size="sm"
                checked={shown()}
                onChange={(next) => model.actions().setSidebarPageHidden(page.id, !next)}
                label={t("sessions.sidebar.sections.show", { name: page.label })}
              />
            </SortableRow>
          );
        })}
      </View>
      <Text class="text-[12px] leading-[17px] text-muted-foreground">{t("sessions.sidebar.sections.orderHint")}</Text>
    </ScrollableOverlay>
  );
}

type ConditionCategory = "text" | "states" | "work" | "pins" | "kinds" | "links" | "projectIds" | "folders" | "activity";
type ConditionOption = { value: string; label: string };

const CATEGORY_KEY = {
  text: "sessions.sidebar.sections.category.text",
  states: "sessions.sidebar.sections.category.state",
  work: "sessions.sidebar.sections.category.work",
  pins: "sessions.sidebar.sections.category.pins",
  kinds: "sessions.sidebar.sections.category.kind",
  links: "sessions.sidebar.sections.category.links",
  projectIds: "sessions.sidebar.sections.category.projects",
  folders: "sessions.sidebar.sections.category.folders",
  activity: "sessions.sidebar.sections.category.activity",
} as const satisfies Record<ConditionCategory, I18nKey>;

const TIME_CATEGORIES: readonly ConditionCategory[] = ["text", "states", "work", "pins", "kinds", "links", "projectIds", "folders", "activity"];

const conditionValues = (filter: SidebarSectionFilter, category: ConditionCategory): readonly string[] => {
  if (category === "activity") return filter.activity === "any" ? [] : [filter.activity];
  if (category === "text") return filter.text;
  return filter[category];
};

const toggleCondition = (filter: SidebarSectionFilter, category: Exclude<ConditionCategory, "text">, value: string): SidebarSectionFilter => {
  if (category === "activity") {
    const activity = SIDEBAR_SECTION_ACTIVITY.find((entry) => entry === value) ?? "any";
    return { ...filter, activity: filter.activity === activity ? "any" : activity };
  }
  if (category === "states") {
    const state = SIDEBAR_SECTION_STATES.find((entry) => entry === value);
    return state ? { ...filter, states: toggleIn(filter.states, state) } : filter;
  }
  if (category === "work") {
    const work = SIDEBAR_SECTION_WORK_STATES.find((entry) => entry === value);
    return work ? { ...filter, work: toggleIn(filter.work, work) } : filter;
  }
  if (category === "kinds") {
    const kind = SIDEBAR_SECTION_KINDS.find((entry) => entry === value);
    return kind ? { ...filter, kinds: toggleIn(filter.kinds, kind) } : filter;
  }
  if (category === "links") {
    const link = SIDEBAR_SECTION_LINKS.find((entry) => entry === value);
    return link ? { ...filter, links: toggleIn(filter.links, link) } : filter;
  }
  return { ...filter, [category]: toggleIn(filter[category], value) };
};

const clearCondition = (filter: SidebarSectionFilter, category: ConditionCategory): SidebarSectionFilter => {
  if (category === "activity") return { ...filter, activity: "any" };
  if (category === "text") return { ...filter, text: [] };
  return { ...filter, [category]: [] };
};

function ValueChip(props: { label: string; removeLabel: string; testID?: string; onRemove: () => void }) {
  return (
    <View testID={props.testID} class={`${TILE_INSET} h-5 min-w-0 max-w-full flex-row items-center gap-0.5 rounded ps-1.5 text-[12px] leading-[17px] text-foreground`}>
      <Text class="min-w-0 truncate">{props.label}</Text>
      <View
        testID={props.testID ? `${props.testID}-remove` : undefined}
        role="button"
        accessibilityLabel={props.removeLabel}
        onPress={props.onRemove}
        class="size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
      >
        <Icon name="close" class="size-3" />
      </View>
    </View>
  );
}

function SectionEditor(props: { model: Model }) {
  const { model } = props;
  const initial = untracked(() => model.ui().draft);
  const draft = () => model.ui().draft ?? initial;
  const phraseDraft = signal<string | null>(null);
  const byProjects = () => draft()?.grouping === "project";
  const update = (section: CustomSidebarSection) => model.actions().updateSectionDraft(section);

  const optionsOf = (category: ConditionCategory): readonly ConditionOption[] => {
    switch (category) {
      case "states":
        return SIDEBAR_SECTION_STATES.map((value) => ({ value, label: t(STATE_KEY[value]) }));
      case "work":
        return SIDEBAR_SECTION_WORK_STATES.map((value) => ({ value, label: t(WORK_KEY[value]) }));
      case "pins":
        return [{ value: DEFAULT_PIN_LIST, label: t("sessions.sidebar.activity.pinnedTitle") }, ...model.display().pinLists.map((list) => ({ value: list.id, label: list.name }))];
      case "kinds":
        return SIDEBAR_SECTION_KINDS.map((value) => ({ value, label: t(KIND_KEY[value]) }));
      case "links":
        return SIDEBAR_SECTION_LINKS.map((value) => ({ value, label: t(LINK_KEY[value]) }));
      case "projectIds":
        return model.projects().map((project) => ({ value: project.id, label: project.label }));
      case "folders":
        return model.projects().flatMap((project) =>
          (model.folders()[project.path] ?? [])
            .filter((folder) => !folder.parentId)
            .map((folder) => ({ value: folder.id, label: `${project.label} / ${folder.name}` })),
        );
      case "activity":
        return SIDEBAR_SECTION_ACTIVITY.filter((value) => value !== "any").map((value) => ({ value, label: t(ACTIVITY_KEY[value]) }));
      case "text":
        return [];
    }
  };

  const order = signal<readonly ConditionCategory[]>(
    initial ? TIME_CATEGORIES.filter((category) => conditionValues(initial.filter, category).length > 0) : [],
  );
  const placeCondition = (category: ConditionCategory, asks: boolean) => {
    const current = untracked(order);
    if (!asks) order.set(current.filter((entry) => entry !== category));
    else if (!current.includes(category)) order.set([...current, category]);
  };
  const toggle = (category: Exclude<ConditionCategory, "text">, value: string) => {
    const section = untracked(draft);
    if (!section) return;
    const filter = toggleCondition(section.filter, category, value);
    placeCondition(category, conditionValues(filter, category).length > 0);
    update({ ...section, filter });
  };
  const removeCondition = (category: ConditionCategory) => {
    const section = untracked(draft);
    if (!section) return;
    placeCondition(category, false);
    if (category === "text") phraseDraft.set(null);
    update({ ...section, filter: clearCondition(section.filter, category) });
  };
  const isShown = (category: ConditionCategory) => {
    const section = draft();
    if (!section) return false;
    return byProjects() || conditionValues(section.filter, category).length > 0 || (category === "text" && phraseDraft() !== null);
  };
  const categories = (): readonly ConditionCategory[] => (byProjects() ? ["projectIds"] : TIME_CATEGORIES);
  const shown = () =>
    byProjects() ? categories() : [...order().filter(isShown), ...categories().filter((category) => isShown(category) && !order().includes(category))];
  const addable = () =>
    byProjects() ? [] : categories().filter((category) => !isShown(category) && (category !== "folders" || optionsOf(category).length > 0));
  const name = () => draft()?.name.trim() ?? "";
  const hasConditions = () => {
    const section = draft();
    if (!section) return false;
    return byProjects() ? section.filter.projectIds.length > 0 : hasSidebarSectionConditions(section.filter);
  };
  const countLabel = () => {
    if (!hasConditions()) return byProjects() ? t("sessions.sidebar.sections.needsProjects") : t("sessions.sidebar.sections.needsCondition");
    const count = model.ui().draftMatchCount;
    if (count === null) return null;
    if (byProjects()) return count === 1 ? t("sessions.sidebar.sections.matchProjectsSingle", { count }) : t("sessions.sidebar.sections.matchProjectsPlural", { count });
    return count === 1 ? t("sessions.sidebar.sections.matchWorksSingle", { count }) : t("sessions.sidebar.sections.matchWorksPlural", { count });
  };
  const commitPhrase = () => {
    const section = untracked(draft);
    if (!section) return;
    const phrase = (untracked(phraseDraft) ?? "").trim().slice(0, SIDEBAR_SECTION_TEXT_MAX);
    const phrases = phrase && !section.filter.text.includes(phrase) ? [...section.filter.text, phrase].slice(0, SIDEBAR_SECTION_PHRASES_MAX) : section.filter.text;
    phraseDraft.set(null);
    placeCondition("text", phrases.length > 0);
    if (phrases !== section.filter.text) update({ ...section, filter: { ...section.filter, text: phrases } });
  };
  const cancelPhrase = () => {
    phraseDraft.set(null);
    placeCondition("text", (untracked(draft)?.filter.text.length ?? 0) > 0);
  };
  effect(() => {
    if (phraseDraft() === null) return;
    return keymap.bind("escape", cancelPhrase, { when: "always", overFocused: true });
  });
  const removePhrase = (phrase: string) => {
    const section = untracked(draft);
    if (!section) return;
    const phrases = section.filter.text.filter((entry) => entry !== phrase);
    placeCondition("text", phrases.length > 0 || untracked(phraseDraft) !== null);
    update({ ...section, filter: { ...section.filter, text: phrases } });
  };
  const submit = () => {
    if (name() && hasConditions()) model.actions().commitSectionDraft();
  };
  const optionItems = (category: Exclude<ConditionCategory, "text">) => {
    const values = conditionValues(draft()?.filter ?? clearCondition(EMPTY_FILTER, category), category);
    return optionsOf(category).map((option) => (
      <DropdownMenuItem
        testID={model.partID(`option-${category}-${option.value}`)}
        accessibilityLabel={option.label}
        closeOnSelect={category === "activity"}
        onSelect={() => toggle(category, option.value)}
        class="justify-between gap-3"
      >
        <Text class="min-w-0 truncate">{option.label}</Text>
        {values.includes(option.value) ? <Icon name="check" class="size-4 shrink-0 text-primary" /> : null}
      </DropdownMenuItem>
    ));
  };

  const textCondition = (section: CustomSidebarSection) => {
    const textLabel = t(CATEGORY_KEY.text);
    return (
      <View testID={model.partID("condition-text")} class={`${TILE} flex-row items-start gap-2 rounded-md py-1.5 ps-2.5 pe-1`}>
        <View class="h-6 shrink-0 justify-center">
          <Text class="text-[13.5px] leading-[20px] text-muted-foreground">{textLabel}</Text>
        </View>
        <View class="min-w-0 flex-1 flex-row flex-wrap items-center gap-1 py-0.5">
          {section.filter.text.map((phrase) => (
            <ValueChip
              testID={model.partID(`phrase-${phrase}`)}
              label={phrase}
              removeLabel={t("sessions.sidebar.sections.removeCondition", { name: phrase })}
              onRemove={() => removePhrase(phrase)}
            />
          ))}
          {phraseDraft() !== null ? (
            <BaseInput
              testID={model.partID("phrase-input")}
              autoFocus
              value={phraseDraft() ?? ""}
              maxLength={SIDEBAR_SECTION_TEXT_MAX}
              placeholder={t("sessions.sidebar.sections.textPlaceholder")}
              accessibilityLabel={textLabel}
              onChange={({ value }) => phraseDraft.set(value)}
              onSubmit={commitPhrase}
              onBlur={commitPhrase}
              class="h-5 min-w-24 flex-1 bg-transparent px-1 text-[12px] leading-[17px] text-foreground placeholder:text-muted-foreground"
            />
          ) : section.filter.text.length < SIDEBAR_SECTION_PHRASES_MAX ? (
            <View testID={model.partID("add-phrase")} role="button" accessibilityLabel={t("sessions.sidebar.sections.addValue")} onPress={() => phraseDraft.set("")} class={ADD_VALUE_CLASS}>
              <Icon name="add" class="size-3" />
              <Text>{t("sessions.sidebar.sections.addValue")}</Text>
            </View>
          ) : null}
        </View>
        <IconButton
          testID={model.partID("condition-text-remove")}
          class="shrink-0"
          label={t("sessions.sidebar.sections.removeCondition", { name: textLabel })}
          icon="close"
          onPress={() => removeCondition("text")}
        />
      </View>
    );
  };

  const optionCondition = (section: CustomSidebarSection, category: Exclude<ConditionCategory, "text">) => {
    const values = conditionValues(section.filter, category);
    const options = optionsOf(category);
    const categoryLabel = t(CATEGORY_KEY[category]);
    const addLabel = byProjects() && values.length === 0 ? t("sessions.sidebar.sections.chooseProjects") : t("sessions.sidebar.sections.addValue");
    return (
      <View testID={model.partID(`condition-${category}`)} class={`${TILE} flex-row items-start gap-2 rounded-md py-1.5 ps-2.5 pe-1`}>
        <View class="h-6 shrink-0 justify-center">
          <Text class="text-[13.5px] leading-[20px] text-muted-foreground">{categoryLabel}</Text>
        </View>
        <View class="min-w-0 flex-1 flex-row flex-wrap items-center gap-1 py-0.5">
          {values.map((value) => {
            const path = projectPathFromId(value);
            const label = options.find((option) => option.value === value)?.label ?? (path ? model.directoryName(path) : value);
            return (
              <ValueChip
                testID={model.partID(`value-${category}-${value}`)}
                label={label}
                removeLabel={t("sessions.sidebar.sections.removeCondition", { name: label })}
                onRemove={() => toggle(category, value)}
              />
            );
          })}
          {category !== "activity" && options.some((option) => !values.includes(option.value)) ? (
            <DropdownMenu
              testID={model.partID(`add-${category}-menu`)}
              side="bottom"
              align="start"
              contentClass="max-h-[320px] min-w-[200px]"
              trigger={
                <View testID={model.partID(`add-${category}`)} role="button" accessibilityLabel={addLabel} class={ADD_VALUE_CLASS}>
                  <Icon name="add" class="size-3" />
                  <Text>{addLabel}</Text>
                </View>
              }
            >
              {optionItems(category)}
            </DropdownMenu>
          ) : null}
        </View>
        {!byProjects() ? (
          <IconButton
            testID={model.partID(`condition-${category}-remove`)}
            class="shrink-0"
            label={t("sessions.sidebar.sections.removeCondition", { name: categoryLabel })}
            icon="close"
            onPress={() => removeCondition(category)}
          />
        ) : null}
      </View>
    );
  };

  const switchRow = (label: string, checked: boolean, onChange: (next: boolean) => void, testID?: string) => (
    <View class="flex-row items-center gap-2">
      <Text class="flex-1 text-[13.5px] leading-[20px]">{label}</Text>
      <Switch testID={testID} size="sm" checked={checked} onChange={onChange} label={label} />
    </View>
  );

  return () => {
    const section = draft();
    if (!section) return null;
    return (
      <View class="min-h-0 shrink flex-col">
        <ScrollableOverlay outerClass="shrink" class="min-h-0 shrink" contentClass="flex-col gap-3 p-3" fillContainer={false} disableHorizontal>
          <View class="flex-row items-center gap-1">
            <IconButton testID={model.partID("editor-back")} label={t("sessions.sidebar.sections.back")} icon="arrow-left-s" iconClass="size-4" onPress={() => model.actions().discardSectionDraft()} />
            <Text testID={model.partID("editor-title")} class="text-[13.5px] leading-[20px] font-medium text-foreground">
              {model.ui().draftIsNew ? t("sessions.sidebar.sections.newTitle") : t("sessions.sidebar.sections.editTitle")}
            </Text>
          </View>
          <Input
            testID={model.partID("name")}
            label={t("sessions.sidebar.sections.name")}
            placeholder={t("sessions.sidebar.sections.name")}
            size="compact"
            value={section.name}
            onChange={(value) => update({ ...section, name: value.slice(0, SIDEBAR_SECTION_NAME_MAX) })}
            onSubmit={submit}
          />
          <SettingsChipGroup
            testID={model.partID("grouping")}
            class="self-start"
            accessibilityLabel={t("sessions.sidebar.sections.lists")}
            value={section.grouping}
            options={[
              { value: "time", label: t("sessions.sidebar.sections.grouping.time") },
              { value: "project", label: t("sessions.sidebar.sections.grouping.project") },
            ]}
            onChange={(grouping: "time" | "project") => update({ ...section, grouping })}
          />
          <Text class="-mt-1 text-[12px] leading-[17px] text-muted-foreground">
            {byProjects() ? t("sessions.sidebar.sections.grouping.projectHint") : t("sessions.sidebar.sections.grouping.timeHint")}
          </Text>
          <View class="flex-col gap-1">
            {shown().map((category) => (category === "text" ? textCondition(section) : optionCondition(section, category)))}
            {addable().length > 0 ? (
              <DropdownMenu
                testID={model.partID("add-condition-menu")}
                side="bottom"
                align="start"
                contentClass="max-h-[320px] min-w-[180px]"
                trigger={
                  <View
                    testID={model.partID("add-condition")}
                    role="button"
                    accessibilityLabel={t("sessions.sidebar.sections.addCondition")}
                    class="self-start flex-row items-center gap-1.5 rounded-md px-1 py-1 text-[13.5px] leading-[20px] text-muted-foreground hover:text-foreground"
                  >
                    <Icon name="add" class="size-4" />
                    <Text>{t("sessions.sidebar.sections.addCondition")}</Text>
                  </View>
                }
              >
                {addable().map((category) =>
                  category === "text" ? (
                    <DropdownMenuItem
                      testID={model.partID("category-text")}
                      label={t(CATEGORY_KEY.text)}
                      onSelect={() => {
                        phraseDraft.set("");
                        placeCondition("text", true);
                      }}
                    />
                  ) : (
                    <DropdownMenuSub testID={model.partID(`category-${category}`)} label={t(CATEGORY_KEY[category])} contentClass="max-h-[20rem] min-w-[200px]">
                      {optionItems(category)}
                    </DropdownMenuSub>
                  ),
                )}
              </DropdownMenu>
            ) : null}
          </View>
          <View class="flex-col gap-2">
            {!byProjects()
              ? switchRow(t("sessions.sidebar.sections.alsoInProjects"), !section.claims, (alsoInProjects) => update({ ...section, claims: !alsoInProjects }), model.partID("also-in-projects"))
              : null}
            {switchRow(t("sessions.sidebar.sections.hideWhenEmpty"), section.hideWhenEmpty, (hideWhenEmpty) => update({ ...section, hideWhenEmpty }), model.partID("hide-when-empty"))}
          </View>
        </ScrollableOverlay>
        <View class="shrink-0 flex-row items-center gap-2 px-3 pb-3 pt-2">
          <Text testID={model.partID("count")} class="min-w-0 flex-1 truncate text-[12px] leading-[17px] text-muted-foreground">
            {countLabel() ?? ""}
          </Text>
          <Button testID={model.partID("cancel")} variant="outline" size="sm" onPress={() => model.actions().discardSectionDraft()} label={t("sessions.sidebar.sections.cancel")} />
          <Button
            testID={model.partID("submit")}
            size="sm"
            disabled={!name() || !hasConditions()}
            onPress={submit}
            label={model.ui().draftIsNew ? t("sessions.sidebar.sections.create") : t("sessions.sidebar.sections.save")}
          />
        </View>
      </View>
    );
  };
}

type PanelSide = "left" | "right" | "bottom";

const PANEL_GAP = 8;
const PANEL_EDGE = 8;

const panelWidth = () => Math.max(0, Math.min(416, windowSize().width - 32));

/**
 * Base UI's flip: the panel opens beside the anchor on its inline-end side, then on the other side, and under the anchor
 * (aligned to its start) when the window has no room for it on either side, as on a phone where the sidebar fills the width.
 */
function panelSide(anchor: { left: number; right: number }, rtl: boolean): PanelSide {
  const room = windowSize().width;
  const width = panelWidth();
  const fitsRight = anchor.right + PANEL_GAP + width <= room - PANEL_EDGE;
  const fitsLeft = anchor.left - PANEL_GAP - width >= PANEL_EDGE;
  if (rtl) return fitsLeft ? "left" : fitsRight ? "right" : "bottom";
  return fitsRight ? "right" : fitsLeft ? "left" : "bottom";
}

const EMPTY_FILTER: SidebarSectionFilter = { states: [], work: [], pins: [], kinds: [], links: [], projectIds: [], folders: [], activity: "any", text: [] };

export function SidebarSectionsManager(props: SidebarSectionsManagerProps) {
  const model: Model = {
    ui: () => props.ui ?? CLOSED_UI,
    actions: () => props.actions ?? NO_ACTIONS,
    display: () => props.display ?? EMPTY_DISPLAY,
    change: (change) => props.onDisplayChange?.(change),
    workEnabled: () => props.sessionWorkEnabled ?? false,
    projects: () => props.projects ?? [],
    folders: () => props.foldersByProject ?? {},
    pages: () => props.arrangedPages ?? [],
    directoryName: (path) => (props.directoryName ? props.directoryName(path) : path),
    partID: (part) => (props.testID ? `${props.testID}-${part}` : undefined),
  };
  const draftID = () => model.ui().draft?.id ?? null;
  const view = signal<"list" | "pages" | "editor">("list");
  effect(() => {
    view.set(draftID() !== null ? "editor" : model.ui().pagesListOpen && props.pages ? "pages" : "list");
  });
  const content = () => {
    const current = view();
    if (current === "editor") {
      void draftID();
      return <SectionEditor model={model} />;
    }
    if (current === "pages") return <PageList model={model} />;
    return <SectionList pages={props.pages} model={model} />;
  };
  const side = signal<PanelSide | null>(null);
  effect(() => {
    const anchor = model.ui().managerOpen ? props.anchor : null;
    windowSize();
    if (!anchor) {
      side.set(null);
      return;
    }
    const rtl = direction() === "rtl";
    let active = true;
    void anchor.measure().then((measured) => {
      if (!active || !measured) return;
      const left = measured.pagePosition.x;
      side.set(panelSide({ left, right: left + measured.bounds.size.width }, rtl));
    });
    return () => {
      active = false;
    };
  });
  return () =>
    model.ui().managerOpen && props.anchor && side() ? (
      <Overlay
        anchor={props.anchor}
        placement={side() ?? "right"}
        align="start"
        offset={PANEL_GAP}
        margin={PANEL_EDGE}
        onPressOutside={() => model.actions().closeSectionsManager()}
        onCancel={() => model.actions().closeSectionsManager()}
      >
        <View
          testID={props.testID}
          role="dialog"
          accessibilityLabel={t("sessions.sidebar.sections.title")}
          class={`${SECTIONS_PANEL_CLASS} flex-col`}
          style={{
            width: panelWidth(),
            maxHeight: Math.max(0, Math.min(640, windowSize().height - 64)),
          }}
        >
          <View class="min-h-0 shrink flex-col overflow-hidden rounded-xl">{content()}</View>
        </View>
      </Overlay>
    ) : null;
}
