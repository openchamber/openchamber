import React from "react";

import { Icon } from "@/components/icon/Icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

import {
  contextMenuDanger,
  contextMenuItems,
  contextMenuSubmenu,
  contextMenuTrigger,
} from "../../../src/ui/context-menu.states";
import type { ContextMenuFixtureItem } from "../../../src/ui/context-menu.states";

function Item({ item }: { item: ContextMenuFixtureItem }) {
  return (
    <ContextMenuItem
      data-testid={`item-${item.id}`}
      disabled={item.disabled}
      data-variant={item.destructive ? "destructive" : undefined}
      className={item.destructive ? "text-destructive" : undefined}
    >
      {item.icon ? <Icon name={item.icon} /> : null}
      <span data-testid={`item-${item.id}-label`}>{item.label}</span>
    </ContextMenuItem>
  );
}

export function ContextMenuFixture() {
  const trigger = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const target = trigger.current;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    target.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      }),
    );
  }, []);
  return (
    <div style={{ padding: 16, width: 480, height: 300 }}>
      <ContextMenu>
        <ContextMenuTrigger
          ref={trigger}
          data-testid="trigger"
          className="flex h-20 w-60 items-center justify-center rounded-lg border border-dashed border-border typography-ui-label text-muted-foreground"
        >
          {contextMenuTrigger}
        </ContextMenuTrigger>
        <ContextMenuContent data-testid="popup">
          {contextMenuItems.map((item) => (
            <Item key={item.id} item={item} />
          ))}
          <ContextMenuSub>
            <ContextMenuSubTrigger data-testid={`item-${contextMenuSubmenu.id}`}>
              <span data-testid={`item-${contextMenuSubmenu.id}-label`}>{contextMenuSubmenu.label}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              {contextMenuSubmenu.items.map((item) => (
                <Item key={item.id} item={item} />
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuSeparator data-testid="separator" />
          <Item item={contextMenuDanger} />
        </ContextMenuContent>
      </ContextMenu>
    </div>
  );
}
