import React from 'react';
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
import { anchorComment, commentContext, type CommentAnchorInput, type CommentLineSource } from '@/lib/commentAnchor';
import { keepWaitingComment, takeWaitingComment, type WaitingComment } from '@/lib/fileDrafts';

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
  getCodeForRange: (range: TRange) => string;
  toStoreRange: (range: TRange) => StoreRange;
  fromDraftRange: (draft: InlineCommentDraft) => TRange;
  origin?: DiffCommentOrigin;
  lineSource?: (range: TRange) => CommentLineSource | null;
  contentVersion?: unknown;
  onSelectionMoved?: (range: TRange) => void;
}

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
  const { source, fileLabel, language, getCodeForRange, toStoreRange, fromDraftRange, origin, contentVersion } = options;
  const optionsRef = React.useRef(options);
  React.useEffect(() => {
    optionsRef.current = options;
  });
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

  const [selection, setSelection] = React.useState<TRange | null>(null);
  const [commentText, setCommentText] = React.useState('');
  const [commentImages, setCommentImages] = React.useState<ReadonlyMap<string, File>>();
  const setComment = React.useCallback((text: string, images?: ReadonlyMap<string, File>) => {
    setCommentText(text);
    setCommentImages(images);
  }, []);
  const [editingDraftId, setEditingDraftId] = React.useState<string | null>(null);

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

  React.useEffect(() => {
    if (!target) return;
    const { lineSource, fromDraftRange: rangeOf } = optionsRef.current;
    if (!lineSource) return;
    for (const draft of drafts) {
      const lines = lineSource(rangeOf(draft));
      if (!lines) continue;
      const anchored = anchorComment(lines, draft);
      if (anchored.startLine === draft.startLine && anchored.endLine === draft.endLine && anchored.changedCode === draft.changedCode) continue;
      updateDraft(target, draft.id, { startLine: anchored.startLine, endLine: anchored.endLine, changedCode: anchored.changedCode });
    }
  }, [contentVersion, drafts, target, updateDraft]);

  const selectionAnchorRef = React.useRef<Omit<CommentAnchorInput, 'startLine' | 'endLine'> | null>(null);
  const movedSelectionRef = React.useRef<{ start: number; end: number } | null>(null);
  const resumedCommentRef = React.useRef<{ comment: WaitingComment; lines: LineRangeBase; open: unknown } | null>(null);
  React.useEffect(() => {
    const { lineSource, getCodeForRange: codeOf, toStoreRange: storeRangeOf } = optionsRef.current;
    const lines = selection ? lineSource?.(selection) : null;
    const moved = movedSelectionRef.current;
    movedSelectionRef.current = null;
    const resumed = resumedCommentRef.current;
    resumedCommentRef.current = null;
    if (resumed && resumed.lines === selection) {
      const { code, contextBefore, contextAfter } = resumed.comment;
      selectionAnchorRef.current = { code, contextBefore, contextAfter };
      return;
    }
    if (!selection || !lines) {
      selectionAnchorRef.current = null;
      return;
    }
    const range = normalizeLineRange(selection);
    if (moved && moved.start === range.start && moved.end === range.end && selectionAnchorRef.current) return;
    const stored = normalizeStoreRange(storeRangeOf(range));
    selectionAnchorRef.current = { code: codeOf(range), ...commentContext(lines, stored.startLine, stored.endLine) };
  }, [selection]);
  React.useEffect(() => {
    const anchor = selectionAnchorRef.current;
    const { lineSource, toStoreRange: storeRangeOf, onSelectionMoved } = optionsRef.current;
    const lines = selection ? lineSource?.(selection) : null;
    if (!selection || !anchor || !lines) return;
    const range = normalizeLineRange(selection);
    const stored = normalizeStoreRange(storeRangeOf(range));
    const anchored = anchorComment(lines, { ...anchor, startLine: stored.startLine, endLine: stored.endLine });
    if (anchored.startLine === stored.startLine && anchored.endLine === stored.endLine) return;
    movedSelectionRef.current = { start: anchored.startLine, end: anchored.endLine };
    (onSelectionMoved ?? setSelection)({ ...range, start: anchored.startLine, end: anchored.endLine });
  }, [contentVersion, selection]);

  const reset = React.useCallback(() => {
    setSelection(null);
    setComment('');
    setEditingDraftId(null);
  }, [setComment]);

  const openCommentRef = useLatestRef({ selection, commentText, commentImages, editingDraftId, target, drafts, runtimeKey: getRuntimeKey() });
  const editTargetRef = React.useRef(target);

  const keepComment = React.useCallback((path: string, slot: string, since: number) => {
    const open = openCommentRef.current;
    const resumed = resumedCommentRef.current;
    if (resumed?.open === open) {
      keepWaitingComment(path, slot, resumed.comment, since);
      return;
    }
    if (!open.selection || !open.commentText.trim()) return;
    const stored = normalizeStoreRange(optionsRef.current.toStoreRange(normalizeLineRange(open.selection)));
    keepWaitingComment(path, slot, {
      code: '',
      ...selectionAnchorRef.current,
      startLine: stored.startLine,
      endLine: stored.endLine,
      runtimeKey: open.runtimeKey,
      text: open.commentText,
      images: open.commentImages,
      editing: open.editingDraftId && editTargetRef.current ? { draftId: open.editingDraftId, target: editTargetRef.current } : undefined,
    }, since);
  }, [openCommentRef]);

  const resumeComment = React.useCallback((path: string, slot: string): LineRangeBase | null => {
    const open = openCommentRef.current;
    const taken = takeWaitingComment(path, slot, open.target);
    const comment = taken?.editing && !open.drafts.some((draft) => draft.id === taken.editing?.draftId) ? takeWaitingComment(path, slot, open.target) : taken;
    const editing = comment?.editing;
    if (!comment) {
      reset();
      return null;
    }
    const lines = { start: comment.startLine, end: comment.endLine };
    resumedCommentRef.current = { comment, lines, open };
    editTargetRef.current = editing?.target ?? null;
    setComment(comment.text, comment.images);
    setEditingDraftId(editing?.draftId ?? null);
    return lines;
  }, [openCommentRef, reset, setComment]);

  const cancel = React.useCallback(() => {
    reset();
  }, [reset]);

  const startEdit = React.useCallback((draft: InlineCommentDraft) => {
    const draftRange = normalizeLineRange(fromDraftRange(draft));
    setSelection(draftRange);
    setComment(draft.text);
    setEditingDraftId(draft.id);
    editTargetRef.current = target;
  }, [fromDraftRange, setComment, target]);

  const deleteDraft = React.useCallback((draft: InlineCommentDraft) => {
    if (!target) return;
    removeDraft(target, draft.id);
    if (editingDraftId === draft.id) {
      reset();
    }
  }, [editingDraftId, removeDraft, reset, target]);

  const saveComment = React.useCallback((textToSave: string, rangeOverride?: TRange): boolean => {
    const targetRange = rangeOverride ?? selection;
    const trimmedText = textToSave.trim();
    if (!targetRange || !trimmedText || !fileLabel) return false;

    if (!target) {
      toast.error(t('inlineComment.toast.selectSessionToSave'));
      return false;
    }

    if (editingDraftId && (!drafts.some((draft) => draft.id === editingDraftId)
      || !useInlineCommentDraftStore.getState().getDrafts(target).some((draft) => draft.id === editingDraftId))) {
      reset();
      return true;
    }

    const normalizedRange = normalizeLineRange(targetRange);
    const normalizedStoreRange = normalizeStoreRange(toStoreRange(normalizedRange));
    const code = getCodeForRange(normalizedRange);
    const lines = optionsRef.current.lineSource?.(normalizedRange);
    const context = lines ? commentContext(lines, normalizedStoreRange.startLine, normalizedStoreRange.endLine) : null;
    const anchor = {
      contextBefore: context?.contextBefore,
      contextAfter: context?.contextAfter,
      changedCode: undefined,
    };

    const isNewComment = !editingDraftId;
    const saved = editingDraftId
      ? updateDraft(target, editingDraftId, {
        fileLabel,
        diffFileKey,
        startLine: normalizedStoreRange.startLine,
        endLine: normalizedStoreRange.endLine,
        side: normalizedStoreRange.side,
        code,
        ...anchor,
        language,
        text: trimmedText,
        origin: drafts.find((draft) => draft.id === editingDraftId)?.origin ?? origin,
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

    reset();
    if (isNewComment) {
      requestAnimationFrame(focusChatInput);
    }
    return true;
  }, [addDraft, diffFileKey, drafts, editingDraftId, fileLabel, getCodeForRange, language, origin, reset, selection, source, t, target, toStoreRange, updateDraft]);

  return {
    drafts,
    selection,
    setSelection,
    commentText,
    setCommentText: setComment,
    commentImages,
    editingDraftId,
    setEditingDraftId,
    reset,
    keepComment,
    resumeComment,
    cancel,
    startEdit,
    deleteDraft,
    saveComment,
    fromDraftRange,
  };
}
