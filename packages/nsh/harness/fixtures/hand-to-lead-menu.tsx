import { host, signal, View } from "nsh";

import { getLeadAvatar } from "@/lib/sessionLead";

import { DropdownMenu, DropdownMenuItem, DropdownMenuSub } from "../../src/ui/dropdown-menu/dropdown-menu";
import type { DropdownMenuSubProps } from "../../src/ui/dropdown-menu/dropdown-menu";
import { DropdownTrigger } from "../../src/ui/dropdown-trigger/dropdown-trigger";
import { HandToLeadMenu, LeadAppearanceMenuItem } from "../../src/ui/hand-to-lead-menu";
import type { SessionMenuSlots } from "../../src/ui/hand-to-lead-menu";
import { handToLeadLeads, handToLeadMenuStates, handToLeadSession } from "../../src/ui/hand-to-lead-menu.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

const BEHAVIOR_ID = "hand-to-lead-menu-behavior";

function StartOpenSub(props: DropdownMenuSubProps) {
  const open = signal(true);
  return <DropdownMenuSub {...props} open={open()} onOpenChange={(next) => open.set(next)} />;
}

const openSlots: SessionMenuSlots = { Item: DropdownMenuItem, Sub: StartOpenSub };

function handTo(fail: boolean) {
  return async (sessionId: string, leadId: string) => {
    probe(`hand:${sessionId}:${leadId}`)();
    if (fail) throw new Error("The lead is busy");
  };
}

export function HandToLeadMenuFixture() {
  const fail = host.params.hand === "fail";
  const lead = handToLeadLeads[0];
  const avatar = getLeadAvatar(lead);
  return (
    <View testID="fixture" class="self-start w-[1200px] gap-2 p-4 items-start bg-background text-foreground antialiased">
      {handToLeadMenuStates.map((state) => (
        <View
          testID={`${state.id}-frame`}
          style={{ width: state.width, height: state.height, direction: state.direction, alignSelf: state.direction === "rtl" ? "flex-end" : undefined }}
        >
          <DropdownMenu defaultOpen trigger={<DropdownTrigger testID={`${state.id}-trigger`} label="Session" />}>
            <HandToLeadMenu
              testID={state.id}
              session={handToLeadSession}
              projectId={state.projectId}
              leads={state.leads}
              slots={state.variant === "open" ? openSlots : undefined}
              onHandToLead={handTo(fail)}
            />
            {avatar ? (
              <LeadAppearanceMenuItem
                testID={`${state.id}-appearance`}
                session={lead}
                avatar={avatar}
                onOpenLeadAppearance={(session) => probe(`appearance:${session.id}`)()}
              />
            ) : null}
          </DropdownMenu>
        </View>
      ))}
      <Toaster />
    </View>
  );
}

export function HandToLeadMenuBehaviorFixture() {
  const fail = host.params.hand === "fail";
  const lead = handToLeadLeads[0];
  const avatar = getLeadAvatar(lead);
  return (
    <View testID="fixture" class="self-start w-[480px] p-4 items-start bg-background text-foreground antialiased">
      <View style={{ width: 320, height: 200 }}>
        <DropdownMenu defaultOpen trigger={<DropdownTrigger testID={`${BEHAVIOR_ID}-trigger`} label="Session" />}>
          <HandToLeadMenu
            testID={BEHAVIOR_ID}
            session={handToLeadSession}
            projectId="proj-1"
            leads={handToLeadLeads}
            onHandToLead={handTo(fail)}
          />
          {avatar ? (
            <LeadAppearanceMenuItem
              testID={`${BEHAVIOR_ID}-appearance`}
              session={lead}
              avatar={avatar}
              onOpenLeadAppearance={(session) => probe(`appearance:${session.id}`)()}
            />
          ) : null}
        </DropdownMenu>
      </View>
      <Toaster />
    </View>
  );
}
