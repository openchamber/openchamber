import { computed, Text, View } from "nsh";

import { useProjectLeads } from "@/components/session/sidebar/sessions/useProjectLeads";
import type { LeadAvatar } from "@/lib/leadAvatar";
import type { Session } from "@/lib/opencode/model";
import { getLeadAvatar, isLeadSession } from "@/lib/sessionLead";
import { resolveSessionProject } from "@/lib/sessionProjectResolution";
import { spaceProjectDirectoryIn, useSpacesStore } from "@/lib/spaces/spaces-state";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { handSessionToLead } from "@/sync/session-lead";

import { t } from "../lib/i18n";
import { openLeadAppearance } from "../ported/components/session/leadAppearanceRequest";
import { nativeSidebarLists, nativeSidebarProjectWorktrees } from "../ported/components/session/sidebar/nativeSidebarLists";
import { select, track } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { DropdownMenuItem, DropdownMenuSub } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { LeadAvatarIcon } from "./lead-avatar-icon";
import type { SessionMenuSlots as ActionMenuSlots } from "./session-menu-slots";
import { SessionMenuItemHint } from "./session-menu-item-hint";
import { toast } from "./toast";

export type SessionMenuSlots = {
  Item: typeof DropdownMenuItem;
  Sub: typeof DropdownMenuSub;
};

export const dropdownSessionMenuSlots: SessionMenuSlots = { Item: DropdownMenuItem, Sub: DropdownMenuSub };

type LeadTargetsInput = {
  session: Session;
  projectId: string | null;
  leads?: readonly Session[];
  onHandToLead?: (sessionId: string, leadId: string) => Promise<void>;
};

function leadTargets(props: LeadTargetsInput) {
  const projectLeads = useHook(() => useProjectLeads(props.projectId, props.session.id));
  const projects = select(useProjectsStore, (state) => state.projects);
  const worktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const leads = () => {
    const projectId = props.projectId;
    if (!projectId) return [];
    if (props.leads) return props.leads;
    const knownProjects = projects();
    const knownWorktrees = nativeSidebarProjectWorktrees(knownProjects, worktrees());
    if (!knownWorktrees) return projectLeads();
    const native = nativeSidebarLists();
    const nativeIds = new Set(native.sessions.map((session) => session.id));
    const spaces = track(useSpacesStore);
    return [
      ...projectLeads().filter((lead) => !nativeIds.has(lead.id)),
      ...native.sessions.filter((session) => session.id !== props.session.id && isLeadSession(session)),
    ].filter((lead) => {
      const directory = lead.directory ?? null;
      return resolveSessionProject(knownProjects, knownWorktrees, directory, spaceProjectDirectoryIn(spaces, directory))?.id === projectId;
    });
  };
  const handTo = (lead: Session) => {
    const hand = props.onHandToLead ?? handSessionToLead;
    void hand(props.session.id, lead.id).catch((error: Error) => {
      toast.error(t("sessions.sidebar.session.handToLead.failed"), { description: error instanceof Error ? error.message : undefined });
    });
  };
  return { leads, handTo };
}

export type HandToLeadMenuProps = LeadTargetsInput & {
  slots?: SessionMenuSlots;
  testID?: string;
};

export function HandToLeadMenu(props: HandToLeadMenuProps) {
  const slots = () => props.slots ?? dropdownSessionMenuSlots;
  const targets = leadTargets(props);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    if (targets.leads().length === 0) return null;
    const { Item, Sub } = slots();
    return (
      <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.handToLead")}>
        <Sub testID={props.testID} label={t("sessions.sidebar.session.menu.handToLead")}>
          <View class="min-w-[12rem] max-w-[19.5rem]">
            {targets.leads().map((lead) => {
              const avatar = getLeadAvatar(lead);
              const title = lead.title || t("sessions.sidebar.session.untitled");
              return (
                <Item testID={partID(`lead-${lead.id}`)} accessibilityLabel={title} onSelect={() => targets.handTo(lead)}>
                  {avatar ? <LeadAvatarIcon sessionId={lead.id} avatar={avatar} class="me-1 size-3.5 shrink-0" /> : null}
                  <Text class="truncate">{title}</Text>
                </Item>
              );
            })}
          </View>
        </Sub>
      </SessionMenuItemHint>
    );
  };
}

export type HandToLeadSubmenuProps = LeadTargetsInput & {
  slots: ActionMenuSlots;
  testID?: string;
};

export function HandToLeadSubmenu(props: HandToLeadSubmenuProps) {
  const targets = leadTargets(props);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const hasLeads = computed(() => targets.leads().length > 0);
  return () => {
    if (!hasLeads()) return null;
    const { Item, Sub, SubTrigger, SubContent } = props.slots;
    return (
      <Sub>
        <SubTrigger testID={props.testID} class="w-full [&>svg]:me-1" hint={t("sessions.sidebar.session.menuHint.handToLead")}>
          <Icon name="lead" class="me-1 size-3.5 text-muted-foreground" />
          <Text class="min-w-0 flex-1 truncate">{t("sessions.sidebar.session.menu.handToLead")}</Text>
        </SubTrigger>
        <SubContent class="min-w-[200px] max-w-[320px]">
          <Each of={targets.leads()} key={(lead) => lead.id}>{(lead) => {
            const title = () => lead().title || t("sessions.sidebar.session.untitled");
            return (
              <Item testID={partID(`lead-${lead().id}`)} accessibilityLabel={title()} onSelect={() => targets.handTo(lead())}>
                <If when={getLeadAvatar(lead())}>{(avatar) => <LeadAvatarIcon sessionId={lead().id} avatar={avatar()} class="me-1 size-3.5 shrink-0" />}</If>
                <Text class="truncate">{title()}</Text>
              </Item>
            );
          }}</Each>
        </SubContent>
      </Sub>
    );
  };
}

export type LeadAppearanceMenuItemProps = {
  session: Session;
  avatar: LeadAvatar;
  Item?: SessionMenuSlots["Item"];
  onOpenLeadAppearance?: (session: Session) => void;
  testID?: string;
};

const openAppearance = (session: Session) => openLeadAppearance(session, null);

export function LeadAppearanceMenuItem(props: LeadAppearanceMenuItemProps) {
  return () => {
    const Item = props.Item ?? DropdownMenuItem;
    return (
      <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.leadAppearance")}>
        <Item testID={props.testID} accessibilityLabel={t("sessions.sidebar.session.menu.leadAppearance")} onSelect={() => (props.onOpenLeadAppearance ?? openAppearance)(props.session)}>
          <LeadAvatarIcon sessionId={props.session.id} avatar={props.avatar} class="me-1 size-3.5 shrink-0" />
          <Text>{t("sessions.sidebar.session.menu.leadAppearance")}</Text>
        </Item>
      </SessionMenuItemHint>
    );
  };
}
