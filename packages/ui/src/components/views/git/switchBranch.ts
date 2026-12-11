import type { GitAPI } from '@/lib/api/types';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { captureGitActionRuntime, type StatusGitAPI } from './gitActionRuntime';

type Toast = { success: (message: string) => void; error: (message: string) => void };
type Translate = (key: I18nKey, params?: I18nParams) => string;

export const checkoutAndReport = async (
  directory: string,
  branch: string,
  { git, toast, t, refresh }: { git: Pick<GitAPI, 'checkoutBranch'>; toast: Toast; t: Translate; refresh: (checkedOut: boolean) => Promise<void> },
): Promise<void> => {
  const runtimeKey = getRuntimeKey();
  let checkedOut = false;
  try {
    if (!git.checkoutBranch) throw new Error('Branch checkout is unavailable on this runtime');
    const result = await git.checkoutBranch(directory, branch);
    if (getRuntimeKey() !== runtimeKey) return;
    toast.success(t('gitView.toast.checkedOut', { name: result?.branch || branch }));
    checkedOut = true;
  } catch (error) {
    if (getRuntimeKey() !== runtimeKey) return;
    toast.error(error instanceof Error ? error.message : t('gitView.toast.checkoutFailed', { name: branch }));
  }
  await refresh(checkedOut);
};

type DirtySwitchScope = {
  branch: string | null;
  directory: string | null | undefined;
  git: StatusGitAPI & Pick<GitAPI, 'createGitCommit'>;
  toast: Toast;
  t: Translate;
  closeDialog: () => void;
  performCheckout: (branch: string) => Promise<void>;
};

export const revertAndSwitchBranch = async (scope: DirtySwitchScope & {
  revertAll: (directory: string) => Promise<void>;
}): Promise<void> => {
  const { branch, directory } = scope;
  if (!branch || !directory) return;
  const mayContinue = captureGitActionRuntime(directory, scope.git);
  await scope.revertAll(directory);
  if (!mayContinue(false)) return;
  const fresh = await scope.git.getGitStatus(directory);
  if (!mayContinue(false)) return;
  if (!fresh.isClean && (fresh.files?.length ?? 0) > 0) {
    scope.toast.error(scope.t('gitView.dirtySwitch.revertIncomplete'));
    return;
  }
  scope.closeDialog();
  await scope.performCheckout(branch);
};

export const commitAndSwitchBranch = async (message: string, pushAfter: boolean, scope: DirtySwitchScope & {
  sourceBranch: string | null;
  push: (directory: string, sourceBranch: string | null) => Promise<string>;
  afterCommit?: (directory: string) => void;
  refresh: () => Promise<void>;
}): Promise<void> => {
  const { branch, directory, sourceBranch, git, toast, t } = scope;
  if (!branch || !directory) return;
  if (!git.createGitCommit) throw new Error('Git commit is unavailable on this runtime');
  const mayContinue = captureGitActionRuntime(directory, git);
  await git.createGitCommit(directory, message, { addAll: true });
  if (!mayContinue(true)) return;
  scope.afterCommit?.(directory);
  let pushed: string | null = null;
  if (pushAfter) {
    try {
      pushed = await scope.push(directory, sourceBranch);
    } catch (error) {
      if (!mayContinue(true)) return;
      console.error('Push after commit failed:', error);
      toast.error(t('gitView.dirtySwitch.pushFailed'));
      await scope.refresh();
      if (mayContinue(false)) scope.closeDialog();
      return;
    }
    if (!mayContinue(true)) return;
  }
  toast.success(sourceBranch
    ? pushed ?? t('gitView.dirtySwitch.committedNotPushed', { branch: sourceBranch })
    : t('gitView.toast.commitCreated'));
  await scope.refresh();
  if (!mayContinue(true)) return;
  scope.closeDialog();
  await scope.performCheckout(branch);
};
