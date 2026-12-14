import { effect, Text, untracked, View } from "nsh";

import { resolveDefaultSourceBranch } from "@/lib/worktrees/worktreeSourceBranchPreference";

import { t } from "../lib/i18n";
import { Select } from "./select";
import type { SelectOption } from "./select";

export interface BranchSelectorState {
  localBranches: string[];
  remoteBranches: string[];
  isLoading: boolean;
  isGitRepository: boolean | null;
}

export type BranchSelectorProps = {
  directory: string | null;
  value: string;
  onChange: (branch: string) => void;
  class?: string;
  disabled?: boolean;
  id?: string;
  branchOptions?: BranchSelectorState;
  rootBranch?: string | null | Promise<string | null>;
  testID?: string;
};

const NO_BRANCH_OPTIONS: BranchSelectorState = {
  localBranches: [],
  remoteBranches: [],
  isLoading: false,
  isGitRepository: null,
};

export function useBranchOptions(directory: string | null, branchOptions?: BranchSelectorState): BranchSelectorState {
  if (!directory) return NO_BRANCH_OPTIONS;
  return branchOptions ?? NO_BRANCH_OPTIONS;
}

export function BranchSelector(props: BranchSelectorProps) {
  const options = () => useBranchOptions(props.directory, props.branchOptions);
  const localBranches = () => options().localBranches;
  const remoteBranches = () => options().remoteBranches;
  const allBranches = () => [...localBranches(), ...remoteBranches().map((branch) => `remotes/${branch}`)];
  const isDisabled = () => props.disabled || !options().isGitRepository || options().isLoading;

  effect(() => {
    const branches = allBranches();
    const value = props.value;
    if (props.disabled || options().isLoading || branches.length === 0) return;
    if (value && branches.includes(value)) return;
    const rootBranch = props.rootBranch ?? null;
    const onChange = props.onChange;
    let cancelled = false;
    void Promise.resolve(rootBranch)
      .catch(() => null)
      .then((root) => {
        if (cancelled) return;
        const sourceBranch = resolveDefaultSourceBranch({ branches, rootBranch: root });
        if (sourceBranch) untracked(() => onChange(sourceBranch));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  });

  const selectOptions = (): SelectOption[] => [
    ...localBranches().map((branch) => ({ value: branch, title: branch, group: t("multiRun.branchSelector.groups.localBranches") })),
    ...remoteBranches().map((branch) => ({ value: `remotes/${branch}`, title: branch, group: t("multiRun.branchSelector.groups.remoteBranches") })),
  ];
  const placeholder = () =>
    options().isLoading ? t("multiRun.branchSelector.status.loadingBranches") : t("multiRun.branchSelector.placeholder.selectSourceBranch");
  const triggerText = () => props.value || placeholder();

  return (
    <View>
      <Select
        testID={props.testID ?? props.id}
        options={selectOptions()}
        value={props.value}
        onValueChange={(branch) => props.onChange(branch)}
        disabled={isDisabled()}
        placeholder={placeholder()}
        label={triggerText()}
        triggerClass={`min-w-0 max-w-full ${props.class ?? "w-fit"}`}
        popupClass="max-h-[280px] max-w-[320px]"
        renderOption={(option) => <Text class="min-w-0 shrink whitespace-normal break-all">{option.title}</Text>}
        renderValue={() => (
          <Text class={`min-w-0 shrink truncate ${props.value ? "text-foreground" : "text-muted-foreground"}`}>
            {triggerText()}
          </Text>
        )}
      />
      {options().isGitRepository === false ? (
        <Text class="mt-2 text-[12px] leading-[17px] text-muted-foreground">
          {t("multiRun.branchSelector.status.notInGitRepository")}
        </Text>
      ) : null}
    </View>
  );
}
