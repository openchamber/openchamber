const unit = "knowledge-entry-view";

export const knowledgeEntryKeys = {
  notesBack: "rightSidebar.contextNotesTodo.notes.actions.back",
  memoryBack: "rightSidebar.contextNotesTodo.memory.actions.back",
  meta: "rightSidebar.contextNotesTodo.pin.attached",
  longMeta: "rightSidebar.contextNotesTodo.memory.tidy.noModel",
  body: "rightSidebar.contextNotesTodo.notes.selectHint",
  longBody: "rightSidebar.contextNotesTodo.toast.movePlanUnsaved",
  action: "rightSidebar.contextNotesTodo.notes.source.open",
  editor: "rightSidebar.contextNotesTodo.notes.editorLabel",
  returned: "rightSidebar.contextNotesTodo.memory.selectHint",
} as const;

export const knowledgeEntryViewStates = [
  { id: `${unit}-base`, width: 360, height: 108, direction: "ltr", action: "enabled" },
  { id: `${unit}-hidden-back`, width: 360, height: 92, direction: "ltr", showBack: false, editor: true },
  { id: `${unit}-empty`, width: 320, height: 76, direction: "ltr", empty: true, showBack: true },
  { id: `${unit}-narrow`, width: 172, height: 118, direction: "ltr", long: true },
  { id: `${unit}-rtl`, width: 420, height: 98, direction: "rtl", action: "disabled" },
  { id: `${unit}-wide`, width: 820, height: 80, direction: "ltr" },
  { id: `${unit}-standalone`, width: 320, height: 52, direction: "ltr", standalone: true },
] as const satisfies readonly KnowledgeEntryState[];

export type KnowledgeEntryState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  action?: "enabled" | "disabled";
  editor?: boolean;
  empty?: boolean;
  long?: boolean;
  showBack?: boolean;
  standalone?: boolean;
};

export function knowledgeEntryStatesFor(id: string | undefined | null): readonly KnowledgeEntryState[] {
  const selected = knowledgeEntryViewStates.find((state) => state.id === id);
  return selected ? [selected] : knowledgeEntryViewStates;
}
