import { View } from "nsh";

import { Button } from "../../src/ui/button";
import { SourceControlAccountList } from "../../src/ui/source-control-account-list";
import { sourceControlAccountLabels as labels, sourceControlAccountListStates } from "../../src/ui/source-control-account-list.states";
import { probe } from "../probe";

export function SourceControlAccountListFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sourceControlAccountListStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <SourceControlAccountList
            testID={state.id}
            accounts={state.accounts}
            avatarAlt={(username) => `${username} avatar`}
            sourceLabel={(account) => labels.sources[account.source]}
            statusLabel={(account) => (account.status === "invalid" ? labels.invalid : null)}
            currentLabel={labels.current}
            renderActions={(account) => (
              <Button testID={`${state.id}-action-${account.id}`} variant="outline" size="xs" label={labels.action} onPress={probe(`${state.id}:remove:${account.id}`)} />
            )}
          />
        </View>
      ))}
    </View>
  );
}
