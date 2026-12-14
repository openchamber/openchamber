import { useRef } from "react";

import { MobileSessionSwitcher } from "@/apps/MobileSessionSwitcher";
import { I18nProvider } from "@/lib/i18n";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  SWITCHER_ID,
  SWITCHER_RUNNING_SESSION,
  switcherProject,
  switcherSessions,
  switcherVariantOf,
} from "../../../src/ui/mobile-session-switcher.states";
import { Tagger } from "./tag";

let seeded = false;

const variant = () => switcherVariantOf(new URLSearchParams(location.search).get("variant"));

function seed() {
  if (seeded) return;
  seeded = true;
  const sessions = variant() === "empty" ? [] : switcherSessions;
  useProjectsStore.setState({ projects: [{ id: switcherProject.id, path: switcherProject.path, label: switcherProject.label }] });
  if (variant() === "running") useGlobalSessionStatusStore.setState({ activeSessionIds: new Set([SWITCHER_RUNNING_SESSION]) });
  useGlobalSessionsStore.setState({
    activeSessions: sessions,
    entityById: new Map(sessions.map((session) => [session.id, session])),
    hasLoaded: true,
    status: "ready",
  });
  useSessionUIStore.setState({ currentSessionId: "ses_1" });
}

function tagParts(fixture: HTMLElement) {
  const root = fixture.querySelector<HTMLElement>('[role="dialog"]')?.parentElement;
  if (!root) return;
  root.setAttribute("data-testid", SWITCHER_ID);
  root.firstElementChild?.setAttribute("data-testid", `${SWITCHER_ID}-panel`);
  Array.from(root.querySelectorAll<HTMLElement>("button")).forEach((row, index) => {
    const rowID = `${SWITCHER_ID}-row-${index}`;
    row.setAttribute("data-testid", rowID);
    const texts = row.firstElementChild?.children;
    texts?.[0]?.setAttribute("data-testid", `${rowID}-title`);
    texts?.[1]?.setAttribute("data-testid", `${rowID}-meta`);
    row.querySelector(":scope > span.tabular-nums")?.setAttribute("data-testid", `${rowID}-time`);
  });
  root.querySelector("p")?.setAttribute("data-testid", `${SWITCHER_ID}-empty`);
}

export function MobileSessionSwitcherFixture() {
  seed();
  const anchorRef = useRef<HTMLElement>(null);
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ position: "relative", width: 390, height: 700, transform: "translateZ(0)" }}>
        {variant() === "tablet" ? <span ref={anchorRef} style={{ position: "absolute", left: 0, top: 0, width: 1, height: 1 }} /> : null}
        <MobileSessionSwitcher open onClose={() => undefined} anchorRef={anchorRef} />
      </div>
    </I18nProvider>
  );
}
