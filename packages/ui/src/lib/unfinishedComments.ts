import { createStore, type StoreApi } from 'zustand/vanilla';

import type { CommentAnchorInput } from '@/lib/commentAnchor';
import { comparablePath } from '@/lib/fileDrafts';
import { rebaseMovedPath, subscribeToFilePathMoves } from '@/lib/filePathMoves';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useInlineCommentDraftStore, type InlineCommentDraft, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';

type LineRange = { start: number; end: number };

export type CommentImages = ReadonlyMap<string, File>;

export type UnfinishedComment<TRange extends LineRange = LineRange> = {
  selection: TRange | null;
  text: string;
  images?: CommentImages;
  anchor?: Omit<CommentAnchorInput, 'startLine' | 'endLine'>;
  editing?: { draftId: string; target: InlineCommentDraftTarget; sessionId: string | null; savedText: string };
  from?: number;
};

export type FileCommentPlace = { runtimeKey: string; path: string; kind: 'line' | 'whole-file' | 'quote'; scope?: string };

export type CommentFields<TRange extends LineRange = LineRange> = {
  place?: FileCommentPlace;
  fresh?: UnfinishedComment<TRange>;
  edits: Readonly<Record<string, UnfinishedComment<TRange>>>;
};

type UnfinishedComments<TRange extends LineRange> = { fields: Readonly<Record<string, CommentFields<TRange>>> };

export type UnfinishedCommentStore<TRange extends LineRange = LineRange> = StoreApi<UnfinishedComments<TRange>>;

type DraftsByTarget = Readonly<Record<string, InlineCommentDraft[]>>;

type UnsavedCommentEdit = { draftId: string; file: string; text: string; images?: CommentImages; close: () => void };

type TrackedStore = {
  followDrafts: (previous: DraftsByTarget) => void;
  imageNames: () => string[];
  unsavedEdits: (targetKey: string) => UnsavedCommentEdit[];
};

const trackedStores = new Set<TrackedStore>();

export const fileCommentKey = ({ runtimeKey, path, kind, scope }: FileCommentPlace): string =>
  JSON.stringify([runtimeKey, comparablePath(path), kind, ...(scope === undefined ? [] : [scope])]);

export const hasUnfinishedText = <TRange extends LineRange>(fields: CommentFields<TRange> | undefined): boolean =>
  Boolean(fields && (fields.fresh?.text || Object.keys(fields.edits).length > 0));

export const createUnfinishedCommentStore = <TRange extends LineRange>(): UnfinishedCommentStore<TRange> =>
  createStore<UnfinishedComments<TRange>>(() => ({ fields: {} }));

export const changeCommentFields = <TRange extends LineRange>(
  store: UnfinishedCommentStore<TRange>,
  key: string,
  change: (fields: CommentFields<TRange>) => CommentFields<TRange>,
): void => {
  store.setState((state) => {
    const current = state.fields[key];
    const next = change(current ?? { edits: {} });
    if (next === current) return state;
    if (next.fresh || Object.keys(next.edits).length > 0) return { fields: { ...state.fields, [key]: next } };
    if (!current) return state;
    const fields = { ...state.fields };
    delete fields[key];
    return { fields };
  });
};

export const trackUnfinishedComments = <TRange extends LineRange>(store: UnfinishedCommentStore<TRange>): (() => void) => {
  const setAside = new WeakMap<InlineCommentDraft, { key: string; place?: FileCommentPlace; edit: UnfinishedComment<TRange> }>();
  const tracked: TrackedStore = {
    followDrafts: (previous) => {
      const { drafts } = useInlineCommentDraftStore.getState();
      for (const [key, { place, edits }] of Object.entries(store.getState().fields)) {
        const open = Object.entries(edits).filter(([targetKey, { editing }]) => drafts[targetKey]?.some((draft) => draft.id === editing?.draftId));
        if (open.length === Object.keys(edits).length) continue;
        const openEdits = Object.fromEntries(open);
        for (const [targetKey, edit] of Object.entries(edits)) {
          const taken = openEdits[targetKey] ? undefined : previous[targetKey]?.find((draft) => draft.id === edit.editing?.draftId);
          if (taken) setAside.set(taken, { key, place, edit });
        }
        changeCommentFields(store, key, (fields) => ({ ...fields, edits: openEdits }));
      }
      for (const [targetKey, bucket] of Object.entries(drafts)) {
        if (bucket === previous[targetKey]) continue;
        for (const draft of bucket) {
          const returned = setAside.get(draft);
          if (!returned) continue;
          setAside.delete(draft);
          changeCommentFields(store, returned.key, (fields) => (fields.edits[targetKey] ? fields : {
            ...fields, place: returned.place, edits: { ...fields.edits, [targetKey]: returned.edit },
          }));
        }
      }
    },
    unsavedEdits: (targetKey) => Object.entries(store.getState().fields).flatMap(([key, { edits }]) => {
      const edit = edits[targetKey];
      const text = edit?.text.trim();
      if (!edit?.editing || text === undefined || text === edit.editing.savedText.trim()) return [];
      const { draftId } = edit.editing;
      const close = () => changeCommentFields(store, key, (fields) => {
        const rest = { ...fields.edits };
        delete rest[targetKey];
        return { ...fields, edits: rest };
      });
      const file = useInlineCommentDraftStore.getState().drafts[targetKey]?.find((draft) => draft.id === draftId)?.fileLabel ?? '';
      return [{ draftId, file, text, images: edit.images, close }];
    }),
    imageNames: () => Object.values(store.getState().fields).flatMap(({ fresh, edits }) => (
      [...(fresh ? [fresh] : []), ...Object.values(edits)].flatMap(({ images }) => [...(images?.keys() ?? [])])
    )),
  };
  trackedStores.add(tracked);
  tracked.followDrafts({});
  return () => {
    trackedStores.delete(tracked);
  };
};

export const heldCommentImageNames = (): string[] => [...trackedStores].flatMap((tracked) => tracked.imageNames());

export const unsavedCommentEdits = (targetKey: string): UnsavedCommentEdit[] => [...trackedStores].flatMap((tracked) => tracked.unsavedEdits(targetKey));

useInlineCommentDraftStore.subscribe((state, previous) => {
  if (state.drafts === previous.drafts) return;
  for (const tracked of trackedStores) tracked.followDrafts(previous.drafts);
});

export const fileCommentStore = createUnfinishedCommentStore();
trackUnfinishedComments(fileCommentStore);

export const discardFileCommentsUnder = (path: string): void => {
  const runtimeKey = getRuntimeKey();
  for (const [key, { place }] of Object.entries(fileCommentStore.getState().fields)) {
    if (place?.runtimeKey === runtimeKey && rebaseMovedPath(place.path, path, path) !== null) {
      changeCommentFields(fileCommentStore, key, () => ({ edits: {} }));
    }
  }
};

subscribeToFilePathMoves(({ runtimeKey, from, to }) => {
  const kept: Record<string, CommentFields> = {};
  const moved: Record<string, CommentFields> = {};
  const relabel: Array<() => void> = [];
  for (const [key, fields] of Object.entries(fileCommentStore.getState().fields)) {
    const { place } = fields;
    const path = place?.runtimeKey === runtimeKey ? rebaseMovedPath(place.path, from, to) : null;
    if (!place || !path) {
      kept[key] = fields;
      continue;
    }
    const target = { ...place, path };
    moved[fileCommentKey(target)] = { ...fields, place: target };
    for (const { editing } of Object.values(fields.edits)) {
      if (editing) relabel.push(() => useInlineCommentDraftStore.getState().updateDraft({ ...editing.target, runtimeKey }, editing.draftId, { fileLabel: path }));
    }
  }
  if (Object.keys(moved).length === 0) return;
  fileCommentStore.setState({ fields: { ...kept, ...moved } });
  for (const update of relabel) update();
});
