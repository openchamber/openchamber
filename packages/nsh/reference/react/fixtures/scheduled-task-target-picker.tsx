import { useLayoutEffect, useState } from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { ScheduledTaskTargetPicker } from "@/components/session/ScheduledTaskTargetPicker";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getPinnedSessionKey } from "@/lib/sessionPins";
import { useSessionPinnedStore } from "@/stores/useSessionPinnedStore";
import { useSessionOrderingStore } from "@/sync/session-ordering";

import {
  scheduledTaskTargetEligible,
  scheduledTaskTargetPickerStates,
  scheduledTaskTargetSessions,
} from "../../../src/ui/scheduled-task-target-picker.states";
import type { ScheduledTaskTargetPickerState } from "../../../src/ui/scheduled-task-target-picker.states";

const tag = (node: Element | null | undefined, id: string) => node?.setAttribute("data-testid", id);

function tagTriggers(fixture: HTMLElement) {
  for (const { id } of scheduledTaskTargetPickerStates) {
    const trigger = fixture.querySelector(`[data-testid="${id}-frame"] button`);
    tag(trigger, id);
    tag(trigger?.querySelector("span"), `${id}-label`);
  }
}

function tagPopup(fixture: HTMLElement) {
  const trigger = fixture.querySelector('button[aria-expanded="true"][data-testid]');
  const owner = trigger?.getAttribute("data-testid");
  if (!owner) return;
  const state = scheduledTaskTargetPickerStates.find(({ id }) => id === owner);
  if (!state) return;

  if (state.isMobile) {
    const dialog = fixture.querySelector('#mobile-overlay-root [role="dialog"]');
    dialog?.setAttribute("dir", state.direction);
    tag(dialog, `${owner}-dialog`);
    tag(dialog?.querySelector("button"), "panel-close");
    tag(dialog?.querySelector("input")?.parentElement?.parentElement, `${owner}-search`);
    tag(dialog?.querySelector(".py-8"), `${owner}-status`);
    tag(dialog?.querySelector(".py-3"), `${owner}-more`);
    for (const button of dialog?.querySelectorAll('button:not([aria-label])') ?? []) {
      const title = button.querySelector('span[dir="auto"]')?.textContent;
      const session = state.sessions.find((session) => session.title === title);
      if (session) tag(button, `${owner}-row-${session.id}`);
    }
    return;
  }

  const popupId = trigger?.getAttribute("aria-controls");
  const popup = (popupId ? document.getElementById(popupId) : null)
    ?? document.querySelector<HTMLElement>("[data-slot=dropdown-menu-content][data-open]");
  const root = popup?.querySelector<HTMLElement>("[cmdk-root]");
  if (!root) return;
  tag(root, `${owner}-command-root`);
  for (const item of Array.from(root.querySelectorAll<HTMLElement>("[cmdk-item]"))) {
    const value = item.getAttribute("data-value");
    if (!value) continue;
    tag(item, `${owner}-command-${value}`);
    const [title, subagent] = Array.from(item.querySelectorAll(":scope > span > span"));
    tag(title, `${owner}-row-${value}-title`);
    tag(subagent, `${owner}-row-${value}-subagent`);
    tag(item.querySelector(":scope > svg"), `${owner}-row-${value}-check`);
  }
  tag(root.querySelector("[cmdk-empty]"), `${owner}-command-empty`);
  tag(root.querySelector("[cmdk-list-sizer] > .py-2"), `${owner}-more`);
  let portal: HTMLElement = root;
  while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) portal = portal.parentElement;
  if (portal.parentElement === document.body && portal !== fixture) {
    const active = document.activeElement;
    portal.dir = state.direction;
    fixture.append(portal);
    if (active instanceof HTMLElement && portal.contains(active) && document.activeElement !== active) active.focus({ preventScroll: true });
  }
}

function Tags() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const run = () => {
      observer.disconnect();
      tagTriggers(fixture);
      tagPopup(fixture);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "data-open"] });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

function PickerFrame({ state }: { state: ScheduledTaskTargetPickerState }) {
  const [value, setValue] = useState(state.value);
  const [known] = useState(() => scheduledTaskTargetSessions(state));
  const [eligible] = useState(() => scheduledTaskTargetEligible(state, known));
  return (
    <DirectionProvider direction={state.direction}>
      <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
        <ScheduledTaskTargetPicker
          value={value}
          eligible={eligible}
          known={known}
          load={state.load}
          isMobile={state.isMobile}
          onSelect={setValue}
        />
      </div>
    </DirectionProvider>
  );
}

export function ScheduledTaskTargetPickerFixture() {
  const localized = new URLSearchParams(location.search).get("locale") === "ar";
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    let active = true;
    const pins = useSessionPinnedStore.getState().ids;
    const ranks = useSessionOrderingStore.getState().rankById;
    const { locale, dictionary } = useI18nStore.getState();
    const ids = new Set<string>();
    const rankById = new Map<string, number>();
    for (const state of scheduledTaskTargetPickerStates) {
      const pinned = state.pinnedId && scheduledTaskTargetSessions(state).find((session) => session.id === state.pinnedId);
      const key = pinned && getPinnedSessionKey(getRuntimeKey(), pinned.directory, pinned.id);
      if (key) ids.add(key);
      if (state.rankedId) rankById.set(state.rankedId, 1000);
    }
    useSessionPinnedStore.setState({ ids });
    useSessionOrderingStore.setState({ rankById });
    if (localized) {
      void import("@/lib/i18n/messages/ar").then(({ dict }) => {
        if (!active) return;
        useI18nStore.setState({ locale: "ar", dictionary: dict });
        setReady(true);
      });
    } else {
      setReady(true);
    }
    return () => {
      active = false;
      if (localized) useI18nStore.setState({ locale, dictionary });
      useSessionPinnedStore.setState({ ids: pins });
      useSessionOrderingStore.setState({ rankById: ranks });
    };
  }, [localized]);

  return (
    <I18nProvider>
      <Tags />
      <div id="mobile-overlay-root" style={{ display: "contents" }} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", direction: "ltr", gap: 12, padding: 16 }}>
        {ready ? scheduledTaskTargetPickerStates.map((state) => <PickerFrame key={state.id} state={state} />) : null}
      </div>
    </I18nProvider>
  );
}
