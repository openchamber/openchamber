export type FileEditorPlace = { panelDirectory: string; contentDirectory: string };

export type FileEditorSlot = {
  id: number;
  runtimeKey: string;
  directoryKey: string;
  place: FileEditorPlace;
  holdsLiveEditor: boolean;
};

/** Each one can hold a whole draw.io or extension frame, so the number stays small. */
const KEPT_EDITOR_FOLDERS = 2;

type ShownFolder = Pick<FileEditorSlot, 'runtimeKey' | 'directoryKey' | 'place'>;

const withPlace = (slot: FileEditorSlot, place: FileEditorPlace): FileEditorSlot => (
  slot.place.panelDirectory === place.panelDirectory && slot.place.contentDirectory === place.contentDirectory ? slot : { ...slot, place }
);

/**
 * The first slot belongs to the folder on screen, the rest wait hidden, newest
 * first. A folder left with an ordinary file hands its slot on, so the one
 * editor follows the selection as before; only a live diagram or extension
 * editor keeps a slot of its own.
 */
export const showFolderEditor = (slots: readonly FileEditorSlot[], folder: ShownFolder): readonly FileEditorSlot[] => {
  const ofRuntime = slots.filter((slot) => slot.runtimeKey === folder.runtimeKey);
  const [shown, ...kept] = ofRuntime;
  if (shown?.directoryKey === folder.directoryKey) {
    const placed = withPlace(shown, folder.place);
    return placed === shown && ofRuntime.length === slots.length ? slots : [placed, ...kept];
  }
  const known = kept.find((slot) => slot.directoryKey === folder.directoryKey);
  const id = shown && !shown.holdsLiveEditor ? shown.id : Math.max(0, ...slots.map((slot) => slot.id)) + 1;
  const next = known ? withPlace(known, folder.place) : { ...folder, id, holdsLiveEditor: false };
  const waiting = [...(shown?.holdsLiveEditor ? [shown] : []), ...kept.filter((slot) => slot !== known)];
  return [next, ...waiting.slice(0, KEPT_EDITOR_FOLDERS)];
};

export const markLiveEditor = (slots: readonly FileEditorSlot[], id: number, holdsLiveEditor: boolean): readonly FileEditorSlot[] => (
  slots.some((slot) => slot.id === id && slot.holdsLiveEditor !== holdsLiveEditor)
    ? slots.map((slot) => (slot.id === id ? { ...slot, holdsLiveEditor } : slot))
    : slots
);
