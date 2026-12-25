import {
  EMPTY_SIDEBAR_SECTION_FILTER,
  SIDEBAR_SECTION_ACTIVITY,
  SIDEBAR_SECTION_KINDS,
  SIDEBAR_SECTION_LINKS,
  SIDEBAR_SECTION_STATES,
  SIDEBAR_SECTION_WORK_STATES,
} from "@/lib/sidebarSections";
import type { SidebarSectionFilter } from "@/lib/sidebarSections";
import {
  clearWithExclusion,
  selectedConditionValues,
  toggleExclusionPolarity,
  toggleWithExclusion,
} from "@/components/session/sidebar/sections/sectionExclusionEditor";

import { toggleIn } from "./sidebar-sections-model";

export type ConditionCategory = "text" | "states" | "work" | "pins" | "kinds" | "links" | "projectIds" | "folders" | "activity";

const conditionValues = (filter: SidebarSectionFilter, category: ConditionCategory): readonly string[] => {
  if (category === "activity") return filter.activity === "any" ? [] : [filter.activity];
  if (category === "text") return filter.text;
  return filter[category];
};

const toggleCondition = (filter: SidebarSectionFilter, category: ConditionCategory, value: string): SidebarSectionFilter => {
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

export const selectedValues = (filter: SidebarSectionFilter, category: ConditionCategory, byProjects = false): readonly string[] =>
  byProjects ? conditionValues(filter, category) : selectedConditionValues(filter, category, conditionValues);

export const isExcluded = (filter: SidebarSectionFilter, category: ConditionCategory, value: string): boolean =>
  conditionValues(filter.exclude ?? EMPTY_SIDEBAR_SECTION_FILTER, category).includes(value);

export const toggleValue = (filter: SidebarSectionFilter, category: ConditionCategory, value: string, byProjects: boolean): SidebarSectionFilter =>
  toggleWithExclusion(filter, category, value, byProjects, conditionValues, toggleCondition);

export const togglePolarity = (filter: SidebarSectionFilter, category: ConditionCategory, value: string): SidebarSectionFilter =>
  toggleExclusionPolarity(filter, category, value, conditionValues, toggleCondition);

export const clearCategory = (filter: SidebarSectionFilter, category: ConditionCategory): SidebarSectionFilter =>
  clearWithExclusion(filter, category, clearCondition);
