import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { useIntersectionRows } from '@/hooks/useIntersectionRows';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { MultiFileDiffEntry } from '../diffView/MultiFileDiffEntry';
import { STAGED_SCOPE, WORKING_SCOPE } from '../diffView/keptDiffs';
import type { DiffData, FileEntry } from '../diffView/types';
import { useWindowedRow } from '../diffView/useWindowedRow';
import type { HunkDiffAction } from './HunkActions';
import { ROW_ACTION_CLASS } from './rowAction';
import type { WorkingEntryFindProps } from './useWorkingDiffNavigation';
import { STAGED_ORIGIN, WORKING_ORIGIN } from './workingCommentOrigins';

export const StageActionButton: React.FC<{
  symbol: '+' | '-';
  label: string;
  tooltip: string;
  onClick: () => void;
}> = ({ symbol, label, tooltip, onClick }) => (
  <button
    type="button"
    onClick={(event) => {
      event.stopPropagation();
      onClick();
    }}
    aria-label={label}
    data-row-tooltip={tooltip}
    className={cn(ROW_ACTION_CLASS, 'size-6')}
  >
    <Icon name={symbol === '+' ? 'add' : 'subtract'} className="size-3.5" />
  </button>
);

export type WorkingRowActions = {
  setExpanded: (groupId: string, path: string, expanded: boolean) => void;
  openInEditor: (groupId: string, path: string, diffData: DiffData | null) => void;
  toggleReviewed: (groupId: string, path: string, diffData: DiffData | null) => void;
  applyFileAction: (groupId: string, path: string) => void;
  revertFile: (groupId: string, path: string) => void;
  hunkAction: (groupId: string, action: HunkDiffAction) => void;
};

type WorkingChangeRowProps = {
  rowKey: string;
  groupId: string;
  staged: boolean;
  file: FileEntry;
  directory: string;
  commentLabel?: string;
  visible: boolean;
  layout: 'inline' | 'side-by-side';
  wrapLines: boolean;
  hideWhitespace: boolean;
  isExpanded: boolean;
  awaitsLineCounts: boolean;
  isOpeningInEditor: boolean;
  contentRevision: number;
  isReviewed: boolean;
  actionSymbol: '+' | '-';
  actionLabel: string;
  showRevert: boolean;
  isReverting: boolean;
  registerSectionRef: (path: string, node: HTMLElement | null) => void;
  observeRow: ReturnType<typeof useIntersectionRows>;
  initiallyNear: boolean;
  actions: WorkingRowActions;
} & WorkingEntryFindProps;

const noopSelect = () => {};
const noopRegisterSection = () => {};

export const WorkingChangeRow = React.memo<WorkingChangeRowProps>(({
  rowKey, groupId, staged, file, directory, commentLabel, visible, layout, wrapLines, hideWhitespace, isExpanded, awaitsLineCounts, isOpeningInEditor,
  contentRevision, isReviewed, actionSymbol, actionLabel, showRevert, isReverting, registerSectionRef,
  observeRow, initiallyNear, actions, registerViewerRef, onFindWordRequest, onFullContextChange, findReveal,
}) => {
  const { t } = useI18n();
  const path = file.path;
  const [near, setNear] = React.useState(initiallyNear);
  const [focused, setFocused] = React.useState(false);
  const [keepEntry, setKeepEntry] = React.useState(false);
  const [pressed, setPressed] = React.useState(false);
  const [everExpanded, setEverExpanded] = React.useState(isExpanded);
  if (isExpanded && !everExpanded) setEverExpanded(true);
  const focusHeaderOnMount = React.useRef(false);
  const retentionRef = React.useCallback((keep: boolean | null) => {
    if (keep !== null) setKeepEntry(keep);
  }, []);
  const headerRef = React.useCallback((node: HTMLDivElement | null) => {
    if (!node || !focusHeaderOnMount.current) return;
    focusHeaderOnMount.current = false;
    node.focus({ preventScroll: true });
  }, []);
  const observe = useWindowedRow(rowKey, everExpanded || focused || pressed || keepEntry, observeRow);
  const setRow = React.useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    registerSectionRef(path, node);
    const unobserve = observe(node, setNear);
    return () => {
      registerSectionRef(path, null);
      unobserve();
    };
  }, [observe, path, registerSectionRef]);
  const onExpandedChange = React.useCallback((_path: string, expanded: boolean) => actions.setExpanded(groupId, path, expanded), [actions, groupId, path]);
  const onOpenInEditor = React.useCallback((filePath: string, data: DiffData | null) => actions.openInEditor(groupId, filePath, data), [actions, groupId]);
  const onHunkAction = React.useCallback((_path: string, action: HunkDiffAction) => actions.hunkAction(groupId, action), [actions, groupId]);
  const onToggleReviewed = React.useCallback((filePath: string, data: DiffData | null) => actions.toggleReviewed(groupId, filePath, data), [actions, groupId]);
  const live = !pressed && (everExpanded || near || focused || keepEntry);
  const expandFromPlaceholder = () => {
    focusHeaderOnMount.current = true;
    actions.setExpanded(groupId, path, true);
  };

  return (
    <div
      ref={setRow}
      data-row-key={rowKey}
      className="scroll-mt-9"
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {live ? (
        <MultiFileDiffEntry
          visible={visible}
          directory={directory}
          file={file}
          layout={layout}
          wrapLines={wrapLines}
          hideWhitespace={hideWhitespace}
          isSelected={false}
          isExpanded={isExpanded}
          isMounted={isExpanded && !awaitsLineCounts}
          onSelect={noopSelect}
          onExpandedChange={onExpandedChange}
          retentionRef={retentionRef}
          headerRef={headerRef}
          registerSectionRef={noopRegisterSection}
          showOpenInEditorAction
          isOpeningInEditor={isOpeningInEditor}
          onOpenInEditor={onOpenInEditor}
          staged={staged}
          commentOrigin={staged ? STAGED_ORIGIN : WORKING_ORIGIN}
          commentLabel={commentLabel}
          commentScope={staged ? STAGED_SCOPE : WORKING_SCOPE}
          hunkActionsEnabled
          onHunkAction={onHunkAction}
          contentRevision={contentRevision}
          isReviewed={isReviewed}
          onToggleReviewed={onToggleReviewed}
          registerViewerRef={registerViewerRef}
          onFindWordRequest={onFindWordRequest}
          onFullContextChange={onFullContextChange}
          findReveal={findReveal}
          trailingAction={
            <StageActionButton
              symbol={actionSymbol}
              label={actionLabel}
              tooltip={t(actionSymbol === '+' ? 'contextTooltips.git.stageFile' : 'contextTooltips.git.unstageFile')}
              onClick={() => actions.applyFileAction(groupId, path)}
            />
          }
          extraFileActions={
            showRevert ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={isReverting}
                    onClick={(e) => {
                      e.stopPropagation();
                      actions.revertFile(groupId, path);
                    }}
                    aria-label={t('gitView.changes.revertFileAria', { path })}
                    aria-busy={isReverting}
                    className={cn(ROW_ACTION_CLASS, 'size-6 hover:text-[var(--error-text)]')}
                  >
                    <Icon name={isReverting ? 'loader-4' : 'arrow-go-back'} className={cn('size-3.5', isReverting && 'animate-spin')} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{t('gitView.changes.revertFileConfirm')}</TooltipContent>
              </Tooltip>
            ) : null
          }
        />
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-expanded={false}
          onFocusCapture={() => { focusHeaderOnMount.current = true; }}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setPressed(true);
          }}
          onPointerUp={(event) => {
            if (event.button !== 0 || !event.isPrimary || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            setPressed(false);
            const { top, right, bottom, left } = event.currentTarget.getBoundingClientRect();
            if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) return;
            expandFromPlaceholder();
          }}
          onPointerCancel={() => setPressed(false)}
          onLostPointerCapture={() => setPressed(false)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            if (event.detail === 0) expandFromPlaceholder();
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            expandFromPlaceholder();
          }}
          className="oc-control-focus flex min-h-8 w-full min-w-0 items-center gap-2 px-3 py-1.5 text-muted-foreground outline-none"
        >
          <span aria-hidden className="size-5 shrink-0" />
          <span dir="auto" className="min-w-0 flex-1 truncate typography-ui-label">{path}</span>
        </div>
      )}
    </div>
  );
});
