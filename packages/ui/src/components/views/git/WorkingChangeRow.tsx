import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { useIntersectionRows } from '@/hooks/useIntersectionRows';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { MultiFileDiffEntry } from '../diffView/MultiFileDiffEntry';
import type { DiffData, FileEntry } from '../diffView/types';
import type { WorkingEntryFindProps } from './useWorkingDiffNavigation';
import { STAGED_ORIGIN, WORKING_ORIGIN } from './workingCommentOrigins';

export type WorkingGroupId = 'staged' | 'unstaged';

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
    className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
  >
    <Icon name={symbol === '+' ? 'add' : 'subtract'} className="size-3.5" />
  </button>
);

export type WorkingRowActions = {
  setExpanded: (groupId: WorkingGroupId, path: string, expanded: boolean) => void;
  openInEditor: (path: string, diffData: DiffData | null, staged: boolean) => void;
  toggleReviewed: (groupId: WorkingGroupId, path: string, diffData: DiffData | null) => void;
  applyFileAction: (groupId: WorkingGroupId, path: string) => void;
  revertFile: (groupId: WorkingGroupId, path: string) => void;
};

type WorkingChangeRowProps = {
  groupId: WorkingGroupId;
  file: FileEntry;
  directory: string;
  visible: boolean;
  layout: 'inline' | 'side-by-side';
  wrapLines: boolean;
  hideWhitespace: boolean;
  isExpanded: boolean;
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
  groupId, file, directory, visible, layout, wrapLines, hideWhitespace, isExpanded, isOpeningInEditor,
  contentRevision, isReviewed, actionSymbol, actionLabel, showRevert, isReverting, registerSectionRef,
  observeRow, initiallyNear, actions, registerViewerRef, onFindWordRequest, onFullContextChange, findReveal,
}) => {
  const { t } = useI18n();
  const staged = groupId === 'staged';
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
  const setRow = React.useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    registerSectionRef(path, node);
    const unobserve = observeRow(node, setNear);
    return () => {
      registerSectionRef(path, null);
      unobserve();
    };
  }, [observeRow, path, registerSectionRef]);
  const onExpandedChange = React.useCallback((_path: string, expanded: boolean) => actions.setExpanded(groupId, path, expanded), [actions, groupId, path]);
  const onOpenInEditor = React.useCallback((filePath: string, data: DiffData | null) => actions.openInEditor(filePath, data, staged), [actions, staged]);
  const onToggleReviewed = React.useCallback((filePath: string, data: DiffData | null) => actions.toggleReviewed(groupId, filePath, data), [actions, groupId]);
  const live = !pressed && (everExpanded || near || focused || keepEntry);
  const expandFromPlaceholder = () => {
    focusHeaderOnMount.current = true;
    actions.setExpanded(groupId, path, true);
  };

  return (
    <div
      ref={setRow}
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
          isMounted={isExpanded}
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
          hunkActionsEnabled
          contentRevision={contentRevision}
          isReviewed={isReviewed}
          reviewButtonAtEnd
          onToggleReviewed={onToggleReviewed}
          registerViewerRef={registerViewerRef}
          onFindWordRequest={onFindWordRequest}
          onFullContextChange={onFullContextChange}
          findReveal={findReveal}
          leadingAction={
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
                    className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-[var(--status-error)]"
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
          onFocus={() => { focusHeaderOnMount.current = true; }}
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
          className="flex min-h-8 w-full min-w-0 items-center gap-2 px-3 py-1.5 text-muted-foreground"
        >
          <span aria-hidden className="size-6 shrink-0" />
          <span dir="auto" className="min-w-0 flex-1 truncate typography-ui-label">{path}</span>
        </div>
      )}
    </div>
  );
});
