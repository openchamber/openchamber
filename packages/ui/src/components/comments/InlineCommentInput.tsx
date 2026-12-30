import React, { useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { textareaCaretCoords } from '@/components/inline-picker/placement';
import { isPastedInput } from '@/components/inline-picker/useTextareaInlinePicker';
import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useLatestRef } from '@/hooks/useLatestRef';
import { useFittedCommentField } from '@/hooks/useFittedCommentField';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { formatShortcutForDisplay } from '@/lib/shortcuts';
import { FloatingCommentPill } from './FloatingCommentPill';
import { COMMENT_FIELD_CLASS } from './commentFieldClass';
import { useCommentImagePaste } from './useCommentImagePaste';
import { useCommentFieldPicker } from './useCommentFieldPicker';
import { useCommentEnterSubmit } from './useCommentEnterSubmit';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { guestActionsWhere } from '@/lib/guests/actions';
import { runGuestAction } from '@/lib/guests/run-action';
import { useChatGuestScope } from '@/lib/guests/machine-scope-context';
import type { CommentImages } from '@/lib/unfinishedComments';

export interface InlineCommentInputProps {
  initialText?: string;
  initialImages?: CommentImages;
  onTextChange?: (text: string, images: CommentImages) => void;
  onSave: (text: string, range?: { start: number; end: number; side?: 'additions' | 'deletions' }) => boolean | void;
  onCancel: () => void;
  fileLabel?: string;
  lineRange?: { start: number; end: number; side?: 'additions' | 'deletions' };
  isEditing?: boolean;
  className?: string;
  maxWidth?: number;
  bandColor?: string;
  floating?: boolean;
  band?: boolean;
  wholeFile?: boolean;
  saveLabel?: string;
  saving?: boolean;
  review?: {
    add: (text: string, range?: { start: number; end: number; side?: 'additions' | 'deletions' }) => Promise<boolean>;
    suggestionCode?: () => string;
  };
}

const baseName = (path: string) => path.split('/').pop() || path;

export function InlineCommentInput({
  initialText = '',
  initialImages,
  onTextChange,
  onSave,
  onCancel,
  fileLabel,
  lineRange,
  isEditing = false,
  className,
  maxWidth,
  bandColor,
  floating = false,
  band = true,
  wholeFile = false,
  saveLabel,
  saving = false,
  review,
}: InlineCommentInputProps) {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const chatScope = useChatGuestScope();
  const lineActions = guestActionsWhere(useGuestActions(), 'diff');
  const [text, setText] = React.useState(initialText);
  const [closeTooltipOpen, setCloseTooltipOpen] = React.useState(false);
  const [addingToReview, setAddingToReview] = React.useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const saveShortcut = formatShortcutForDisplay('enter');

  const handleTextChange = (value: string) => {
    setText(value);
    if (!value.trim()) setCloseTooltipOpen(false);
    onTextChange?.(value, imagePaste.snapshotPastedImages());
  };

  useFittedCommentField(textareaRef, text);

  const stableRangeRef = useRef(lineRange);
  useEffect(() => {
    if (lineRange) {
      stableRangeRef.current = lineRange;
    }
  }, [lineRange]);

  const normalizeRange = (range?: { start: number; end: number; side?: 'additions' | 'deletions' }) => {
    if (!range) return undefined;
    const start = Math.min(range.start, range.end);
    const end = Math.max(range.start, range.end);
    return { ...range, start, end };
  };

  const displayRange = normalizeRange(lineRange);
  const rangeLabel = wholeFile
    ? t('inlineComment.range.wholeFile')
    : !displayRange ? null
    : displayRange.start === displayRange.end
      ? t('review.range.line', { line: displayRange.start })
      : t('inlineComment.range.lines', { start: displayRange.start, end: displayRange.end });
  const ariaLabel = [
    fileLabel,
    displayRange ? t('inlineComment.range.lines', { start: displayRange.start, end: displayRange.end }) : null,
  ].filter(Boolean).join(' • ') || t('inlineComment.actions.comment');

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.focus({ preventScroll: true });
    const end = textarea.value.length;
    textarea.setSelectionRange(end, end);
    if (isMobile) textarea.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    if (document.activeElement === textarea) return;
    const shown = new ResizeObserver(() => {
      if (textarea.getClientRects().length === 0) return;
      shown.disconnect();
      if (document.activeElement === document.body) textarea.focus({ preventScroll: true });
    });
    shown.observe(textarea);
    return () => shown.disconnect();
  }, [isMobile]);

  const imagePaste = useCommentImagePaste(initialImages);
  const pendingCaretRef = useRef<number | null>(null);
  React.useLayoutEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    textareaRef.current?.setSelectionRange(caret, caret);
  }, [text]);

  const replaceRange = (from: number, to: number, insert: string) => {
    const current = textareaRef.current?.value ?? text;
    pendingCaretRef.current = from + insert.length;
    handleTextChange(`${current.slice(0, from)}${insert}${current.slice(to)}`);
    textareaRef.current?.focus();
  };

  const getCaret = React.useCallback(() => textareaRef.current?.selectionStart ?? 0, []);
  const caretCoords = React.useCallback((position: number) => (textareaRef.current ? textareaCaretCoords(textareaRef.current, position) : null), []);
  const fieldPicker = useCommentFieldPicker({ text, getCaret, replaceRange, caretCoords });
  const commentKeys = useCommentEnterSubmit();

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const pasted = imagePaste.takePastedImages(event.clipboardData, field.value, {
      start: field.selectionStart,
      end: field.selectionEnd,
    });
    if (!pasted) return;
    event.preventDefault();
    replaceRange(pasted.from, pasted.to, pasted.insertion);
  };

  const save = () => {
    if (text.trim() && !saving) {
      const landing = isEditing ? imagePaste.landCitedImages(text) : null;
      if (landing) {
        if (landingRef.current) return;
        landingRef.current = true;
        void landing.then((landed) => {
          landingRef.current = false;
          if (landed) saveRef.current();
        });
        return;
      }
      if (onSave(text, normalizeRange(stableRangeRef.current)) === false) return;
      void imagePaste.attachCitedImages(text);
    }
  };

  const landingRef = useRef(false);
  const saveRef = useLatestRef(save);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isIMECompositionEvent(event)) return;
    if (fieldPicker.handleKeyDown(event)) return;
    if (event.key === 'Enter' && commentKeys.shouldSubmit(event)) {
      event.preventDefault();
      save();
    }
  };

  const handleContainerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || isIMECompositionEvent(event)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  };

  const addToReview = async () => {
    if (!review || !text.trim() || addingToReview) return;
    setAddingToReview(true);
    try {
      await review.add(text, normalizeRange(stableRangeRef.current));
    } finally {
      setAddingToReview(false);
    }
  };

  const suggestionCode = review?.suggestionCode;
  const insertSuggestion = () => {
    if (!suggestionCode) return;
    const field = textareaRef.current;
    const from = field?.selectionStart ?? text.length;
    const to = field?.selectionEnd ?? text.length;
    const lead = from > 0 && text[from - 1] !== '\n' ? '\n' : '';
    replaceRange(from, to, `${lead}\`\`\`suggestion\n${suggestionCode()}\n\`\`\`\n`);
  };

  const handleSaveClick = (e: React.MouseEvent | React.TouchEvent | React.PointerEvent) => {
    e.stopPropagation();
    save();
  };

  const handleCancelClick = (e: React.MouseEvent | React.TouchEvent | React.PointerEvent) => {
    e.stopPropagation();
    onCancel();
  };

  const hasText = Boolean(text.trim());
  const compactAttach = isMobile && Boolean(suggestionCode) && !saveLabel;

  const commentContext = (
    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
      {fileLabel ? <span className="min-w-0 truncate font-medium text-foreground" title={fileLabel}>{baseName(fileLabel)}</span> : null}
      {rangeLabel ? <span className="shrink-0 whitespace-nowrap">{rangeLabel}</span> : null}
    </span>
  );

  const field = (
    <textarea
      ref={textareaRef}
      rows={floating ? 1 : 2}
      value={text}
      onChange={(event) => {
        handleTextChange(event.target.value);
        fieldPicker.sync(event.target.value, event.target.selectionStart, !isPastedInput(event.nativeEvent));
      }}
      onSelect={(event) => fieldPicker.sync(event.currentTarget.value, event.currentTarget.selectionStart, false)}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      enterKeyHint={commentKeys.returnKeySends ? 'send' : undefined}
      placeholder={isMobile
        ? t('inlineComment.input.placeholderShort')
        : t('inlineComment.input.placeholder', { shortcut: saveShortcut })}
      aria-label={ariaLabel}
      spellCheck
      className={cn(
        COMMENT_FIELD_CLASS,
        floating ? 'flex-1 py-1.5' : 'block w-full px-3 pb-1 pt-2',
        isMobile && 'text-base leading-6'
      )}
      style={{ minHeight: 0 }}
    />
  );

  return (
    <div
      className={cn(
        'w-full max-w-[min(100%,calc(var(--oc-editor-width,100vw)-var(--oc-editor-gutter-width,0px)))] font-sans',
        !floating && band && 'oc-inline-comment-band px-3 py-2',
        className
      )}
      style={{
        maxWidth: maxWidth ? `${Math.max(200, Math.floor(maxWidth))}px` : undefined,
        backgroundColor: floating || !band ? undefined : bandColor,
      }}
      data-comment-input="true"
      onKeyDown={handleContainerKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {floating ? (
        <FloatingCommentPill hasText={hasText} onCancel={handleCancelClick} onSubmit={handleSaveClick} submitLabel={t('inlineComment.actions.comment')} submitIcon="attachment-2">
          {fieldPicker.picker}
          {field}
        </FloatingCommentPill>
      ) : (
        <div className="oc-raised oc-field relative rounded-lg bg-[var(--surface-elevated)] text-foreground">
          {fieldPicker.picker}
          {isMobile ? <div className="px-3 pt-2">{commentContext}</div> : null}
          {field}
          <div className="flex min-w-0 items-center gap-1.5 pb-1.5 pe-1.5 ps-3">
            {isMobile ? null : commentContext}
            <div className={isMobile ? 'flex flex-1 flex-wrap items-center justify-end gap-1.5' : 'contents'}>
            {fileLabel && lineRange ? lineActions.map((entry) => {
              const runLineAction = () => void runGuestAction(entry, {
                kind: 'diff',
                action: entry.action.id,
                directory: resolveEffectiveDirectory() || null,
                path: fileLabel,
                startLine: lineRange.start,
                endLine: lineRange.end,
                ...(lineRange.side ? { side: lineRange.side } : {}),
              }, t, undefined, chatScope);
              return isMobile ? (
                <Button key={`${entry.guest.id}:${entry.action.id}`} type="button" variant="ghost" size="sm" className="min-w-0 shrink gap-1.5 px-1.5 text-muted-foreground" onClick={runLineAction}>
                  <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="size-4 shrink-0" />
                  <span className="truncate">{entry.action.label}</span>
                </Button>
              ) : (
                <Tooltip key={`${entry.guest.id}:${entry.action.id}`}>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0 text-muted-foreground"
                      aria-label={entry.action.label}
                      onClick={runLineAction}
                    >
                      <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6}>{entry.action.label}</TooltipContent>
                </Tooltip>
              );
            }) : null}
            {suggestionCode && isMobile ? (
              <Button type="button" variant="ghost" size="sm" className="me-auto shrink-0 px-0 text-muted-foreground" onClick={insertSuggestion}>
                {t('review.action.suggest')}
              </Button>
            ) : suggestionCode ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground" onClick={insertSuggestion} aria-label={t('review.action.suggest')}>
                    <Icon name="code-box" className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{t('review.action.suggest')}</TooltipContent>
              </Tooltip>
            ) : null}
            {review ? (
              <Button type="button" variant="outline" size={isMobile ? 'sm' : 'xs'} className="shrink-0" onClick={() => void addToReview()} disabled={!text.trim() || addingToReview} aria-busy={addingToReview}>
                <ButtonFeedback state={addingToReview ? 'pending' : null}>{t('review.action.addToReview')}</ButtonFeedback>
              </Button>
            ) : null}
            <Tooltip open={hasText && closeTooltipOpen} onOpenChange={(next) => setCloseTooltipOpen(hasText && next)}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={!hasText}
                  tabIndex={hasText ? 0 : -1}
                  aria-hidden={!hasText}
                  className={cn(
                    'shrink-0 text-muted-foreground transition-[opacity,transform,color,background-color] duration-150',
                    hasText ? 'scale-100 opacity-100' : 'pointer-events-none scale-90 opacity-0',
                    isMobile ? 'size-8' : 'size-7',
                  )}
                  aria-label={t('inlineComment.actions.cancel')}
                  onClick={handleCancelClick}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                >
                  <Icon name="close" className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={6}>{t('inlineComment.actions.cancel')}</TooltipContent>
            </Tooltip>
            <Button
              type="button"
              size={compactAttach ? 'icon' : isMobile ? 'sm' : 'xs'}
              className="shrink-0"
              aria-label={saveLabel ?? t('review.action.attach')}
              onClick={handleSaveClick}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              disabled={!text.trim() || saving}
              aria-busy={saving}
            >
              <ButtonFeedback state={saving ? 'pending' : null}>
                {saveLabel ? null : <Icon name="attachment-2" className="size-3.5" />}
                {compactAttach ? null : saveLabel ?? t('review.action.attach')}
                {isMobile ? null : <span className="text-[0.6875rem] opacity-70">{saveShortcut}</span>}
              </ButtonFeedback>
            </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
