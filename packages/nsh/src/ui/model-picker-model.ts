import { mergeModelMetadataWithLiveModel } from "@/lib/modelMetadata";

export type ProviderModel = Parameters<typeof mergeModelMetadataWithLiveModel>[1];
export type ModelPickerLabels = {
  searchPlaceholder: string;
  list: string;
  noResults: string;
  favorites: string;
  recent: string;
  keyboardHint: string;
  notSelected?: string;
  favorite?: string;
  unfavorite?: string;
  provider?: string;
  capabilities?: string;
  capabilityToolCalling?: string;
  capabilityReasoning?: string;
  input?: string;
  output?: string;
  costPerMillion?: string;
};
export const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export type ModelPickerEntry = {
  model: ProviderModel;
  providerID: string;
  modelID: string;
};
export type ModelPickerSectionsState = {
  collapsedSections: Record<string, boolean>;
  toggleSection: (key: string) => void;
  setSectionCollapsed: (key: string, collapsed: boolean) => void;
};
export const LEADING_ACTION_SLOT = "leading-action";
export const TRAILING_ACTION_SLOT = "trailing-action";
type ActionSlot = typeof LEADING_ACTION_SLOT | typeof TRAILING_ACTION_SLOT;
export type NavigationItem = ModelPickerEntry | ActionSlot;

export const isActionSlot = (item: NavigationItem | undefined): item is ActionSlot => item === LEADING_ACTION_SLOT || item === TRAILING_ACTION_SLOT;

export const entryOf = (item: NavigationItem | undefined): ModelPickerEntry | undefined => (isActionSlot(item) ? undefined : item);

export type SectionKind = "leading" | "fav" | "recent" | "provider";

export type RowGroup = { key: string; label: string };

export type PickerRow =
  | { kind: "not-selected"; key: string; group: null }
  | { kind: "no-results"; key: string; group: null }
  | { kind: "action"; key: string; group: null; slot: ActionSlot; navIndex: number }
  | { kind: "header"; key: string; group: RowGroup; sectionKey: string; spaced: boolean; collapsed: boolean; providerId?: string }
  | { kind: "model"; key: string; group: RowGroup | null; section: SectionKind; entry: ModelPickerEntry; navIndex: number; sectionIndex: number };

export const STICKY_HEADER_OFFSET = 32;
export const DEFAULT_MAX_HEIGHT = 400;
export const LIST_FADE_SIZE = 12;
export const CARD_DELAY = 450;
export const ROW_TOOLTIP_OFFSET = 20;
export const RAIL_TOOLTIP_EXTRA = 44;
export const CARD_MAX_WIDTH = 320;
export const DETAILS_REPEAT_GUARD = 700;
export const DRAG_DISTANCE = 8;

export const favoriteSortId = (entry: ModelPickerEntry) => `${entry.providerID}:${entry.modelID}`;
export const move = <T,>(items: readonly T[], from: number, to: number) => {
  const next = items.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

export const rowTestID = (testID: string | undefined, row: PickerRow) => {
  if (!testID) return undefined;
  if (row.kind === "model") return `${testID}-row-${row.section}-${row.entry.providerID}-${row.entry.modelID}`;
  if (row.kind === "header") return `${testID}-header-${row.sectionKey.replace(":", "-")}`;
  return `${testID}-${row.key}`;
};
