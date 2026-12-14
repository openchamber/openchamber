import type { ReferenceLinkChipButtonProps } from "./reference-link-chip-button";

type State = {
  id: `reference-link-chip-button-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<ReferenceLinkChipButtonProps, "chip" | "url">;
  disabled?: boolean;
  external?: boolean;
};

const issue = {
  chip: { icon: "record-circle", label: "#42 Fix the sidebar", title: "#42 Fix the sidebar" },
  url: "https://github.com/acme/app/issues/42",
} as const;

const pull = {
  chip: {
    icon: "git-pull-request",
    label: "#7 Conservar la selección al cambiar de…",
    title: "#7 Conservar la selección al cambiar de proyecto desde la barra lateral",
  },
  url: "https://github.com/acme/app/pull/7",
} as const;

export const fixtureDirectory = "/work/app";
export const referenceLinkChipButtonStates: readonly State[] = [
  { id: "reference-link-chip-button-base", width: 320, direction: "ltr", props: issue },
  { id: "reference-link-chip-button-long", width: 320, direction: "ltr", props: pull },
  { id: "reference-link-chip-button-narrow", width: 115, direction: "ltr", props: pull },
  {
    id: "reference-link-chip-button-rtl",
    width: 320,
    direction: "rtl",
    props: {
      chip: { icon: "linear", label: "APP-12 إصلاح القائمة", title: "APP-12 إصلاح القائمة" },
      url: "https://linear.app/acme/issue/APP-12",
    },
  },
  {
    id: "reference-link-chip-button-no-title",
    width: 320,
    direction: "ltr",
    props: { ...issue, chip: { ...issue.chip, label: "#43 Update the sidebar", title: "" } },
  },
  {
    id: "reference-link-chip-button-empty-label",
    width: 320,
    direction: "ltr",
    props: { ...issue, chip: { ...issue.chip, label: "" } },
  },
  { id: "reference-link-chip-button-disabled", width: 320, direction: "ltr", props: issue, disabled: true },
  {
    id: "reference-link-chip-button-external",
    width: 320,
    direction: "ltr",
    props: {
      chip: { icon: "record-circle", label: "DOC-3 Release checklist", title: "DOC-3 Release checklist" },
      url: "https://example.com/checklist",
    },
    external: true,
  },
];
