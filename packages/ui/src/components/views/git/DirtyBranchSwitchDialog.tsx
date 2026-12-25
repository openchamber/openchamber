import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { ButtonTooltip } from '@/components/ui/action-toolbar';

interface DirtyBranchSwitchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetBranch: string;
  changedFileCount: number;
  onCommitAndSwitch: (message: string, pushAfter: boolean) => Promise<void>;
  onGenerateMessage: () => Promise<string>;
  onRevertAndSwitch: () => Promise<void>;
}

export const DirtyBranchSwitchDialog: React.FC<DirtyBranchSwitchDialogProps> = ({
  open,
  onOpenChange,
  targetBranch,
  changedFileCount,
  onCommitAndSwitch,
  onGenerateMessage,
  onRevertAndSwitch,
}) => {
  const { t } = useI18n();
  const [commitMessage, setCommitMessage] = React.useState('');
  const [pendingAction, setPendingAction] = React.useState<'generate' | 'commit' | 'revert' | null>(null);
  const [pushAfter, setPushAfter] = React.useState(false);
  const isProcessing = pendingAction !== null;

  React.useEffect(() => {
    if (!open) {
      setCommitMessage('');
      setPushAfter(false);
    }
  }, [open]);

  const handleGenerate = async () => {
    setPendingAction('generate');
    const isCurrentRuntime = captureRuntimeInstance();
    try {
      const generated = await onGenerateMessage();
      if (generated && isCurrentRuntime()) setCommitMessage(generated);
    } catch (err) {
      if (isCurrentRuntime()) toast.error(err instanceof Error ? err.message : t('gitView.dirtySwitch.actionFailed'));
    } finally {
      setPendingAction(null);
    }
  };

  const handleCommitAndSwitch = async () => {
    setPendingAction('commit');
    const isCurrentRuntime = captureRuntimeInstance();
    try {
      let message = commitMessage.trim();
      if (!message) {
        message = (await onGenerateMessage()).trim();
        if (!isCurrentRuntime()) return;
        if (!message) {
          toast.error(t('gitView.toast.enterCommitMessage'));
          return;
        }
        setCommitMessage(message);
      }
      await onCommitAndSwitch(message, pushAfter);
    } catch (err) {
      if (isCurrentRuntime()) toast.error(err instanceof Error ? err.message : t('gitView.dirtySwitch.actionFailed'));
    } finally {
      setPendingAction(null);
    }
  };

  const handleRevertAndSwitch = async () => {
    setPendingAction('revert');
    const isCurrentRuntime = captureRuntimeInstance();
    try {
      await onRevertAndSwitch();
    } catch (err) {
      if (isCurrentRuntime()) toast.error(err instanceof Error ? err.message : t('gitView.dirtySwitch.actionFailed'));
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!isProcessing) onOpenChange(next); }}>
      <DialogContent className="max-w-md w-[calc(100vw-2rem)]">
        <div className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('gitView.dirtySwitch.title')}</DialogTitle>
            <DialogDescription>
              {changedFileCount === 1
                ? t('gitView.dirtySwitch.descriptionSingle', { branch: targetBranch })
                : t('gitView.dirtySwitch.descriptionPlural', { branch: targetBranch, count: changedFileCount })}
            </DialogDescription>
          </DialogHeader>

          <div className="oc-raised oc-field flex h-8 items-center gap-1 rounded-md bg-surface-elevated ps-2.5 pe-1 caret-[var(--primary-base)]">
            <input
              value={commitMessage}
              onChange={(event) => setCommitMessage(event.target.value)}
              placeholder={t('gitView.commit.messagePlaceholder')}
              disabled={isProcessing}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !isProcessing) {
                  event.preventDefault();
                  void handleCommitAndSwitch();
                }
              }}
              className="min-w-0 flex-1 bg-transparent typography-ui-label text-foreground outline-none placeholder:text-muted-foreground"
            />
            <ButtonTooltip sideOffset={8} label={t('gitView.commit.generateAria')} className="shrink-0">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => { void handleGenerate(); }}
                disabled={isProcessing}
                aria-label={t('gitView.commit.generate')}
                aria-busy={pendingAction === 'generate'}
                className="w-6 px-0 has-[>svg]:px-0"
              >
                {pendingAction === 'generate' ? (
                  <Icon name="loader-4" className="size-4 animate-spin" />
                ) : (
                  <Icon name="ai-generate-2" className="size-4" />
                )}
              </Button>
            </ButtonTooltip>
          </div>

          <label className="flex w-fit items-center gap-2 typography-ui-label text-foreground select-none">
            <Checkbox
              checked={pushAfter}
              onChange={setPushAfter}
              disabled={isProcessing}
              ariaLabel={t('gitView.dirtySwitch.pushAfterCommit')}
            />
            {t('gitView.dirtySwitch.pushAfterCommit')}
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              variant="destructive-confirm"
              size="sm"
              onClick={() => { void handleRevertAndSwitch(); }}
              disabled={isProcessing}
              aria-busy={pendingAction === 'revert'}
            >
              <ButtonFeedback state={pendingAction === 'revert' ? 'pending' : null}>{t('gitView.dirtySwitch.revertAndSwitch')}</ButtonFeedback>
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => { void handleCommitAndSwitch(); }}
              disabled={isProcessing}
              aria-busy={pendingAction === 'commit'}
            >
              <ButtonFeedback state={pendingAction === 'commit' ? 'pending' : null}>{t('gitView.dirtySwitch.commitAndSwitch')}</ButtonFeedback>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
