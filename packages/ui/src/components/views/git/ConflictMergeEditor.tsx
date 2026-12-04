import React from 'react';
import type { Extension } from '@codemirror/state';
import { RangeSetBuilder } from '@codemirror/state';
import { EditorView, ViewPlugin, Decoration, type DecorationSet, type ViewUpdate } from '@codemirror/view';

import { Button } from '@/components/ui/button';
import { CodeMirrorEditor } from '@/components/ui/CodeMirrorEditor';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { createFlexokiCodeMirrorTheme } from '@/lib/codemirror/flexokiTheme';
import { getLanguageFromExtension } from '@/lib/toolHelpers';
import { codeHighlightExtension } from '@/lib/codemirror/codeHighlight';
import { languageByExtension } from '@/lib/codemirror/languageByExtension';
import { getCodeTokenTheme } from '@/lib/shiki/appThemeRegistry';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import type { QuickPushConflictFileDetail } from '@/lib/api/quick-push';
import {
  composeConflictMerge,
  countResolvedConflictBlocks,
  createConflictChoices,
  type ConflictBlockChoice,
  type ConflictRange,
} from '@/lib/git/quick-push/conflict-merge';

type ConflictSide = 'left' | 'right';

interface ConnectorBand {
  key: string;
  applied: boolean;
  points: string;
}

interface ConflictMergeEditorProps {
  filePath: string;
  detail: QuickPushConflictFileDetail;
  oursLabel: string;
  theirsLabel: string;
  onApply: (content: string) => Promise<void>;
  onResolveSide: (side: 'ours' | 'theirs') => Promise<void>;
  onProgressChange?: (resolved: number, total: number) => void;
  onClose: () => void;
  hasNextPending?: boolean;
}

const createRangeHighlightExtension = (
  ranges: ConflictRange[],
  className: string,
): Extension => {
  if (ranges.length === 0) return [];
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = this.build(update.view);
      }
    }

    build(view: EditorView) {
      const builder = new RangeSetBuilder<Decoration>();
      for (const range of ranges) {
        if (range.end < range.start) continue;
        const start = Math.max(1, range.start);
        const end = Math.max(start, range.end);
        for (let lineNo = start; lineNo <= end && lineNo <= view.state.doc.lines; lineNo += 1) {
          const line = view.state.doc.line(lineNo);
          builder.add(line.from, line.from, Decoration.line({ class: className }));
        }
      }
      return builder.finish();
    }
  }, { decorations: (value) => value.decorations });
};

const hasConflictMarkers = (text: string): boolean => text
  .split(/\r?\n/)
  .some((line) => /^<<<<<<<(?:\s|$)/.test(line) || /^>>>>>>>(?:\s|$)/.test(line));

const splitTextLines = (text: string): string[] => (text.length === 0 ? [] : text.split('\n'));

const normalizeBlockLine = (line: string): string => line.replace(/\r$/, '').replace(/\s+$/, '');

const findBlockLineInText = (fileText: string, blockText: string): number => {
  if (!blockText) return 0;
  const fileLines = splitTextLines(fileText);
  const blockLines = splitTextLines(blockText);
  while (blockLines.length > 0 && blockLines[0] === '') blockLines.shift();
  while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') blockLines.pop();
  if (blockLines.length === 0) return 0;
  const locate = (file: string[], block: string[]): number => {
    for (let index = 0; index <= file.length - block.length; index += 1) {
      if (block.every((line, offset) => file[index + offset] === line)) return index + 1;
    }
    return 0;
  };
  const exact = locate(fileLines, blockLines);
  if (exact > 0) return exact;
  return locate(fileLines.map(normalizeBlockLine), blockLines.map(normalizeBlockLine));
};

export const ConflictMergeEditor: React.FC<ConflictMergeEditorProps> = ({
  filePath,
  detail,
  oursLabel,
  theirsLabel,
  onApply,
  onResolveSide,
  onProgressChange,
  onClose,
  hasNextPending = false,
}) => {
  const { t } = useI18n();
  const { currentTheme } = useThemeSystem();

  const initialChoices = React.useMemo<ConflictBlockChoice[]>(
    () => createConflictChoices(detail),
    [detail],
  );
  const initialMerge = React.useMemo(
    () => composeConflictMerge(detail, initialChoices),
    [detail, initialChoices],
  );

  const [choices, setChoices] = React.useState<ConflictBlockChoice[]>(initialChoices);
  const [resultText, setResultText] = React.useState(initialMerge.text);
  const [ranges, setRanges] = React.useState<ConflictRange[]>(initialMerge.ranges);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [wholeFileSide, setWholeFileSide] = React.useState<'ours' | 'theirs' | null>(null);
  const [applying, setApplying] = React.useState(false);
  const [applyError, setApplyError] = React.useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const [pendingConfirm, setPendingConfirm] = React.useState<
    | { kind: 'apply-base'; unresolved: number }
    | { kind: 'overwrite-manual'; index: number; side: ConflictSide; value: boolean }
    | { kind: 'resolve-side'; side: 'ours' | 'theirs' }
    | null
  >(null);
  const [centerArrowTops, setCenterArrowTops] = React.useState<Array<number | null>>([]);
  const [connectorBands, setConnectorBands] = React.useState<ConnectorBand[]>([]);

  const leftViewRef = React.useRef<EditorView | null>(null);
  const centerViewRef = React.useRef<EditorView | null>(null);
  const rightViewRef = React.useRef<EditorView | null>(null);
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const overlayFrameRef = React.useRef<number | null>(null);
  const syncingScrollRef = React.useRef(false);
  const composedTextRef = React.useRef(initialMerge.text);

  const dirty = resultText !== initialMerge.text || wholeFileSide !== null;

  const resolvedBlockCount = wholeFileSide
    ? detail.blocks.length
    : countResolvedConflictBlocks(choices);
  const unresolvedBlockCount = Math.max(0, detail.blocks.length - resolvedBlockCount);

  React.useEffect(() => {
    onProgressChange?.(resolvedBlockCount, detail.blocks.length);
  }, [detail.blocks.length, onProgressChange, resolvedBlockCount]);

  const highlightLanguage = getLanguageFromExtension(filePath);

  const baseExtensions = React.useMemo<Extension[]>(() => {
    const themeExtension = createFlexokiCodeMirrorTheme(currentTheme);
    const extensions: Extension[] = [themeExtension];
    const language = languageByExtension(filePath);
    if (language) extensions.push(language);
    if (highlightLanguage) {
      extensions.push(codeHighlightExtension({
        language: highlightLanguage,
        theme: getCodeTokenTheme(currentTheme).zed,
      }));
    }
    return extensions;
  }, [currentTheme, filePath, highlightLanguage]);

  const centreHighlights = React.useMemo(() => {
    const pending: ConflictRange[] = [];
    const applied: ConflictRange[] = [];
    ranges.forEach((range, index) => {
      const choice = choices[index];
      if (choice?.left || choice?.right) {
        applied.push(range);
      } else {
        pending.push(range);
      }
    });
    return { pending, applied };
  }, [choices, ranges]);

  const oursRanges = React.useMemo(
    () => detail.blocks
      .map((block) => {
        const start = block.oursStartLine > 0
          ? block.oursStartLine
          : findBlockLineInText(detail.oursText, block.oursText);
        if (start <= 0) return null;
        return {
          start,
          end: start + Math.max(0, splitTextLines(block.oursText).length - 1),
        };
      })
      .filter((range): range is ConflictRange => range !== null),
    [detail.blocks, detail.oursText],
  );
  const theirsRanges = React.useMemo(
    () => detail.blocks
      .map((block) => {
        const start = block.theirsStartLine > 0
          ? block.theirsStartLine
          : findBlockLineInText(detail.theirsText, block.theirsText);
        if (start <= 0) return null;
        return {
          start,
          end: start + Math.max(0, splitTextLines(block.theirsText).length - 1),
        };
      })
      .filter((range): range is ConflictRange => range !== null),
    [detail.blocks, detail.theirsText],
  );

  const centerExtensions = React.useMemo<Extension[]>(() => [
    ...baseExtensions,
    createRangeHighlightExtension(centreHighlights.pending, 'oc-cm-conflict-line'),
    createRangeHighlightExtension(centreHighlights.applied, 'oc-cm-conflict-line-applied'),
  ], [baseExtensions, centreHighlights]);

  const leftExtensions = React.useMemo<Extension[]>(() => [
    ...baseExtensions,
    createRangeHighlightExtension(oursRanges, 'oc-cm-conflict-line'),
  ], [baseExtensions, oursRanges]);

  const rightExtensions = React.useMemo<Extension[]>(() => [
    ...baseExtensions,
    createRangeHighlightExtension(theirsRanges, 'oc-cm-conflict-line'),
  ], [baseExtensions, theirsRanges]);

  const computeOverlay = React.useCallback(() => {
    const host = gridRef.current;
    const leftView = leftViewRef.current;
    const centerView = centerViewRef.current;
    if (!host || !leftView || !centerView) return;

    const hostRect = host.getBoundingClientRect();
    const leftRect = leftView.dom.getBoundingClientRect();
    const centerRect = centerView.dom.getBoundingClientRect();
    const rtl = window.getComputedStyle(host).direction === 'rtl';

    const lineBounds = (view: EditorView, startLine: number, endLine: number) => {
      const doc = view.state.doc;
      const start = Math.min(Math.max(1, startLine), doc.lines);
      const end = Math.min(Math.max(start, endLine), doc.lines);
      const topCoords = view.coordsAtPos(doc.line(start).from);
      if (!topCoords) return null;
      const bottomCoords = view.coordsAtPos(doc.line(end).to);
      if (!bottomCoords) return null;
      return {
        top: Math.max(0, topCoords.top - hostRect.top),
        bottom: Math.min(hostRect.height, bottomCoords.bottom - hostRect.top + 1),
        firstLineCenter: ((topCoords.top + topCoords.bottom) / 2) - hostRect.top,
      };
    };

    const arrowTops: Array<number | null> = [];
    const bands: ConnectorBand[] = [];

    ranges.forEach((range, index) => {
      const center = lineBounds(centerView, range.start, range.end);
      if (!center) {
        arrowTops.push(null);
        return;
      }
      const buttonTop = center.firstLineCenter - 12;
      arrowTops.push(buttonTop >= 0
        ? Math.min(buttonTop, hostRect.height - 24)
        : null);

      const block = detail.blocks[index];
      if (!block) return;
      const oursLines = splitTextLines(block.oursText).length;
      const oursStart = block.oursStartLine > 0
        ? block.oursStartLine
        : findBlockLineInText(detail.oursText, block.oursText);
      if (oursStart <= 0 || oursLines === 0) return;
      const left = lineBounds(leftView, oursStart, oursStart + oursLines - 1);
      if (!left) return;
      if (left.top > hostRect.height || left.bottom < 0 || center.top > hostRect.height || center.bottom < 0) return;

      const gutter = rtl ? leftRect.left - centerRect.right : centerRect.left - leftRect.right;
      if (gutter < 8) return;
      const leftX = (rtl ? leftRect.left : leftRect.right) - hostRect.left;
      const centerX = (rtl ? centerRect.right : centerRect.left) - hostRect.left;
      bands.push({
        key: `${index}`,
        applied: Boolean(choices[index]?.left || choices[index]?.right),
        points: `${leftX},${left.top} ${centerX},${center.top} ${centerX},${center.bottom} ${leftX},${left.bottom}`,
      });
    });

    setCenterArrowTops(arrowTops);
    setConnectorBands(bands);
  }, [choices, detail.blocks, detail.oursText, ranges]);

  const scheduleOverlay = React.useCallback(() => {
    if (overlayFrameRef.current != null) return;
    overlayFrameRef.current = window.requestAnimationFrame(() => {
      overlayFrameRef.current = null;
      computeOverlay();
    });
  }, [computeOverlay]);

  React.useEffect(() => {
    scheduleOverlay();
    return () => {
      if (overlayFrameRef.current != null) {
        window.cancelAnimationFrame(overlayFrameRef.current);
        overlayFrameRef.current = null;
      }
    };
  }, [scheduleOverlay, resultText]);

  React.useEffect(() => {
    const host = gridRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => scheduleOverlay());
    observer.observe(host);
    return () => observer.disconnect();
  }, [scheduleOverlay]);

  const syncScroll = React.useCallback((source: 'left' | 'center' | 'right') => {
    if (syncingScrollRef.current) return;
    const sourceView = source === 'left'
      ? leftViewRef.current
      : source === 'center'
        ? centerViewRef.current
        : rightViewRef.current;
    if (!sourceView) return;
    syncingScrollRef.current = true;
    for (const view of [leftViewRef.current, centerViewRef.current, rightViewRef.current]) {
      if (!view || view === sourceView) continue;
      view.scrollDOM.scrollTop = sourceView.scrollDOM.scrollTop;
      view.scrollDOM.scrollLeft = sourceView.scrollDOM.scrollLeft;
    }
    window.requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
    scheduleOverlay();
  }, [scheduleOverlay]);

  const attachScrollSync = React.useCallback((view: EditorView, source: 'left' | 'center' | 'right') => {
    const handler = () => syncScroll(source);
    view.scrollDOM.addEventListener('scroll', handler, { passive: true });
  }, [syncScroll]);

  const navigateTo = React.useCallback((index: number) => {
    if (ranges.length === 0) return;
    const bounded = ((index % ranges.length) + ranges.length) % ranges.length;
    setActiveIndex(bounded);
    const view = centerViewRef.current;
    const range = ranges[bounded];
    if (view && range) {
      const line = Math.min(Math.max(1, range.start), view.state.doc.lines);
      const pos = view.state.doc.line(line).from;
      view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
      scheduleOverlay();
    }
  }, [ranges, scheduleOverlay]);

  const applyBlockChoice = React.useCallback((index: number, side: ConflictSide, value: boolean) => {
    const next = choices.map((choice, choiceIndex) => (
      choiceIndex === index ? { ...choice, [side]: value } : choice
    ));
    const merged = composeConflictMerge(detail, next);
    setChoices(next);
    setRanges(merged.ranges);
    setResultText(merged.text);
    setWholeFileSide(null);
    composedTextRef.current = merged.text;
  }, [choices, detail]);

  const setBlockChoice = React.useCallback((index: number, side: ConflictSide, value: boolean) => {
    if (resultText !== composedTextRef.current) {
      setPendingConfirm({ kind: 'overwrite-manual', index, side, value });
      return;
    }
    applyBlockChoice(index, side, value);
  }, [applyBlockChoice, resultText]);

  const handleAcceptWholeFile = React.useCallback((side: 'ours' | 'theirs') => {
    const nextText = side === 'ours' ? detail.oursText : detail.theirsText;
    setResultText(nextText);
    setWholeFileSide(side);
    setRanges([]);
    setChoices(detail.blocks.map(() => ({
      left: side === 'ours',
      right: side === 'theirs',
    })));
    composedTextRef.current = nextText;
  }, [detail]);

  const requestAcceptWholeFile = React.useCallback((side: 'ours' | 'theirs') => {
    const exists = side === 'ours' ? detail.oursExists : detail.theirsExists;
    if (!exists) {
      setPendingConfirm({ kind: 'resolve-side', side });
      return;
    }
    handleAcceptWholeFile(side);
  }, [detail, handleAcceptWholeFile]);

  const performApply = React.useCallback(async () => {
    setApplyError(null);
    if (hasConflictMarkers(resultText)) {
      setApplyError(t('gitView.conflictManager.editor.markersRemaining'));
      return;
    }
    setApplying(true);
    try {
      await onApply(resultText);
    } catch (error) {
      setApplyError(error instanceof Error ? error.message : String(error));
    } finally {
      setApplying(false);
    }
  }, [onApply, resultText, t]);

  const handleApply = React.useCallback(() => {
    if (unresolvedBlockCount > 0) {
      setPendingConfirm({ kind: 'apply-base', unresolved: unresolvedBlockCount });
      return;
    }
    void performApply();
  }, [performApply, unresolvedBlockCount]);

  const requestClose = React.useCallback(() => {
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }, [dirty, onClose]);

  const confirmPendingAction = React.useCallback(() => {
    const pending = pendingConfirm;
    setPendingConfirm(null);
    if (!pending) return;
    if (pending.kind === 'apply-base') {
      void performApply();
      return;
    }
    if (pending.kind === 'resolve-side') {
      void onResolveSide(pending.side);
      return;
    }
    applyBlockChoice(pending.index, pending.side, pending.value);
  }, [applyBlockChoice, onResolveSide, pendingConfirm, performApply]);

  const positionLabel = ranges.length > 0
    ? t('gitView.conflictManager.editor.position', {
        current: Math.min(activeIndex + 1, ranges.length),
        total: ranges.length,
      })
    : t('gitView.conflictManager.editor.noBlocks');

  const resolvedFile = !detail.hasUnmergedStages;

  if (detail.isBinary) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="typography-ui-label font-medium text-foreground">{filePath}</p>
            <p className="typography-meta text-muted-foreground">
              {resolvedFile
                ? t('gitView.conflictManager.editor.alreadyResolvedHint')
                : t('gitView.conflictManager.editor.binaryHint')}
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={requestClose} aria-label={t('gitView.conflictManager.close')}>
            <Icon name="close" className="size-4" />
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => { void onResolveSide('ours'); }}
            disabled={resolvedFile}
            title={resolvedFile ? t('gitView.conflictManager.editor.alreadyResolvedHint') : undefined}
          >
            {t('gitView.conflictManager.acceptOurs')}
          </Button>
          <Button
            variant="outline"
            onClick={() => { void onResolveSide('theirs'); }}
            disabled={resolvedFile}
            title={resolvedFile ? t('gitView.conflictManager.editor.alreadyResolvedHint') : undefined}
          >
            {t('gitView.conflictManager.acceptTheirs')}
          </Button>
        </div>
        {confirmDiscard ? (
          <div className="rounded-lg border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-4">
            <p className="typography-ui-label text-foreground">{t('gitView.conflictManager.editor.discardTitle')}</p>
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(false)}>
                {t('gitView.conflictManager.editor.continueEditing')}
              </Button>
              <Button variant="destructive" size="sm" onClick={onClose}>
                {t('gitView.conflictManager.editor.discard')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const sideButtonClass = 'absolute z-10 flex size-6 items-center justify-center rounded-md border border-[var(--interactive-border)] bg-[var(--surface-elevated)] shadow-sm hover:bg-[var(--surface-muted)]';

  const renderGutterButtons = (side: ConflictSide) => {
    if (wholeFileSide) return null;
    return centerArrowTops.map((top, index) => {
      if (top == null) return null;
      const choice = choices[index] ?? { left: false, right: false };
      const accepted = side === 'left' ? choice.left : choice.right;
      const acceptLabel = side === 'left'
        ? t('gitView.conflictManager.editor.applyOursBlock')
        : t('gitView.conflictManager.editor.applyTheirsBlock');
      const ignoreLabel = side === 'left'
        ? t('gitView.conflictManager.editor.ignoreOursBlock')
        : t('gitView.conflictManager.editor.ignoreTheirsBlock');
      return (
        <React.Fragment key={`${side}-${index}`}>
          <button
            type="button"
            className={cn(sideButtonClass, 'start-0.5', accepted
              ? 'border-[var(--status-success-border)] text-[var(--status-success)]'
              : 'text-[var(--interactive-focus-ring)]')}
            style={{ top }}
            onClick={() => setBlockChoice(index, side, true)}
            title={acceptLabel}
            aria-label={acceptLabel}
          >
            <Icon name="check" className="size-3.5" />
          </button>
          <button
            type="button"
            className={cn(sideButtonClass, 'start-[28px] text-muted-foreground')}
            style={{ top }}
            onClick={() => setBlockChoice(index, side, false)}
            title={ignoreLabel}
            aria-label={ignoreLabel}
          >
            <Icon name="close" className="size-3.5" />
          </button>
        </React.Fragment>
      );
    });
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate typography-ui-label font-medium text-foreground" title={filePath}>
            {t('gitView.conflictManager.editor.title', { path: filePath })}
          </p>
          <p className="typography-meta text-muted-foreground">{positionLabel}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigateTo(activeIndex - 1)}
            disabled={ranges.length === 0}
            title={t('gitView.conflictManager.editor.previous')}
            aria-label={t('gitView.conflictManager.editor.previous')}
          >
            <Icon name="arrow-up-s" className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigateTo(activeIndex + 1)}
            disabled={ranges.length === 0}
            title={t('gitView.conflictManager.editor.next')}
            aria-label={t('gitView.conflictManager.editor.next')}
          >
            <Icon name="arrow-down-s" className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={requestClose} aria-label={t('gitView.conflictManager.close')}>
            <Icon name="close" className="size-4" />
          </Button>
        </div>
      </div>

      {applyError ? (
        <div className="rounded-lg bg-[var(--status-error-bg)] px-3 py-2 typography-meta text-[var(--status-error)]">
          {applyError}
        </div>
      ) : null}

      <div ref={gridRef} className="relative flex min-h-0 flex-1 flex-col">
        <div
          className="grid min-h-0 flex-1 grid-cols-1 overflow-x-auto md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)_56px_minmax(0,1fr)]"
          style={{ minHeight: '360px' }}
        >
          <div className="flex min-h-[320px] min-w-0 flex-col border-b border-[var(--interactive-border)] md:border-b-0 md:border-e">
            <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-[var(--interactive-border)] px-2">
              <span className="truncate typography-micro text-muted-foreground" title={oursLabel}>
                {oursLabel}
              </span>
            </div>
            <div className="min-h-0 flex-1">
              <CodeMirrorEditor
                value={detail.oursText}
                onChange={() => undefined}
                readOnly
                extensions={leftExtensions}
                className="h-full"
                onViewReady={(view) => {
                  leftViewRef.current = view;
                  attachScrollSync(view, 'left');
                  scheduleOverlay();
                }}
              />
            </div>
          </div>

          <div className="relative hidden md:block">
            {renderGutterButtons('left')}
          </div>

          <div className="relative flex min-h-[320px] min-w-0 flex-col border-b border-[var(--interactive-border)] md:border-b-0 md:border-e">
            <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-[var(--interactive-border)] px-2">
              <span className="typography-micro text-foreground">
                {wholeFileSide
                  ? t('gitView.conflictManager.editor.resultWholeSide', {
                      side: wholeFileSide === 'ours'
                        ? t('gitView.conflictManager.ours')
                        : t('gitView.conflictManager.theirs'),
                    })
                  : t('gitView.conflictManager.editor.result')}
              </span>
            </div>
            <div className="min-h-0 flex-1">
              <CodeMirrorEditor
                value={resultText}
                onChange={(value) => {
                  setResultText(value);
                  setWholeFileSide(null);
                }}
                extensions={centerExtensions}
                className="h-full"
                enableSearch
                onViewReady={(view) => {
                  centerViewRef.current = view;
                  attachScrollSync(view, 'center');
                  scheduleOverlay();
                }}
              />
            </div>
          </div>

          <div className="relative hidden md:block">
            {renderGutterButtons('right')}
          </div>

          <div className="flex min-h-[320px] min-w-0 flex-col">
            <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-[var(--interactive-border)] px-2">
              <span className="truncate typography-micro text-muted-foreground" title={theirsLabel}>
                {theirsLabel}
              </span>
            </div>
            <div className="min-h-0 flex-1">
              <CodeMirrorEditor
                value={detail.theirsText}
                onChange={() => undefined}
                readOnly
                extensions={rightExtensions}
                className="h-full"
                onViewReady={(view) => {
                  rightViewRef.current = view;
                  attachScrollSync(view, 'right');
                  scheduleOverlay();
                }}
              />
            </div>
          </div>
        </div>

        <svg className="pointer-events-none absolute inset-0 z-[1] h-full w-full" aria-hidden="true">
          {connectorBands.map((band) => (
            <polygon
              key={band.key}
              points={band.points}
              style={{
                fill: band.applied ? 'var(--status-success)' : 'var(--status-warning)',
                fillOpacity: band.applied ? 0.16 : 0.2,
              }}
            />
          ))}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--interactive-border)] pt-3">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => requestAcceptWholeFile('ours')}
            disabled={resolvedFile}
            title={detail.oursExists
              ? t('gitView.conflictManager.editor.acceptWholeOursHint')
              : t('gitView.conflictManager.deleteConfirmDescription', {
                  side: t('gitView.conflictManager.ours'),
                  path: filePath,
                })}
          >
            {t('gitView.conflictManager.editor.acceptWholeOurs')}
          </Button>
          <Button
            variant="outline"
            onClick={() => requestAcceptWholeFile('theirs')}
            disabled={resolvedFile}
            title={detail.theirsExists
              ? t('gitView.conflictManager.editor.acceptWholeTheirsHint')
              : t('gitView.conflictManager.deleteConfirmDescription', {
                  side: t('gitView.conflictManager.theirs'),
                  path: filePath,
                })}
          >
            {t('gitView.conflictManager.editor.acceptWholeTheirs')}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={requestClose}>
            {t('gitView.conflictManager.editor.cancel')}
          </Button>
          <Button variant="default" onClick={handleApply} disabled={applying}>
            {applying
              ? t('gitView.conflictManager.editor.applying')
              : hasNextPending
                ? t('gitView.conflictManager.editor.applyNext')
                : t('gitView.conflictManager.editor.apply')}
          </Button>
        </div>
      </div>

      <p className="typography-micro text-muted-foreground">
        {t('gitView.conflictManager.editor.hint')}
      </p>

      {pendingConfirm ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--surface-background)]/80 p-4 backdrop-blur-sm">
          <div className={cn('w-full max-w-sm rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-4 shadow-lg')}>
            <p className="typography-ui-label font-medium text-foreground">
              {pendingConfirm.kind === 'apply-base'
                ? t('gitView.conflictManager.editor.baseApplyTitle')
                : pendingConfirm.kind === 'resolve-side'
                  ? t('gitView.conflictManager.deleteConfirmTitle')
                  : t('gitView.conflictManager.editor.overwriteTitle')}
            </p>
            <p className="mt-1 typography-meta text-muted-foreground">
              {pendingConfirm.kind === 'apply-base'
                ? t('gitView.conflictManager.editor.baseApplyDescription', { count: pendingConfirm.unresolved })
                : pendingConfirm.kind === 'resolve-side'
                  ? t('gitView.conflictManager.deleteConfirmDescription', {
                      side: pendingConfirm.side === 'ours'
                        ? t('gitView.conflictManager.ours')
                        : t('gitView.conflictManager.theirs'),
                      path: filePath,
                    })
                  : t('gitView.conflictManager.editor.overwriteDescription')}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPendingConfirm(null)}>
                {t('gitView.conflictManager.editor.continueEditing')}
              </Button>
              <Button variant="destructive" size="sm" onClick={confirmPendingAction}>
                {pendingConfirm.kind === 'apply-base'
                  ? t('gitView.conflictManager.editor.baseApplyConfirm')
                  : pendingConfirm.kind === 'resolve-side'
                    ? t('gitView.conflictManager.deleteConfirmAction')
                    : t('gitView.conflictManager.editor.overwriteConfirm')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmDiscard ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--surface-background)]/80 p-4 backdrop-blur-sm">
          <div className={cn('w-full max-w-sm rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-4 shadow-lg')}>
            <p className="typography-ui-label font-medium text-foreground">
              {t('gitView.conflictManager.editor.discardTitle')}
            </p>
            <p className="mt-1 typography-meta text-muted-foreground">
              {t('gitView.conflictManager.editor.discardDescription')}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(false)}>
                {t('gitView.conflictManager.editor.continueEditing')}
              </Button>
              <Button variant="destructive" size="sm" onClick={onClose}>
                {t('gitView.conflictManager.editor.discard')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
