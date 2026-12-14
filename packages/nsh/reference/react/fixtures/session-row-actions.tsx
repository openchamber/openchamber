import { useLayoutEffect } from "react";

import { SessionRowActions } from "@/components/session/sidebar/sessions/SessionRowActions";
import { resolveSessionRowActionLayout } from "@/components/session/sidebar/sessions/sessionRowLayout";
import { DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { sessionRowActionsSession, sessionRowActionsStates } from "../../../src/ui/session-row-actions.states";
import type { SessionRowActionsState } from "../../../src/ui/session-row-actions.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function Row({ state }: { state: SessionRowActionsState }) {
  const { t } = useI18n();
  const { id, input } = state;
  const layout = resolveSessionRowActionLayout({
    isVSCode: false,
    alwaysShowActions: input.alwaysShowActions,
    archivedBucket: input.archivedBucket,
    mobileVariant: false,
    canTrackWork: true,
    isTimelineRow: input.isTimelineRow,
    isOneLineTimelineRow: input.isOneLineTimelineRow,
    isSessionMenuOpen: input.isSessionMenuOpen,
  });
  return (
    <div data-testid={`${id}-row`} className={`group relative flex w-full flex-col justify-center rounded-md px-2 ${input.isTimelineRow ? "h-11" : "h-7"}`}>
      <span className="typography-ui-label">{sessionRowActionsSession.title}</span>
      <SessionRowActions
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
        toggleWork={noop}
        setOpenSidebarMenuKey={noop}
        handleDeleteSession={noop}
        isMenuOpen={input.isSessionMenuOpen}
        isSessionMenuOpen={input.isSessionMenuOpen}
        onMenuOpenChange={noop}
        onMenuOpenChangeComplete={noop}
        menuContent={
          <DropdownMenuContent align="end">
            <DropdownMenuItem data-testid={`${id}-menu-rename`}>{t("sessions.sidebar.session.menu.rename")}</DropdownMenuItem>
          </DropdownMenuContent>
        }
      />
    </div>
  );
}

function AdoptMenus() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const child of [...document.body.children]) {
        if (child !== fixture && child.querySelector('[role="menu"]')) fixture.append(child);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function SessionRowActionsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionRowActionsStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <Row state={state} />
          </div>
        ))}
        <AdoptMenus />
        <Tagger
          apply={(root) => {
            for (const { id } of sessionRowActionsStates) {
              const actions = root.querySelector(`[data-testid="${id}-row"]`)?.lastElementChild;
              if (!actions) continue;
              actions.setAttribute("data-testid", id);
              const byLabel = (label: string) => actions.querySelector(`button[aria-label="${label}"]`);
              (byLabel("Track as in work") ?? byLabel("Mark done"))?.setAttribute("data-testid", `${id}-work`);
              byLabel("Session menu")?.setAttribute("data-testid", `${id}-menu-button`);
            }
          }}
        />
      </div>
    </I18nProvider>
  );
}
