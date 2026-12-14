import * as React from "react";

import { Icon } from "@/components/icon/Icon";
import { HandToLeadMenu, LeadAppearanceMenuItem } from "@/components/session/sidebar/sessions/HandToLeadMenu";
import { dropdownSessionMenuSlots } from "@/components/session/sidebar/sessions/sessionMenuSlots";
import type { SessionMenuSlots } from "@/components/session/sidebar/sessions/sessionMenuSlots";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { dropdownTriggerVariants } from "@/components/ui/dropdown-trigger";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { getLeadAvatar } from "@/lib/sessionLead";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import {
  handToLeadEmptyProject,
  handToLeadLeads,
  handToLeadMenuStates,
  handToLeadSession,
} from "../../../src/ui/hand-to-lead-menu.states";
import type { HandToLeadMenuState } from "../../../src/ui/hand-to-lead-menu.states";
import { PortalsInFixture } from "./portals";

useGlobalSessionsStore.setState({ activeSessions: [handToLeadSession, ...handToLeadLeads] });
useProjectsStore.setState({
  projects: [
    { id: "proj-1", path: "/work/app", label: "app" },
    { id: handToLeadEmptyProject, path: "/work/empty", label: "empty" },
  ],
});

function OpenSub(props: React.ComponentProps<typeof DropdownMenuSub>) {
  return <DropdownMenuSub {...props} defaultOpen />;
}

type TaggedItemProps = {
  children?: React.ReactNode;
  className?: string;
  onClick?: (event: React.MouseEvent<HTMLElement>) => void;
  "data-hand-to-lead-target"?: string;
  "data-session-lead-appearance"?: string;
};

const slotsFor = new Map<string, SessionMenuSlots>();

function taggedSlots(frame: string, open: boolean): SessionMenuSlots {
  const cached = slotsFor.get(frame);
  if (cached) return cached;
  const TaggedTrigger = (props: React.ComponentProps<typeof DropdownMenuSubTrigger>) => (
    <DropdownMenuSubTrigger {...props} data-testid={frame} />
  );
  const TaggedItem = (props: TaggedItemProps) => {
    const target = props["data-hand-to-lead-target"];
    const appearance = props["data-session-lead-appearance"];
    const testID = target === undefined
      ? appearance === undefined ? undefined : `${frame}-appearance`
      : `${frame}-lead-${target}`;
    return <DropdownMenuItem {...props} data-testid={testID} />;
  };
  const slots: SessionMenuSlots = {
    ...dropdownSessionMenuSlots,
    Item: TaggedItem,
    Sub: open ? OpenSub : dropdownSessionMenuSlots.Sub,
    SubTrigger: TaggedTrigger,
  };
  slotsFor.set(frame, slots);
  return slots;
}

function Frame({ state }: { state: HandToLeadMenuState }) {
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = React.useState<HTMLButtonElement | null>(null);
  React.useLayoutEffect(() => setAnchor(trigger.current), []);
  const lead = handToLeadLeads[0];
  const avatar = getLeadAvatar(lead);
  const slots = taggedSlots(state.id, state.variant === "open");
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height, alignSelf: state.direction === "rtl" ? "flex-end" : undefined }}>
      <DropdownMenu open={anchor !== null}>
        <DropdownMenuTrigger asChild>
          <button ref={trigger} type="button" data-testid={`${state.id}-trigger`} className={dropdownTriggerVariants()}>
            <span>Session</span>
            <Icon name="arrow-down-s" />
          </button>
        </DropdownMenuTrigger>
        {anchor ? (
          <DropdownMenuContent anchor={anchor} align="start">
            <HandToLeadMenu session={handToLeadSession} projectId={state.projectId} slots={slots} />
            {avatar ? <LeadAppearanceMenuItem session={lead} avatar={avatar} Item={slots.Item} /> : null}
          </DropdownMenuContent>
        ) : null}
      </DropdownMenu>
    </div>
  );
}

export function HandToLeadMenuFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16, width: 1200, boxSizing: "border-box" }}>
          {handToLeadMenuStates.map((state) => (
            <Frame key={state.id} state={state} />
          ))}
        </div>
        <PortalsInFixture />
      </TooltipProvider>
    </I18nProvider>
  );
}
