import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { GitStatus } from '@/lib/api/types';
import { FileTreeChevron, FileTreeIndentGuides, FileTreeRowEnd, FileTreeStatusLetter } from '../files/FileTreeRowParts';
import { FILE_TREE_GROUP_HOVER_ROW_CLASSNAME as GROUP_HOVER_ROW, fileTreeRowMenuFillClassName, fileTreeRowPaddingLeft, fileTreeRowStateClassName } from '../files/fileTreeRow';
import { describeChange } from './changeStatus';
import { changedPathName } from './changesTree';
import { FileReviewedButton } from '../FileReviewedButton';

const ROW_STYLE: React.CSSProperties = { blockSize: 'calc(max(1lh, 1rem) + 0.5rem)' };
const ROW_END_CLASSNAME = 'justify-end pe-2';
const REVIEWED_ROW_END_CLASSNAME = 'justify-end pe-1';

const LaneButton: React.FC<{
  label: string;
  tooltip: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ label, tooltip, onClick, disabled = false, children }) => (
  <button
    type="button"
    onClick={(event) => {
      event.stopPropagation();
      onClick();
    }}
    disabled={disabled}
    className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50"
    aria-label={label}
    data-row-tooltip={tooltip}
  >
    {children}
  </button>
);

type RowActions = {
  stageLabel: string;
  stageTooltip: string;
  stageIcon: 'add' | 'subtract';
  onStage: () => void;
  revert: { label: string; tooltip: string; onRevert: () => void; reverting: boolean } | null;
  review?: { reviewed: boolean; onToggle: () => void };
};

const ActionLane: React.FC<{ actions: RowActions; isActive: boolean }> = ({ actions, isActive }) => {
  const { revert, review } = actions;
  return (
    <div
      className={cn(
        'oc-file-tree-row-end justify-end pe-1',
        review ? '-ms-[5rem] w-[5rem]' : '-ms-[3.125rem] w-[3.125rem]',
        'after:[inset-inline-start:-2rem] after:[mask-image:linear-gradient(var(--oc-to-inline-end),transparent,#000_1.5rem)]',
        '[transition:opacity_150ms,--oc-file-tree-row-fill_150ms_cubic-bezier(0.4,0,0.2,1)]',
        'group-has-[.oc-file-tree-row:focus-visible]:[--oc-file-tree-row-focus:var(--interactive-hover)]',
        fileTreeRowMenuFillClassName(isActive),
        revert?.reverting ? 'opacity-100' : 'opacity-0 has-[:focus-visible]:opacity-100 group-hover:opacity-100',
      )}
    >
      <span className="flex items-center gap-0.5">
        {revert ? (
          <LaneButton label={revert.label} tooltip={revert.tooltip} onClick={revert.onRevert} disabled={revert.reverting}>
            <Icon name={revert.reverting ? 'loader-4' : 'arrow-go-back'} className={cn('size-3.5', revert.reverting && 'animate-spin')} />
          </LaneButton>
        ) : null}
        <LaneButton label={actions.stageLabel} tooltip={actions.stageTooltip} onClick={actions.onStage}>
          <Icon name={actions.stageIcon} className="size-3.5" />
        </LaneButton>
        {review ? <FileReviewedButton reviewed={review.reviewed} onToggle={review.onToggle} compact rowTooltip /> : null}
      </span>
    </div>
  );
};

export const ChangesTreeFileRow: React.FC<{
  file: GitStatus['files'][number];
  depth: number;
  isSelected: boolean;
  onView: () => void;
  actions: RowActions;
}> = ({ file, depth, isSelected, onView, actions }) => {
  const { t } = useI18n();
  const descriptor = describeChange(file);
  const reviewed = actions.review?.reviewed === true;
  return (
    <div className="group relative flex items-center typography-meta" style={ROW_STYLE}>
      <FileTreeIndentGuides depth={depth} />
      <button
        type="button"
        onClick={onView}
        onKeyDown={(event) => {
          if (event.key !== ' ') return;
          event.preventDefault();
          actions.onStage();
        }}
        aria-current={isSelected ? 'true' : undefined}
        className={cn(
          'oc-file-tree-row flex w-full items-center gap-1.5 rounded-s-md py-1 text-start',
          isSelected ? cn(fileTreeRowStateClassName(true), 'transition-none') : cn('text-foreground/90', GROUP_HOVER_ROW),
        )}
        style={{ paddingInlineStart: fileTreeRowPaddingLeft(depth) }}
        title={file.path}
      >
        <FileTreeStatusLetter code={descriptor.code} color={descriptor.color} label={t(descriptor.descriptionKey)} />
        <FileTypeIcon filePath={file.path} className="size-3.5 flex-shrink-0" />
        <span className={cn('oc-file-tree-row-name typography-meta', reviewed && !isSelected && 'text-muted-foreground')}>{changedPathName(file.path)}</span>
        {reviewed ? (
          <FileTreeRowEnd className={REVIEWED_ROW_END_CLASSNAME}>
            <span className="flex size-6 items-center justify-center text-[var(--status-success)]">
              <Icon name="checkbox-circle" className="size-3.5" />
            </span>
          </FileTreeRowEnd>
        ) : <FileTreeRowEnd className={ROW_END_CLASSNAME} />}
      </button>
      <ActionLane actions={actions} isActive={isSelected} />
    </div>
  );
};

export const ChangesTreeDirectoryRow: React.FC<{
  path: string;
  label: string;
  depth: number;
  fileCount: number;
  expanded: boolean;
  onToggle: () => void;
  actions: RowActions;
}> = ({ path, label, depth, fileCount, expanded, onToggle, actions }) => {
  const { t } = useI18n();
  return (
    <div className="group relative flex items-center typography-meta" style={ROW_STYLE}>
      <FileTreeIndentGuides depth={depth} />
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-label={expanded
          ? t('gitView.changes.collapseDirectoryAria', { path })
          : t('gitView.changes.expandDirectoryAria', { path })}
        className={cn('oc-file-tree-row flex w-full items-center gap-1 rounded-s-md py-1 text-start text-muted-foreground', GROUP_HOVER_ROW)}
        style={{ paddingInlineStart: fileTreeRowPaddingLeft(depth) }}
        title={path}
      >
        <FileTreeChevron expanded={expanded} />
        <span className="oc-file-tree-row-name typography-meta">{label}</span>
        <FileTreeRowEnd className={ROW_END_CLASSNAME}>
          {expanded ? null : <span className="typography-micro tabular-nums text-muted-foreground transition-opacity group-has-[:focus-visible]:opacity-0 group-hover:opacity-0">{fileCount}</span>}
        </FileTreeRowEnd>
      </button>
      <ActionLane actions={actions} isActive={false} />
    </div>
  );
};
