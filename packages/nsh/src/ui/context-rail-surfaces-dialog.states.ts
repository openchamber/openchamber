import { CONTEXT_SURFACES } from "@/lib/surfaces/registry";

export const CONTEXT_RAIL_DIALOG_UNIT = "context-rail-surfaces-dialog";
export const CONTEXT_RAIL_SETTINGS_PREFIX = "layout.context-rail.surface.";
export const defaultRailOrder = CONTEXT_SURFACES.map(({ id }) => id);

const extension = {
  id: "git-graph",
  name: "Git graph",
  icon: "git-commit",
  entry: "index.html",
  capabilities: { requested: [], granted: [] },
};

const longExtension = {
  ...extension,
  name: "Projektübergreifende Versionsverwaltung mit ausführlicher Änderungshistorie und ergänzenden Prüfberichten",
};

export type ContextRailSurfacesDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "de" | "ar";
  phone?: boolean;
  props: { open: boolean };
  hidden: readonly string[];
  workflowsAvailable: boolean;
  order: readonly string[];
  guests: readonly (typeof extension)[];
};

const base: ContextRailSurfacesDialogState = {
  id: CONTEXT_RAIL_DIALOG_UNIT,
  width: 1280,
  height: 800,
  direction: "ltr",
  locale: "en",
  props: { open: true },
  hidden: [],
  workflowsAvailable: true,
  order: defaultRailOrder,
  guests: [],
};

export const contextRailSurfacesDialogStates: readonly ContextRailSurfacesDialogState[] = [
  base,
  { ...base, id: `${base.id}-closed`, props: { open: false } },
  { ...base, id: `${base.id}-partly-hidden`, hidden: ["context"] },
  { ...base, id: `${base.id}-all-hidden`, hidden: defaultRailOrder },
  { ...base, id: `${base.id}-no-workflows`, workflowsAvailable: false },
  { ...base, id: `${base.id}-unavailable-hidden`, workflowsAvailable: false, hidden: ["workflows", "plugin:gone"] },
  {
    ...base, id: `${base.id}-extension`, guests: [extension],
    order: ["plugin:gone", "plugin:git-graph", ...defaultRailOrder],
  },
  {
    ...base, id: `${base.id}-narrow`, width: 390, locale: "de", guests: [longExtension],
    hidden: ["context"], order: ["plugin:git-graph", ...defaultRailOrder],
  },
  { ...base, id: `${base.id}-rtl`, direction: "rtl", locale: "ar", hidden: defaultRailOrder },
  { ...base, id: `${base.id}-phone`, width: 390, height: 440, phone: true, hidden: defaultRailOrder },
];
