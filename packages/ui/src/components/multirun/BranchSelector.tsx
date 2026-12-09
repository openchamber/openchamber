import React from 'react';
import { NewWorktreeBranchPicker } from '@/components/session/NewWorktreeBranchPicker';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useGitStore, useGitBranches, useGitBranchesFetchedAt, useGitLoadingBranches, useGitLoadingStatus, useIsGitRepo } from '@/stores/useGitStore';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { getRootBranch } from '@/lib/worktrees/worktreeStatus';
import { resolveDefaultSourceBranch } from '@/lib/worktrees/worktreeSourceBranchPreference';
import { useI18n } from '@/lib/i18n';

interface BranchSelectorProps {
  directory: string | null;
  value: string;
  onChange: (branch: string) => void;
  className?: string;
  disabled?: boolean;
  id?: string;
  searchable?: boolean;
}

export interface BranchSelectorState {
  localBranches: string[];
  remoteBranches: string[];
  isLoading: boolean;
  isGitRepository: boolean | null;
}

// oxlint-disable-next-line react/only-export-components -- Hook is tightly coupled with BranchSelector
export function useBranchOptions(directory: string | null): BranchSelectorState {
  const { git } = useRuntimeAPIs();
  const branches = useGitBranches(directory);
  const isGitRepo = useIsGitRepo(directory);
  const isLoadingStatus = useGitLoadingStatus(directory);
  const isLoadingBranches = useGitLoadingBranches(directory);
  const fetchBranches = useGitStore((state) => state.fetchBranches);
  const fetchStatus = useGitStore((state) => state.fetchStatus);

  React.useEffect(() => {
    if (!directory || !git || isGitRepo !== null || isLoadingStatus) return;
    void fetchStatus(directory, git, { silent: true });
  }, [directory, git, fetchStatus, isGitRepo, isLoadingStatus]);

  const branchesFetchedAt = useGitBranchesFetchedAt(directory);
  const hasFetchedBranches = Boolean(branches?.all) && branchesFetchedAt > 0;
  React.useEffect(() => {
    if (!directory || !git) return;
    if (isGitRepo !== true) return;
    if (hasFetchedBranches) return;
    void fetchBranches(directory, git);
  }, [directory, git, isGitRepo, hasFetchedBranches, fetchBranches]);

  const isLoading = isLoadingStatus || (isGitRepo === true && isLoadingBranches);

  const localBranches = React.useMemo(() => {
    if (!branches?.all) return [];
    return branches.all
      .filter((branchName: string) => !branchName.startsWith('remotes/'))
      .sort();
  }, [branches]);

  const remoteBranches = React.useMemo(() => {
    if (!branches?.all) return [];
    return branches.all
      .filter((branchName: string) => branchName.startsWith('remotes/'))
      .map((branchName: string) => branchName.replace(/^remotes\//, ''))
      .sort();
  }, [branches]);

  const isGitRepository = React.useMemo<boolean | null>(() => {
    if (!directory) return null;
    if (isGitRepo !== null) return isGitRepo;
    if (isLoading) return null;
    return branches?.all ? true : null;
  }, [directory, isLoading, branches, isGitRepo]);

  return { localBranches, remoteBranches, isLoading, isGitRepository };
}

export const BranchSelector: React.FC<BranchSelectorProps> = ({
  directory,
  value,
  onChange,
  className,
  disabled,
  id,
  searchable,
}) => {
  const { t } = useI18n();
  const { localBranches, remoteBranches, isLoading, isGitRepository } = useBranchOptions(directory);
  const allBranches = React.useMemo(
    () => [...localBranches, ...remoteBranches.map(b => `remotes/${b}`)],
    [localBranches, remoteBranches],
  );

  React.useEffect(() => {
    if (disabled || isLoading || allBranches.length === 0) return;
    if (value && allBranches.includes(value)) return;

    const currentValue = value;
    let cancelled = false;

    const resolve = async () => {
      try {
        const rootBranch = directory ? await getRootBranch(directory).catch(() => null) : null;
        if (cancelled) return;

        const sourceBranch = resolveDefaultSourceBranch({ branches: allBranches, rootBranch });

        if (cancelled || (currentValue && allBranches.includes(currentValue))) return;

        if (sourceBranch) {
          onChange(sourceBranch);
        }
      } catch {
        // ignore
      }
    };

    void resolve();
    return () => {
      cancelled = true;
    };
  }, [allBranches, directory, disabled, isLoading, onChange, value]);

  const isDisabled = disabled || !isGitRepository || isLoading;
  const placeholder = isLoading
    ? t('multiRun.branchSelector.status.loadingBranches')
    : t('multiRun.branchSelector.placeholder.selectSourceBranch');

  if (searchable && isGitRepository !== false) {
    return (
      <NewWorktreeBranchPicker
        value={value}
        placeholder={placeholder}
        title={t('session.newWorktree.selectSourceBranch')}
        localBranches={localBranches}
        remoteBranches={remoteBranches}
        isLoading={isLoading}
        isMobile={false}
        disabled={isDisabled}
        onSelect={(branch) => onChange(branch.value)}
      />
    );
  }

  return (
    <div>
      <Select
        value={value}
        onValueChange={onChange}
        disabled={isDisabled}
      >
        <SelectTrigger
          id={id}
          className={cn('min-w-0 max-w-full *:data-[slot=select-value]:truncate', className ?? 'w-fit')}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent className="max-h-[280px] max-w-[320px]">
          {isLoading ? (
            <div className="px-2 py-4 text-center typography-meta text-muted-foreground">
              {t('multiRun.branchSelector.status.loadingBranches')}
            </div>
          ) : localBranches.length === 0 && remoteBranches.length === 0 ? (
            <div className="px-2 py-4 text-center typography-meta text-muted-foreground">
              {t('multiRun.branchSelector.status.noBranchesFound')}
            </div>
          ) : (
            <>
              {localBranches.length > 0 && (
                <SelectGroup>
                  <SelectLabel className="font-semibold text-foreground">{t('multiRun.branchSelector.groups.localBranches')}</SelectLabel>
                  {localBranches.map((branch) => (
                    <SelectItem key={branch} value={branch} className="whitespace-normal break-all">
                      {branch}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {localBranches.length > 0 && remoteBranches.length > 0 && (
                <SelectSeparator />
              )}
              {remoteBranches.length > 0 && (
                <SelectGroup>
                  <SelectLabel className="font-semibold text-foreground">{t('multiRun.branchSelector.groups.remoteBranches')}</SelectLabel>
                  {remoteBranches.map((branch) => (
                    <SelectItem key={`remotes/${branch}`} value={`remotes/${branch}`} className="whitespace-normal break-all">
                      {branch}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </>
          )}
        </SelectContent>
      </Select>

      {isGitRepository === false && (
        <p className="typography-micro text-muted-foreground mt-2">{t('multiRun.branchSelector.status.notInGitRepository')}</p>
      )}
    </div>
  );
};
