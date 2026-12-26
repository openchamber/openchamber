import React from 'react';
import { useStore } from 'zustand';
import { toast } from '@/components/ui';
import {
  diffDraftFileKey,
  isUnresolvedDiffDraft,
  EMPTY_INLINE_COMMENT_DRAFTS,
  getInlineCommentDraftKey,
  useInlineCommentDraftStore,
  type InlineCommentDraft,
  type InlineCommentSource,
} from '@/stores/useInlineCommentDraftStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useI18n } from '@/lib/i18n';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useComposerDraftTarget } from '@/hooks/useComposerAddress';
import { useLatestRef } from '@/hooks/useLatestRef';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { focusChatInput } from '@/components/chat/composer/editor/dom';
import { diffCommentOriginKey, type DiffCommentOrigin } from '@/lib/diffCommentOrigin';
import { anchorComment, commentContext, type CommentLineSource } from '@/lib/commentAnchor';
import {
  changeCommentFields,
  createUnfinishedCommentStore,
  fileCommentKey,
  hasUnfinishedText,
  trackUnfinishedComments,
  type CommentFields,
  type CommentImages,
  type FileCommentPlace,
  type UnfinishedComment,
  type UnfinishedCommentStore,
} from '@/lib/unfinishedComments';

type LineRangeBase = {
  start: number;
  end: number;
};

type StoreRange = {
  startLine: number;
  endLine: number;
  side?: 'original' | 'modified';
};

export const WalkthroughCommentFileContext = React.createContext<string | null | undefined>(undefined);

interface UseInlineCommentControllerOptions<TRange extends LineRangeBase> {
  source: InlineCommentSource;
  fileLabel: string | null;
  language: string;
  kept?: { store: UnfinishedCommentStore<TRange>; place: FileCommentPlace };
  getCodeForRange: (range: TRange) => string;
  toStoreRange: (range: TRange) => StoreRange;
  fromDraftRange: (draft: InlineCommentDraft) => TRange;
  origin?: DiffCommentOrigin;
  lineSource?: (range: TRange) => CommentLineSource | null;
  contentVersion?: unknown;
}

const findShownEdit = <TRange extends LineRangeBase>(
  fields: CommentFields<TRange> | undefined,
  targetKey: string | null,
  drafts: InlineCommentDraft[],
): UnfinishedComment<TRange> | undefined => {
  const edit = targetKey ? fields?.edits[targetKey] : undefined;
  return edit && drafts.some((draft) => draft.id === edit.editing?.draftId) ? edit : undefined;
};

const normalizeStoreRange = (range: StoreRange): StoreRange => {
  const startLine = Math.min(range.startLine, range.endLine);
  const endLine = Math.max(range.startLine, range.endLine);
  return {
    ...range,
    startLine,
    endLine,
  };
};

export const normalizeLineRange = <TRange extends LineRangeBase>(range: TRange): TRange => {
  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);
  return {
    ...range,
    start,
    end,
  };
};

export function useInlineCommentController<TRange extends LineRangeBase>(
  options: UseInlineCommentControllerOptions<TRange>
) {
  const { t } = useI18n();
  const { source, fileLabel, language, kept, getCodeForRange, toStoreRange, fromDraftRange, origin, contentVersion } = options;
  const originKey = diffCommentOriginKey(origin);

  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const effectiveDirectory = useEffectiveDirectory();
  const sessionDirectory = useSessionUIStore(
    React.useCallback(
      (state) => currentSessionId ? state.getDirectoryForSession(currentSessionId) : null,
      [currentSessionId],
    ),
  );

  const addDraft = useInlineCommentDraftStore((state) => state.addDraft);
  const updateDraft = useInlineCommentDraftStore((state) => state.updateDraft);
  const removeDraft = useInlineCommentDraftStore((state) => state.removeDraft);

  const target = useComposerDraftTarget(sessionDirectory ?? effectiveDirectory);
  const walkthroughFileKey = React.useContext(WalkthroughCommentFileContext);
  const diffDirectory = origin && 'directory' in origin ? origin.directory ?? target?.directory : target?.directory;
  const diffFileKey = source === 'diff'
    ? walkthroughFileKey === undefined && fileLabel && diffDirectory
      ? diffDraftFileKey(diffDirectory, fileLabel)
      : walkthroughFileKey ?? undefined
    : undefined;
  const targetKey = target
    ? getInlineCommentDraftKey(getRuntimeKey(), target.directory, target.sessionKey)
    : null;
  const sessionDrafts = useInlineCommentDraftStore(
    React.useCallback(
      (state) => targetKey ? state.drafts[targetKey] ?? EMPTY_INLINE_COMMENT_DRAFTS : EMPTY_INLINE_COMMENT_DRAFTS,
      [targetKey],
    ),
  );

  const drafts = React.useMemo(() => {
    if (!target || !fileLabel) return [];
    return sessionDrafts.filter((draft) => (
      draft.source === source && (
        draft.diffFileKey !== undefined
          ? draft.diffFileKey === diffFileKey
          : draft.fileLabel === fileLabel && !isUnresolvedDiffDraft(draft)
      ) && (
        diffCommentOriginKey(draft.origin) === originKey
        || (draft.origin === undefined && (origin?.kind === 'working-tree' || origin?.kind === 'turn'))
      )
    ));
  }, [diffFileKey, fileLabel, origin?.kind, originKey, sessionDrafts, source, target]);

  const [ownStore] = React.useState(() => createUnfinishedCommentStore<TRange>());
  React.useEffect(() => trackUnfinishedComments(ownStore), [ownStore]);
  const store = kept?.store ?? ownStore;
  const place = kept?.place;
  const fieldsKey = place ? fileCommentKey(place) : '';
  const fields = useStore(store, (state) => state.fields[fieldsKey]);
  const shownEdit = findShownEdit(fields, targetKey, drafts);
  const shown = shownEdit ?? fields?.fresh;
  const selection = shown?.selection ?? null;
  const commentText = shown?.text ?? '';
  const editingDraftId = shownEdit?.editing?.draftId ?? null;
  const selectionAnchor = shown?.anchor;
  const hasUnfinished = hasUnfinishedText(fields);

  const latestRef = useLatestRef({ options, store, place, fieldsKey, target, targetKey, drafts });

  React.useEffect(() => {
    if (!fieldsKey) return undefined;
    return () => changeCommentFields(store, fieldsKey, (current) => (
      current.fresh && !current.fresh.text.trim() ? { ...current, fresh: undefined } : current
    ));
  }, [fieldsKey, store]);

  const updateShown = React.useCallback((update: (comment: UnfinishedComment<TRange>) => UnfinishedComment<TRange> | undefined) => {
    const { store, place, fieldsKey, targetKey, drafts } = latestRef.current;
    changeCommentFields(store, fieldsKey, (current) => {
      const edit = findShownEdit(current, targetKey, drafts);
      if (edit && targetKey) {
        const edits = { ...current.edits };
        const next = update(edit);
        if (next) edits[targetKey] = next;
        else delete edits[targetKey];
        return { ...current, place, edits };
      }
      const fresh = update(current.fresh ?? { selection: null, text: '' });
      return { ...current, place, fresh: fresh && (fresh.selection || fresh.text) ? fresh : undefined };
    });
  }, [latestRef]);

  const anchorAt = React.useCallback((value: TRange | null): UnfinishedComment['anchor'] => {
    const { lineSource, getCodeForRange: codeOf, toStoreRange: storeRangeOf } = latestRef.current.options;
    const lines = value && lineSource?.(value);
    if (!value || !lines) return undefined;
    const range = normalizeLineRange(value);
    const stored = normalizeStoreRange(storeRangeOf(range));
    return { code: codeOf(range), ...commentContext(lines, stored.startLine, stored.endLine) };
  }, [latestRef]);

  const followingCodeRef = React.useRef(false);
  const setSelection = React.useCallback((value: TRange | null) => {
    const followsCode = followingCodeRef.current;
    updateShown((comment) => ({ ...comment, selection: value, anchor: followsCode ? comment.anchor : anchorAt(value) }));
  }, [anchorAt, updateShown]);

  const setCommentText = React.useCallback((text: string, images?: CommentImages) => {
    updateShown((comment) => ({ ...comment, text, images }));
  }, [updateShown]);

  const cancel = React.useCallback(() => {
    updateShown(() => undefined);
  }, [updateShown]);

  const reset = React.useCallback(() => {
    const { store, fieldsKey } = latestRef.current;
    changeCommentFields(store, fieldsKey, () => ({ edits: {} }));
  }, [latestRef]);

  React.useEffect(() => {
    if (!target) return;
    const { lineSource, fromDraftRange: rangeOf } = latestRef.current.options;
    if (!lineSource) return;
    for (const draft of drafts) {
      const lines = lineSource(rangeOf(draft));
      if (!lines) continue;
      const anchored = anchorComment(lines, draft);
      if (anchored.startLine === draft.startLine && anchored.endLine === draft.endLine && anchored.changedCode === draft.changedCode) continue;
      updateDraft(target, draft.id, { startLine: anchored.startLine, endLine: anchored.endLine, changedCode: anchored.changedCode });
    }
  }, [contentVersion, drafts, latestRef, target, updateDraft]);

  React.useEffect(() => {
    const { lineSource, toStoreRange: storeRangeOf } = latestRef.current.options;
    const lines = selection ? lineSource?.(selection) : null;
    if (!selection || !lines) return;
    if (!selectionAnchor) {
      const anchor = anchorAt(selection);
      updateShown((comment) => ({ ...comment, anchor }));
      return;
    }
    const range = normalizeLineRange(selection);
    const stored = normalizeStoreRange(storeRangeOf(range));
    const anchored = anchorComment(lines, { ...selectionAnchor, startLine: stored.startLine, endLine: stored.endLine });
    if (anchored.startLine === stored.startLine && anchored.endLine === stored.endLine) return;
    followingCodeRef.current = true;
    try {
      setSelection({ ...range, start: anchored.startLine, end: anchored.endLine });
    } finally {
      followingCodeRef.current = false;
    }
  }, [anchorAt, contentVersion, latestRef, selection, selectionAnchor, setSelection, updateShown]);

  const startEdit = React.useCallback((draft: InlineCommentDraft) => {
    const { options: { fromDraftRange: rangeOf }, store, place, fieldsKey, target, targetKey } = latestRef.current;
    if (!target || !targetKey) return;
    const range = normalizeLineRange(rangeOf(draft));
    const edit = { selection: range, text: draft.text, anchor: anchorAt(range), editing: { draftId: draft.id, target, sessionId: currentSessionId, savedText: draft.text } };
    changeCommentFields(store, fieldsKey, (current) => ({
      place,
      fresh: current.fresh?.text.trim() ? current.fresh : undefined,
      edits: { ...current.edits, [targetKey]: edit },
    }));
  }, [anchorAt, currentSessionId, latestRef]);

  const deleteDraft = React.useCallback((draft: InlineCommentDraft) => {
    if (target) removeDraft(target, draft.id);
  }, [removeDraft, target]);

  const saveComment = React.useCallback((textToSave: string, rangeOverride?: TRange): boolean => {
    const targetRange = rangeOverride ?? selection;
    const trimmedText = textToSave.trim();
    if (!targetRange || !trimmedText || !fileLabel) return false;

    if (!target) {
      toast.error(t('inlineComment.toast.selectSessionToSave'));
      return false;
    }

    const openEdit = findShownEdit(store.getState().fields[fieldsKey], targetKey, drafts)?.editing?.draftId;
    if (editingDraftId && openEdit !== editingDraftId) return true;

    const normalizedRange = normalizeLineRange(targetRange);
    const normalizedStoreRange = normalizeStoreRange(toStoreRange(normalizedRange));
    const code = getCodeForRange(normalizedRange);
    const lines = latestRef.current.options.lineSource?.(normalizedRange);
    const context = lines ? commentContext(lines, normalizedStoreRange.startLine, normalizedStoreRange.endLine) : null;
    const anchor = {
      contextBefore: context?.contextBefore,
      contextAfter: context?.contextAfter,
      changedCode: undefined,
    };

    const isNewComment = !openEdit;
    const saved = openEdit
      ? updateDraft(target, openEdit, {
        fileLabel,
        diffFileKey,
        startLine: normalizedStoreRange.startLine,
        endLine: normalizedStoreRange.endLine,
        side: normalizedStoreRange.side,
        code,
        ...anchor,
        language,
        text: trimmedText,
        origin: drafts.find((draft) => draft.id === openEdit)?.origin ?? origin,
      })
      : addDraft(target, {
        source,
        fileLabel,
        diffFileKey,
        startLine: normalizedStoreRange.startLine,
        endLine: normalizedStoreRange.endLine,
        side: normalizedStoreRange.side,
        code,
        ...anchor,
        language,
        text: trimmedText,
        origin,
      }) !== null;
    if (!saved) {
      toast.error(t('inlineComment.toast.noRoom'));
      return false;
    }

    cancel();
    if (isNewComment) {
      requestAnimationFrame(focusChatInput);
    }
    return true;
  }, [addDraft, cancel, diffFileKey, drafts, editingDraftId, fieldsKey, fileLabel, getCodeForRange, language, latestRef, origin, selection, source, store, t, target, targetKey, toStoreRange, updateDraft]);

  return {
    drafts,
    selection,
    setSelection,
    commentText,
    commentImages: shown?.images,
    setCommentText,
    editingDraftId,
    hasUnfinished,
    reset,
    cancel,
    startEdit,
    deleteDraft,
    saveComment,
    fromDraftRange,
  };
}
