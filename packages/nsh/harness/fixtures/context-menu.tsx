import { host, signal, Text, View } from "nsh";

import { ContextMenu, ContextMenuItem, ContextMenuSeparator, ContextMenuSub } from "../../src/ui/context-menu";
import {
  contextMenuDanger,
  contextMenuItems,
  contextMenuSubmenu,
  contextMenuTrigger,
} from "../../src/ui/context-menu.states";
import { probe } from "../probe";

export function ContextMenuFixture() {
  const nearBottom = host.params.nearBottom === "true";
  const open = signal(false);
  return (
    <View testID="fixture" class={`${nearBottom ? "absolute bottom-0 start-0 justify-end" : ""} w-[480px] h-[300px] items-start p-4 bg-background text-foreground antialiased`}>
      <ContextMenu triggerFocusable
        open={nearBottom ? open() : undefined}
        triggerTestID="trigger"
        triggerClass="h-20 w-60 items-center justify-center rounded-[9px] border border-dashed border-border"
        onOpenChange={(next) => {
          open.set(next);
          probe(next ? "open" : "close")();
        }}
        trigger={<Text class="text-[13.5px] leading-[20px] text-muted-foreground">{contextMenuTrigger}</Text>}
      >
        {contextMenuItems.map((item) => (
          <ContextMenuItem
            testID={`item-${item.id}`}
            label={item.label}
            icon={item.icon}
            disabled={item.disabled}
            onSelect={probe(`select:${item.id}`)}
          />
        ))}
        <ContextMenuSub testID={`item-${contextMenuSubmenu.id}`} label={contextMenuSubmenu.label}>
          {contextMenuSubmenu.items.map((item) => (
            <ContextMenuItem testID={`item-${item.id}`} label={item.label} onSelect={probe(`select:${item.id}`)} />
          ))}
        </ContextMenuSub>
        <ContextMenuSeparator testID="separator" />
        <ContextMenuItem
          testID={`item-${contextMenuDanger.id}`}
          label={contextMenuDanger.label}
          icon={contextMenuDanger.icon}
          variant="destructive"
          onSelect={probe(`select:${contextMenuDanger.id}`)}
        />
      </ContextMenu>
    </View>
  );
}
