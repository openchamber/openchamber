import type { ExtensionRemovalsProps } from "./extension-removals";

export type ExtensionRemovalsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<ExtensionRemovalsProps, "enabled" | "removals" | "busy">;
  response?: "loading" | "failed" | "pending";
};

export const extensionRemovalsLocale = "fr";

export const extensionRemovalsStates: readonly ExtensionRemovalsState[] = [
  {
    id: "extension-removals-ready", width: 440, direction: "ltr",
    props: { enabled: true, removals: [{ id: "calendar", name: "Calendrier" }, { id: "git", name: "Git Tools" }] },
  },
  {
    id: "extension-removals-disabled", width: 440, direction: "ltr",
    props: { enabled: false, removals: [{ id: "disabled", name: "Disabled Extension" }] },
  },
  {
    id: "extension-removals-empty", width: 440, direction: "ltr",
    props: { enabled: true, removals: [] },
  },
  {
    id: "extension-removals-loading", width: 440, direction: "ltr",
    props: { enabled: true }, response: "loading",
  },
  {
    id: "extension-removals-busy", width: 440, direction: "ltr",
    props: { enabled: true, busy: true, removals: [{ id: "notes", name: "Notes" }, { id: "search", name: "Recherche" }] },
    response: "pending",
  },
  {
    id: "extension-removals-failure", width: 440, direction: "ltr",
    props: { enabled: true, removals: [{ id: "preview", name: "Aperçu" }] },
    response: "failed",
  },
  {
    id: "extension-removals-pending", width: 440, direction: "ltr",
    props: { enabled: true, removals: [{ id: "export", name: "Export" }, { id: "outline", name: "Outline" }] },
    response: "pending",
  },
  {
    id: "extension-removals-narrow", width: 190, direction: "ltr",
    props: { enabled: true, removals: [{ id: "diagnostics", name: "Diagnostics et historique de synchronisation des extensions" }] },
  },
  {
    id: "extension-removals-rtl", width: 440, direction: "rtl",
    props: { enabled: true, removals: [{ id: "review", name: "مراجعة التغييرات" }] },
  },
];
