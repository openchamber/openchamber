import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { WorktreeBranchDisplay } from "../../src/ui/worktree-branch-display";
import { worktreeBranchDisplayLocale, worktreeBranchDisplayStates } from "../../src/ui/worktree-branch-display.states";
import { probe } from "../probe";

export function WorktreeBranchDisplayFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(worktreeBranchDisplayLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground" style={{ direction: "ltr" }}>
      {locale() === worktreeBranchDisplayLocale ? worktreeBranchDisplayStates.map((state) => {
        const { id, width, direction, props, editing, rename } = state;
        const branch = signal(props.currentBranch);
        const onRename = rename ? async (oldName: string, newName: string) => {
          probe(`${id}:rename`)();
          probe(`${id}:${oldName}:${newName}`)();
          if (rename === "pending") await new Promise<void>(() => undefined);
          branch.set(newName);
        } : undefined;
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <WorktreeBranchDisplay {...props} testID={id} currentBranch={branch()} defaultEditing={editing} onRename={onRename} />
          </View>
        );
      }) : null}
    </View>
  );
}
