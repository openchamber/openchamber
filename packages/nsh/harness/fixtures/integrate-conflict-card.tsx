import { signal, Storage, View } from "nsh";

import { IntegrateConflictCard } from "../../src/ui/integrate-conflict-card";
import { fixtureSessionId, integrateConflictCardStates, machineRoot } from "../../src/ui/integrate-conflict-card.states";
import { probe } from "../probe";

export function IntegrateConflictCardFixture() {
  const sessionId = signal<string | null>(fixtureSessionId);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {[0, 2, 4].map((first) => (
        <View class="flex-row items-start gap-3">
          {integrateConflictCardStates.slice(first, first + 2).map(({ id, width, direction, conflict, acting }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <IntegrateConflictCard
                testID={id}
                conflict={conflict}
                directory={conflict.state.repoRoot}
                currentSessionId={sessionId()}
                acting={acting}
                abortIntegrate={async () => {
                  probe(`${id}:abort`)();
                  return { kind: "aborted" };
                }}
                continueIntegrate={async () => {
                  probe(`${id}:continue`)();
                  return { kind: "success", moved: 1 };
                }}
                listIntegrateConflicts={async (directory) => {
                  probe(`${id}:conflicts:${directory}`)();
                  return [conflict];
                }}
                loadMagicPrompts={async (directory) => {
                  probe(`${id}:prompts:${directory}`)();
                  return {
                    render: (key, vars = {}) => key === "git.integrate.cherrypick.resolve.visible"
                      ? `Resolve ${vars.current_commit} on ${vars.target_branch}.`
                      : `Repo root: ${vars.repo_root}\nTemp target worktree: ${vars.temp_worktree_path}`,
                  };
                }}
                machinePathOf={(directory) => directory.startsWith(`${machineRoot}/`) ? directory.slice(machineRoot.length) : directory}
                openNewSessionDraft={(options) => {
                  probe(`${id}:draft`)();
                  sessionId.set(null);
                  void Storage.setItem(`${id}:draft`, JSON.stringify(options));
                }}
                setPendingInputText={(text, mode) => {
                  probe(`${id}:input:${mode}`)();
                  void Storage.setItem(`${id}:prompt`, text);
                }}
                setPendingSyntheticParts={(parts) => {
                  probe(`${id}:parts`)();
                  void Storage.setItem(`${id}:parts`, JSON.stringify(parts));
                }}
                onActed={async () => probe(`${id}:onActed`)()}
                onSettled={probe(`${id}:onSettled`)}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
