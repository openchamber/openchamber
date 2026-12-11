import type { GitAPI } from '@/lib/api/types';
import type { I18nKey } from '@/lib/i18n';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

type RevertAndSwitchScope = {
  branch: string | null;
  directory: string | null | undefined;
  paths: string[];
  revertAll: (directory: string, paths: string[]) => Promise<void>;
  git: Pick<GitAPI, 'getGitStatus'>;
  toast: { error: (message: string) => void };
  t: (key: I18nKey) => string;
  closeDialog: () => void;
  performCheckout: (branch: string) => Promise<void>;
};

export const revertAndSwitchBranch = async (scope: RevertAndSwitchScope): Promise<void> => {
  const { branch, directory } = scope;
  if (!branch || !directory) return;
  const isCurrentRuntime = captureRuntimeInstance();
  await scope.revertAll(directory, scope.paths);
  if (!isCurrentRuntime()) return;
  const fresh = await scope.git.getGitStatus(directory);
  if (!isCurrentRuntime()) return;
  if (!fresh.isClean && (fresh.files?.length ?? 0) > 0) {
    scope.toast.error(scope.t('gitView.dirtySwitch.revertIncomplete'));
    return;
  }
  scope.closeDialog();
  await scope.performCheckout(branch);
};
