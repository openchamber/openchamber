import { Text, View } from "nsh";

import { KnowledgeMenu, KnowledgePinToggle, KnowledgeRowContextMenu } from "../../src/ui/knowledge-actions";
import type { KnowledgeMenuItem } from "../../src/ui/knowledge-actions";
import { knowledgeActionsItems, knowledgeActionsStates } from "../../src/ui/knowledge-actions.states";
import { probe } from "../probe";

const itemsFor = (id: string): KnowledgeMenuItem[] =>
  knowledgeActionsItems.map((item) => ({ ...item, onSelect: probe(`select:${id}:${item.id}`) }));

export function KnowledgeActionsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {knowledgeActionsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={`${state.id}-row`} class="group/knowledge flex-row items-center gap-1">
            {state.kind === "pin" ? (
              <KnowledgePinToggle
                testID={state.id}
                pinned={state.pinned}
                alwaysVisible={state.alwaysVisible}
                onToggle={probe(`toggle:${state.id}`)}
              />
            ) : state.kind === "menu" ? (
              <KnowledgeMenu testID={state.id} items={itemsFor(state.id)} disabled={state.disabled} alwaysVisible={state.alwaysVisible} />
            ) : (
              <KnowledgeRowContextMenu
                testID={state.id}
                items={itemsFor(state.id)}
                disabled={state.disabled}
                render={(children) => <View class="min-w-0 flex-1 rounded-md px-2 py-1 hover:bg-interactive-hover">{children}</View>}
              >
                <Text class="truncate text-[13.5px] leading-[20px]">{state.row}</Text>
              </KnowledgeRowContextMenu>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}
