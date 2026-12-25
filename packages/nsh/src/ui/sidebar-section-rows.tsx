import { PanResponder, signal, Text, untracked, View, type JSX } from "nsh";

import { resolveGuestIconName } from "@/lib/guests/icon";
import {
  createSidebarSectionFromTemplate,
  SIDEBAR_SESSION_BATCH_DEFAULT,
  SIDEBAR_SESSION_BATCH_MAX,
  SIDEBAR_SESSION_BATCH_MIN,
  type SidebarSectionEntry,
  type SidebarSectionTemplate,
} from "@/lib/sidebarSections";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { NumberInput } from "./number-input/number-input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { arrayMove, BUILTIN_TITLE_KEY, LABEL, MICRO, TEMPLATE_KEY, TILE, TILE_INSET, TOUCH_BUTTON, type Model } from "./sidebar-sections-model";
import { Switch } from "./switch";
import { Tooltip, TooltipPressable } from "./tooltip";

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

export function IconButton(props: { label: string; icon: "edit" | "delete-bin" | "arrow-left-s" | "close"; iconClass?: string; class?: string; testID?: string; onPress: () => void }) {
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
        class={`h-5 ${TOUCH_BUTTON} shrink-0 flex-row items-center gap-1 rounded px-1.5 ${MICRO} ${props.on ? `${TILE_INSET} text-foreground` : `${TILE} text-muted-foreground hover:text-foreground`}`}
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
          <Text testID={rowID("name")} class={`min-w-0 flex-1 truncate ${LABEL} ${shown?.shown === false ? "text-muted-foreground" : "text-foreground"}`}>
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
      <Text class={`min-w-0 flex-1 truncate ${LABEL} text-foreground`}>{label()}</Text>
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

export function SectionList(props: { pages: boolean; model: Model }) {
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
        <Text class={`${LABEL} font-medium text-foreground`}>{t("sessions.sidebar.sections.title")}</Text>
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
      <Text class={`${MICRO} text-muted-foreground`}>{t("sessions.sidebar.sections.orderHint")}</Text>
      <SessionBatchSizeRow model={model} />
      {model.display().pinLists.length > 0 ? (
        <View class="flex-col gap-0.5">
          <Text class={`${MICRO} text-muted-foreground`}>{t("sessions.sidebar.sections.pinLists")}</Text>
          {model.display().pinLists.map((list) => (
            <View testID={model.partID(`pin-list-${list.id}`)} class="flex-row items-center gap-2 rounded-md px-1 py-1">
              <Icon name="pushpin" class="size-3.5 shrink-0 text-muted-foreground" />
              <Text class={`min-w-0 flex-1 truncate ${LABEL}`}>{list.name}</Text>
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

export function PageList(props: { model: Model }) {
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
        <Text class={`${LABEL} font-medium text-foreground`}>{t("sessions.sidebar.activity.pagesTitle")}</Text>
      </View>
      <View class="flex-col gap-0.5">
        {pages().map((page) => {
          const shown = () => !model.display().hiddenPages.includes(page.id);
          return (
            <SortableRow id={page.id} reorder={reorder} testID={model.partID(`page-${page.id}`)} class="min-h-7 flex-row items-center gap-1.5 rounded-md py-0.5 ps-2 pe-1">
              <View class="size-3.5 shrink-0 items-center justify-center text-muted-foreground">
                <GuestIcon icon={resolveGuestIconName(page.icon)} iconSrc={page.iconSrc ?? undefined} class="size-3.5" />
              </View>
              <Text class={`min-w-0 flex-1 truncate ${LABEL} ${shown() ? "text-foreground" : "text-muted-foreground"}`}>{page.label}</Text>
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
      <Text class={`${MICRO} text-muted-foreground`}>{t("sessions.sidebar.sections.orderHint")}</Text>
    </ScrollableOverlay>
  );
}
