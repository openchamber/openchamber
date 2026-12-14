import type { ReferencePreviewDisplaySettings } from "@/stores/useReferencePreviewDisplayStore";

import type { Locale } from "../lib/i18n";

export type PreviewDisplayMenuState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale?: Locale;
  defaultOpen?: boolean;
  settings?: Partial<ReferencePreviewDisplaySettings>;
};

export const previewDisplayMenuStates: readonly PreviewDisplayMenuState[] = [
  { id: "preview-display-menu-base", width: 320, direction: "ltr" },
  { id: "preview-display-menu-narrow", width: 160, direction: "ltr" },
  { id: "preview-display-menu-rtl", width: 320, direction: "rtl" },
  { id: "preview-display-menu-open-unchecked", width: 320, direction: "ltr", defaultOpen: true },
  { id: "preview-display-menu-open-newest", width: 320, direction: "ltr", defaultOpen: true, settings: { referencePreviewNewestFirst: true } },
  { id: "preview-display-menu-open-collapse", width: 320, direction: "ltr", defaultOpen: true, settings: { referencePreviewCollapseDescription: true } },
  { id: "preview-display-menu-open-both", width: 320, direction: "ltr", defaultOpen: true, settings: { referencePreviewNewestFirst: true, referencePreviewCollapseDescription: true } },
  { id: "preview-display-menu-open-narrow", width: 160, direction: "ltr", defaultOpen: true, locale: "de" },
  { id: "preview-display-menu-open-rtl", width: 320, direction: "rtl", defaultOpen: true, locale: "ar" },
];

export function previewDisplayMenuCases(selected: string | undefined) {
  const state = previewDisplayMenuStates.find(({ id }) => id === selected);
  return state ? [state] : previewDisplayMenuStates.filter(({ defaultOpen }) => !defaultOpen);
}
