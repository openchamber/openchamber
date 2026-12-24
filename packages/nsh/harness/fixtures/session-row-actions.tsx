import { host, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";
import { SessionRowActions } from "../../src/ui/session-row-actions";
import { sessionRowActionsSession, sessionRowActionsStates } from "../../src/ui/session-row-actions.states";
import { probe } from "../probe";

export function SessionRowActionsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionRowActionsStates.filter(({ id }) => !host.params.state || id === host.params.state).map(({ id, width, direction, input, layout }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={`${id}-row`} class={`group relative w-full rounded-md px-2 ${input.isTimelineRow ? "h-11" : "h-7"} justify-center`}>
            <Text class="text-[13.5px] leading-[20px]">{sessionRowActionsSession.title}</Text>
            <SessionRowActions
              testID={id}
              layout={layout}
              session={sessionRowActionsSession}
              sessionTitle={sessionRowActionsSession.title}
              archivedBucket={input.archivedBucket}
              isCurrentSession={input.isCurrentSession}
              isTimelineRow={input.isTimelineRow}
              isOneLineTimelineRow={input.isOneLineTimelineRow}
              alwaysShowActions={input.alwaysShowActions}
              isVSCode={false}
              isInWork={input.isInWork}
              toggleWork={probe(`${id}:work`)}
              setOpenSidebarMenuKey={(key) => probe(`${id}:menu-key:${key ?? "none"}`)()}
              handleDeleteSession={(_session, source) => probe(`${id}:delete:${source?.hardDelete ? "hard" : "archive"}`)()}
              isMenuOpen={input.isSessionMenuOpen}
              isSessionMenuOpen={input.isSessionMenuOpen}
              onMenuOpenChange={(open) => probe(`${id}:menu:${String(open)}`)()}
              onMenuOpenChangeComplete={() => undefined}
              archiveShortcut="⌘⌫"
              menuContent={<DropdownMenuItem testID={`${id}-menu-rename`} label={t("sessions.sidebar.session.menu.rename")} />}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
