import { signal, Text, untracked, View } from "nsh";
import { Input as BaseInput } from "nsh/base";

import { projectPathFromId } from "@/lib/projectId";
import {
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
  type CustomSidebarSection,
  type SidebarSectionFilter,
} from "@/lib/sidebarSections";

import { t, type I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSub } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsChipGroup } from "./settings-section";
import { useSectionPhraseDraft } from "./sidebar-section-phrase-draft";
import { IconButton } from "./sidebar-section-rows";
import { SectionValueChip } from "./sidebar-section-value-chip";
import {
  ACTIVITY_KEY,
  ADD_VALUE_CLASS,
  EMPTY_FILTER,
  KIND_KEY,
  LABEL,
  LINK_KEY,
  MICRO,
  STATE_KEY,
  TILE,
  toggleIn,
  TOUCH_BUTTON,
  WORK_KEY,
  type Model,
} from "./sidebar-sections-model";
import { Switch } from "./switch";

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

export function SectionEditor(props: { model: Model }) {
  const { model } = props;
  const initial = untracked(() => model.ui().draft);
  const draft = () => model.ui().draft ?? initial;
  const { phraseDraft, writingPhrase } = useSectionPhraseDraft(() => cancelPhrase());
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
    return byProjects() || conditionValues(section.filter, category).length > 0 || (category === "text" && writingPhrase());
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
          <Text class={`${LABEL} text-muted-foreground`}>{textLabel}</Text>
        </View>
        <View class="min-w-0 -me-0.5 flex-1 flex-row flex-wrap items-center gap-1 py-0.5">
          {section.filter.text.map((phrase) => (
            <SectionValueChip
              testID={model.partID(`phrase-${phrase}`)}
              label={phrase}
              removeLabel={t("sessions.sidebar.sections.removeCondition", { name: phrase })}
              onRemove={() => removePhrase(phrase)}
            />
          ))}
          {writingPhrase() ? (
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
              submitBehavior="submit" class={`h-5 min-w-24 flex-1 bg-transparent px-1 ${MICRO} text-foreground placeholder:text-muted-foreground`}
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
          <Text class={`${LABEL} text-muted-foreground`}>{categoryLabel}</Text>
        </View>
        <View class="min-w-0 -me-0.5 flex-1 flex-row flex-wrap items-center gap-1 py-0.5">
          {values.map((value) => {
            const path = projectPathFromId(value);
            const label = options.find((option) => option.value === value)?.label ?? (path ? model.directoryName(path) : value);
            return (
              <SectionValueChip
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
      <Text class={`flex-1 ${LABEL}`}>{label}</Text>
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
            <Text testID={model.partID("editor-title")} class={`${LABEL} font-medium text-foreground`}>
              {model.ui().draftIsNew ? t("sessions.sidebar.sections.newTitle") : t("sessions.sidebar.sections.editTitle")}
            </Text>
          </View>
          <Input
            testID={model.partID("name")}
            label={t("sessions.sidebar.sections.name")}
            placeholder={t("sessions.sidebar.sections.name")}
            size="compact"
            class="max-[1025px]:pointer-coarse:min-h-9"
            inputClass="max-[1025px]:pointer-coarse:text-[16px]"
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
          <Text class={`-mt-1 ${MICRO} text-muted-foreground`}>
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
                    class={`${TOUCH_BUTTON} self-start flex-row items-center gap-1.5 rounded-md px-1 py-1 ${LABEL} text-muted-foreground hover:text-foreground`}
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
          <Text testID={model.partID("count")} class={`min-w-0 flex-1 truncate ${MICRO} text-muted-foreground`}>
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
