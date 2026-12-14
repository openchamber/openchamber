import { useLayoutEffect, useRef } from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { Icon } from "@/components/icon/Icon";
import { contextSessionMenuSlots, dropdownSessionMenuSlots } from "@/components/session/sidebar/sessions/sessionMenuSlots";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatMessage } from "@/lib/i18n";
import { dict as en } from "@/lib/i18n/messages/en";
import { dict as uk } from "@/lib/i18n/messages/uk";

import {
  sessionMenuSlotsColumnWidth,
  sessionMenuSlotsFrameHeight,
  sessionMenuSlotsLabels as labels,
  sessionMenuSlotsStates,
} from "../../../src/ui/session-menu-slots.states";
import type { SessionMenuSlotsState } from "../../../src/ui/session-menu-slots.states";
import { PortalsInFixture } from "./portals";

const phrase = (state: SessionMenuSlotsState, key: typeof labels[keyof typeof labels]) => formatMessage(state.localized ? uk : en, key);

function MenuItems({ state }: { state: SessionMenuSlotsState }) {
  const { Item, Separator, Sub, SubTrigger, SubContent } =
    state.kind === "context" ? contextSessionMenuSlots : dropdownSessionMenuSlots;
  const id = (part: string) => `${state.id}-${part}`;
  return (
    <>
      <Item data-testid={id("rename")}>{phrase(state, state.localized ? labels.long : labels.rename)}</Item>
      <Item data-testid={id("copy")} disabled={state.itemDisabled} closeOnClick={false}>{phrase(state, labels.copy)}</Item>
      <Separator data-testid={id("separator")} />
      <Sub defaultOpen={state.subOpen}>
        <SubTrigger data-testid={id("sub")} disabled={state.subDisabled}>
          <Icon name="folder" className="size-4 text-muted-foreground" />
          <span>{phrase(state, labels.sub)}</span>
        </SubTrigger>
        <SubContent dir={state.direction}>
          <Item data-testid={id("inner")}>{phrase(state, labels.inner)}</Item>
          <Item data-testid={id("inner-next")}>{phrase(state, labels.innerNext)}</Item>
        </SubContent>
      </Sub>
    </>
  );
}

const TRIGGER_CLASS = "flex h-7 w-[132px] items-center justify-center rounded-lg bg-muted/30 typography-ui-label hover:bg-interactive-hover focus-visible:bg-interactive-hover";

function ContextState({ state }: { state: SessionMenuSlotsState }) {
  const trigger = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!state.open || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    trigger.current.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: rect.left,
      clientY: rect.bottom,
    }));
  }, [state.open]);
  return (
    <ContextMenu>
      <ContextMenuTrigger ref={trigger} tabIndex={0} data-testid={`${state.id}-trigger`} className={TRIGGER_CLASS}>
        {phrase(state, labels.trigger)}
      </ContextMenuTrigger>
      <ContextMenuContent dir={state.direction}><MenuItems state={state} /></ContextMenuContent>
    </ContextMenu>
  );
}

function DropdownState({ state }: { state: SessionMenuSlotsState }) {
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu open={state.open || undefined} modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" ref={trigger} data-testid={`${state.id}-trigger`} className={TRIGGER_CLASS}>
          {phrase(state, labels.trigger)}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent anchor={trigger} align="start" dir={state.direction}>
        <MenuItems state={state} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SessionMenuSlotsFixture() {
  const requested = new URLSearchParams(location.search).get("state");
  const selected = sessionMenuSlotsStates.find(({ id }) => id === requested);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", width: 2 * sessionMenuSlotsColumnWidth + 32, padding: 16 }}>
      <PortalsInFixture />
      {(selected ? [selected] : sessionMenuSlotsStates).map((state) => (
        <div key={state.id} style={{ width: sessionMenuSlotsColumnWidth }}>
          <DirectionProvider direction={state.direction}>
            <div dir={state.direction} data-testid={state.id} style={{ width: state.width, height: sessionMenuSlotsFrameHeight }}>
              {state.kind === "context" ? <ContextState state={state} /> : <DropdownState state={state} />}
            </div>
          </DirectionProvider>
        </div>
      ))}
    </div>
  );
}
