import { computed, Text, View } from "nsh";

import { t } from "../lib/i18n";

export type GitSubmoduleState = {
  headCommit: string | null;
  indexCommit: string | null;
  worktreeCommit: string | null;
  hasTrackedChanges: boolean;
  hasUntrackedFiles: boolean;
  hasConflict: boolean;
};

export type SubmoduleDiffSummaryProps = {
  state: GitSubmoduleState;
  staged: boolean;
  testID?: string;
};

const shortCommit = (commit: string) => commit.slice(0, 7);

function commitSummary(state: GitSubmoduleState, staged: boolean): string | null {
  if (state.hasConflict) return t("diffView.submodule.conflict");

  const from = staged ? state.headCommit : state.indexCommit;
  const to = staged ? state.indexCommit : state.worktreeCommit;
  if (from && to) {
    return from === to
      ? t("diffView.submodule.commitUnchanged", { commit: shortCommit(to) })
      : t("diffView.submodule.commitChanged", { from: shortCommit(from), to: shortCommit(to) });
  }
  if (to) return t("diffView.submodule.added", { commit: shortCommit(to) });
  if (from) {
    return staged
      ? t("diffView.submodule.removed", { commit: shortCommit(from) })
      : t("diffView.submodule.notCheckedOut", { commit: shortCommit(from) });
  }
  return null;
}

const META = "text-[12.5px] leading-[18px] text-muted-foreground";

export function SubmoduleDiffSummary(props: SubmoduleDiffSummaryProps) {
  const summary = computed(() => commitSummary(props.state, props.staged));
  const rowID = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  return (
    <View testID={props.testID} class="flex-col gap-1 rounded-[9px] border border-oc-edge bg-background px-3 py-2">
      <View testID={rowID("title")} class="items-start">
        <Text class="text-[13.5px] leading-[20px] font-semibold text-foreground">{t("diffView.submodule.title")}</Text>
      </View>
      <If when={summary()}>
        <View testID={rowID("commit")} class="items-start">
          <Text class={META}>{summary()}</Text>
        </View>
      </If>
      <If when={!props.staged && props.state.hasTrackedChanges}>
        <View testID={rowID("tracked")} class="items-start">
          <Text class={META}>{t("diffView.submodule.trackedChanges")}</Text>
        </View>
      </If>
      <If when={!props.staged && props.state.hasUntrackedFiles}>
        <View testID={rowID("untracked")} class="items-start">
          <Text class={META}>{t("diffView.submodule.untrackedFiles")}</Text>
        </View>
      </If>
    </View>
  );
}
