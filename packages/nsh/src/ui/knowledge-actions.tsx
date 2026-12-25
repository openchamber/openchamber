import { View } from "nsh";
import type { JSX } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { INSTANT_TOOLTIP, rowTooltip } from "./row-tooltip";
import { TooltipView } from "./tooltip-hold";

const KNOWLEDGE_ICON_BUTTON_CLASS =
  "inline-flex flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40";

/** React's touch floor (`mobile.css`) lifts every button to 36px on a phone surface. */
const iconButtonSize = (phone: boolean | undefined) => (phone ? "h-9 w-9" : "h-6 w-6");

const HOVER_REVEAL_CLASS =
  "opacity-0 group-hover/knowledge:opacity-100 group-has-focus-visible/knowledge:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100";

const useKnowledgeRevealClass = () => {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  return () => (isMobile() ? "" : HOVER_REVEAL_CLASS);
};

export type KnowledgePinToggleProps = {
  pinned: boolean;
  onToggle: () => void;
  alwaysVisible?: boolean;
  attachLabel?: string;
  phone?: boolean;
  testID?: string;
};

export function KnowledgePinToggle(props: KnowledgePinToggleProps) {
  const hoverReveal = useKnowledgeRevealClass();
  const reveal = () => (props.alwaysVisible ? "" : hoverReveal());
  const label = () =>
    props.pinned
      ? t("rightSidebar.contextNotesTodo.pin.detach")
      : props.attachLabel ?? t("rightSidebar.contextNotesTodo.pin.attach");
  return (
    <TooltipView
      closeOnLift
      testID={props.testID}
      role="button"
      onPress={() => props.onToggle()}
      class={cx(KNOWLEDGE_ICON_BUTTON_CLASS, iconButtonSize(props.phone), reveal())}
      accessibilityLabel={label()}
      accessibilityState={{ pressed: props.pinned }}
      tooltip={rowTooltip(label(), INSTANT_TOOLTIP)}
    >
      <Icon name={props.pinned ? "pushpin-2-fill" : "pushpin-2"} class="h-3.5 w-3.5" />
    </TooltipView>
  );
}

export type KnowledgeMenuItem = {
  id: string;
  label: string;
  hint?: string;
  destructive?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export type KnowledgeMenuProps = {
  items: KnowledgeMenuItem[];
  disabled?: boolean;
  alwaysVisible?: boolean;
  phone?: boolean;
  onOpenChange?: (open: boolean) => void;
  testID?: string;
};

const itemTestID = (testID: string | undefined, id: string) => (testID ? `${testID}-item-${id}` : undefined);

export function KnowledgeMenu(props: KnowledgeMenuProps) {
  const hoverReveal = useKnowledgeRevealClass();
  const reveal = () => (props.alwaysVisible ? "" : cx(hoverReveal(), "pointer-fine:hidden"));
  const label = () => t("rightSidebar.contextNotesTodo.actions.more");
  return (
    <DropdownMenu
      testID={props.testID ? `${props.testID}-menu` : undefined}
      onOpenChange={(open: boolean) => props.onOpenChange?.(open)}
      align="end"
      contentClass="min-w-48"
      trigger={
        <TooltipView
          closeOnLift
          testID={props.testID}
          role="button"
          disabled={props.disabled}
          class={cx(KNOWLEDGE_ICON_BUTTON_CLASS, iconButtonSize(props.phone), reveal())}
          accessibilityLabel={label()}
          tooltip={rowTooltip(label(), INSTANT_TOOLTIP)}
        >
          <Icon name="more" class="h-3.5 w-3.5" />
        </TooltipView>
      }
    >
      {props.items.map((item) => (
        <DropdownMenuItem
          testID={itemTestID(props.testID, item.id)}
          variant={item.destructive ? "destructive" : "default"}
          disabled={item.disabled}
          onSelect={item.onSelect}
          label={item.label}
        />
      ))}
    </DropdownMenu>
  );
}

export type KnowledgeRowContextMenuProps = {
  items: KnowledgeMenuItem[];
  disabled?: boolean;
  render: (children: JSX.Element) => JSX.Element;
  children: JSX.Element;
  testID?: string;
};

export function KnowledgeRowContextMenu(props: KnowledgeRowContextMenuProps) {
  return (
    <ContextMenu
      testID={props.testID ? `${props.testID}-menu` : undefined}
      triggerTestID={props.testID}
      disabled={props.disabled}
      popupClass="min-w-48"
      trigger={props.render(props.children)}
    >
      {props.items.map((item) => (
        <ContextMenuItem
          testID={itemTestID(props.testID, item.id)}
          class={item.destructive ? "text-destructive focus:text-destructive" : undefined}
          disabled={item.disabled}
          onSelect={item.onSelect}
          label={item.label}
        />
      ))}
    </ContextMenu>
  );
}
