import { Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { IconButton } from "../../src/ui/icon-button";
import { KnowledgeCard } from "../../src/ui/knowledge-card";
import { knowledgeCardStates } from "../../src/ui/knowledge-card.states";
import { probe } from "../probe";

export function KnowledgeCardFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {knowledgeCardStates.map(({ id, width, direction, entryId, selected, label, title, body, footer, actions, menu }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <KnowledgeCard
            testID={id}
            entryId={entryId}
            selected={selected}
            label={label}
            onOpen={probe(`${id}:onOpen`)}
            header={<Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] font-medium text-foreground">{title}</Text>}
            actions={actions ? <IconButton icon="close" label={t("dialog.common.actions.cancel")} onPress={probe(`${id}:action`)} /> : undefined}
            menuItems={menu ? [{ id: "delete", label: t("dialog.common.actions.cancel"), onSelect: probe(`${id}:menu:delete`) }] : undefined}
            footer={footer ? <Text class="text-[12px] leading-[17px] text-muted-foreground">{footer}</Text> : undefined}
          >
            {body ? <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{body}</Text> : undefined}
          </KnowledgeCard>
        </View>
      ))}
    </View>
  );
}
