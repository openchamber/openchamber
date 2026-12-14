import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { BranchSelector } from "../../src/ui/git-branch-selector";
import { branchSelectorPreview } from "../../src/ui/git-branch-selector.states";
import { probe } from "../probe";

function Preview({ state }: { state: ReturnType<typeof branchSelectorPreview>[number] }) {
  const { id, width, x, y, direction, props, counts, notice, createResult } = state;
  let recent = state.recent ?? [];
  return (
    <View testID={`${id}-frame`} class="absolute h-7 flex-row items-center" style={{ left: x, top: y, width, direction }}>
      <BranchSelector
        {...props}
        testID={id}
        switchBlockedNotice={notice ? t("gitView.branch.switchBlockedNotice") : null}
        getRecentBranches={() => recent}
        rememberRecentBranch={(_directory, branch) => {
          recent = [branch, ...recent.filter(name => name !== branch)].slice(0, 5);
          return recent;
        }}
        getGitUnpushedBranchCounts={async () => ({ counts: counts ?? {} })}
        onCheckout={branch => {
          probe(`${id}:checkout`)();
          probe(`${id}:checkout:${branch}`)();
        }}
        onCreate={async name => {
          probe(`${id}:create`)();
          probe(`${id}:create:${name}`)();
          if (createResult === "reject") throw new Error("Branch already exists");
          if (createResult === "pending") await new Promise<void>(() => undefined);
        }}
      />
    </View>
  );
}

export function BranchSelectorFixture() {
  const selected = String(host.params.state ?? "");
  const states = branchSelectorPreview(selected);
  const ready = signal(false);
  void showLocale(selected ? "en" : "es").then(() => ready.set(true));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return () => ready() ? (
    <View testID="fixture" class="relative h-[800px] w-[1280px] bg-background text-foreground">
      {states.map(state => <Preview state={state} />)}
    </View>
  ) : null;
}
