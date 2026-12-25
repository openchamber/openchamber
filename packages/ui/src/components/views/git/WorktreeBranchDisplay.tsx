import React from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from "@/components/icon/Icon";
import { useI18n } from '@/lib/i18n';
import { sanitizeBranchNameInput } from './branchName';
import { ROW_ACTION_CLASS } from './rowAction';
import { cn } from '@/lib/utils';
import { ButtonTooltip } from '@/components/ui/action-toolbar';

interface WorktreeBranchDisplayProps {
  currentBranch: string | null | undefined;
  onRename?: (oldName: string, newName: string) => Promise<void>;
  showEditButton?: boolean;
}

export const WorktreeBranchDisplay: React.FC<WorktreeBranchDisplayProps> = ({
  currentBranch,
  onRename,
  showEditButton = true,
}) => {
  const { t } = useI18n();
  const [isEditing, setIsEditing] = React.useState(false);
  const [editBranchName, setEditBranchName] = React.useState(currentBranch || '');
  const [isRenaming, setIsRenaming] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const handleStartEdit = () => {
    if (!currentBranch || !onRename) return;
    setEditBranchName(currentBranch);
    setIsEditing(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSaveEdit = async () => {
    if (!currentBranch || !onRename) return;
    
    const sanitizedName = sanitizeBranchNameInput(editBranchName);
    if (!sanitizedName) return;
    if (sanitizedName === currentBranch) {
      setIsEditing(false);
      return;
    }

    setIsRenaming(true);
    try {
      await onRename(currentBranch, sanitizedName);
      setIsEditing(false);
      setEditBranchName('');
    } finally {
      setIsRenaming(false);
    }
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditBranchName('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelEdit();
    }
  };

  if (isEditing) {
    return (
      <div className="oc-raised oc-field flex h-7 min-w-0 items-center gap-2 rounded-md bg-surface-elevated ps-2 pe-1 caret-[var(--primary-base)]">
        <form
          className="flex w-full min-w-0 items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveEdit();
          }}
        >
          <Icon name="git-branch" className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={editBranchName}
            onChange={(e) => setEditBranchName(e.target.value)}
            className="flex-1 min-w-0 bg-transparent typography-ui-label outline-none placeholder:text-muted-foreground"
            placeholder={t('gitView.branch.namePlaceholder')}
            onKeyDown={handleKeyDown}
            autoFocus
          />
          <ButtonTooltip label={isRenaming ? t('gitView.branch.renameSaving') : t('gitView.branch.renameSave')} side="bottom" className="shrink-0">
            <button
              type="submit"
              disabled={isRenaming || !sanitizeBranchNameInput(editBranchName)}
              aria-busy={isRenaming}
              aria-label={isRenaming ? t('gitView.branch.renameSaving') : t('gitView.branch.renameSave')}
              className={cn(ROW_ACTION_CLASS, 'size-5')}
            >
              {isRenaming ? (
                <Icon name="loader-4" className="size-4 animate-spin" />
              ) : (
                <Icon name="check" className="size-4" />
              )}
            </button>
          </ButtonTooltip>
          <ButtonTooltip label={t('gitView.branch.renameCancel')} side="bottom" className="shrink-0">
            <button
              type="button"
              onClick={handleCancelEdit}
              disabled={isRenaming}
              aria-label={t('gitView.branch.renameCancel')}
              className={cn(ROW_ACTION_CLASS, 'size-5')}
            >
              <Icon name="close" className="size-4" />
            </button>
          </ButtonTooltip>
        </form>
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 items-center gap-1.5 px-2 py-1 h-7">
      <Icon name="git-branch" className="size-4 text-muted-foreground shrink-0" />
      <div className="inline-flex min-w-0 max-w-full items-center gap-1">
        <span className="truncate typography-ui-label font-normal text-foreground">
          {currentBranch || t('gitView.branch.detachedHead')}
        </span>
        {showEditButton && onRename && currentBranch && (
          <ButtonTooltip label={t('gitView.branch.renameTitle')} side="bottom" className="shrink-0">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 shrink-0"
              onClick={handleStartEdit}
              aria-label={t('gitView.branch.renameTitle')}
            >
              <Icon name="edit" className="size-4" />
            </Button>
          </ButtonTooltip>
        )}
      </div>
    </div>
  );
};
