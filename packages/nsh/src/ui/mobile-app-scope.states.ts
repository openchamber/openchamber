import type { MobileAppActions } from "./mobile-app-scope";

export type MobileAppScopeState = {
  id: string;
  width: number;
  minHeight?: number;
  direction: "ltr" | "rtl";
  child: "action" | "disabled" | "empty" | "long" | "short" | "project";
};

export const mobileAppScopeStates: readonly MobileAppScopeState[] = [
  { id: "mobile-app-scope-base", width: 320, direction: "ltr", child: "action" },
  { id: "mobile-app-scope-disabled", width: 320, direction: "ltr", child: "disabled" },
  { id: "mobile-app-scope-empty", width: 320, minHeight: 20, direction: "ltr", child: "empty" },
  { id: "mobile-app-scope-children-long", width: 416, direction: "ltr", child: "long" },
  { id: "mobile-app-scope-narrow", width: 160, direction: "ltr", child: "short" },
  { id: "mobile-app-scope-rtl", width: 320, direction: "rtl", child: "project" },
];

export const mobileScopeLongTextKey = "mobile.settings.placeholder.description";
export const mobileScopeProjectName = "مراجعة التغييرات";

export function mobileScopeActions(overrides: Partial<MobileAppActions> = {}): MobileAppActions {
  const noop = () => {};
  return {
    openChanges: noop,
    openFiles: noop,
    openSourceBoard: noop,
    openPlan: noop,
    openReceivedPage: noop,
    ...overrides,
  };
}
