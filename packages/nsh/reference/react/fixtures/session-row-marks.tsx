import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { DoneHintMark, FolderGoneMark, HubOwnedMark, PendingRequestBadges, PinnedMark, SessionActionSpinner, SessionGoalMark } from "@/components/session/sidebar/sessions/sessionRowMarks";
import { TooltipProvider } from "@/components/ui/tooltip";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";

import { folderMachineId, sessionRowMarksFrame as frame, sessionRowMarksStates } from "../../../src/ui/session-row-marks.states";
import type { SessionRowMarksState } from "../../../src/ui/session-row-marks.states";
import { Tag, Tagger } from "./tag";

function tagMarks(root: HTMLElement) {
  for (const state of sessionRowMarksStates) {
    if (state.mark === "spinner") continue;
    const row = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const triggers = row?.querySelectorAll('[data-slot="tooltip-trigger"]');
    const ids = state.mark === "pending" ? [
      ...(state.hasPermission ? [`${state.id}-permission`] : []),
      ...(state.hasForm ? [`${state.id}-form`] : []),
    ] : [state.id];
    ids.forEach((id, index) => triggers?.[index]?.setAttribute("data-testid", id));
  }
  const openTrigger = root.querySelector('[data-slot="tooltip-trigger"][data-popup-open][data-testid]');
  const openID = openTrigger?.getAttribute("data-testid");
  for (const popup of root.querySelectorAll('[data-slot="tooltip-content"]')) {
    if (openID && popup.hasAttribute("data-open")) popup.setAttribute("data-testid", `${openID}-tooltip`);
    else popup.removeAttribute("data-testid");
  }
}

function Folder({ state }: { state: Extract<SessionRowMarksState, { mark: "folder" }> }) {
  const i18n = useI18n();
  const mark = <FolderGoneMark directory={state.directory} />;
  return state.translated ? (
    <I18nContext.Provider value={{ ...i18n, locale: "ar", direction: "rtl", t: (key, params) => formatMessage(arabic, key, params) }}>
      {mark}
    </I18nContext.Provider>
  ) : mark;
}

function Marks({ state }: { state: SessionRowMarksState }) {
  const [opened, setOpened] = useState<"permission" | "form" | "row" | null>(null);
  const openRequest = (kind: "permission" | "form", target: HTMLElement) => {
    const { width, height } = target.getBoundingClientRect();
    if (target.dataset.pendingRequestBadge === kind && width === 12 && height === 12) setOpened(kind);
  };
  const mark = () => {
    switch (state.mark) {
      case "goal": return <SessionGoalMark goal={state.goal} />;
      case "pinned": return <PinnedMark />;
      case "folder": return <Folder state={state} />;
      case "hub": return <HubOwnedMark hub={state.hub} />;
      case "spinner": return <Tag id={state.id}><SessionActionSpinner aiRenaming={state.aiRenaming} /></Tag>;
      case "done": return <DoneHintMark className={state.className} />;
      case "pending": return (
        <PendingRequestBadges
          hasPermission={state.hasPermission}
          hasForm={state.hasForm}
          onOpen={state.actionable ? openRequest : undefined}
        />
      );
    }
  };
  return (
    <div
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      style={{ display: "flex", position: "relative", alignItems: "center", height: frame.height, width: state.width, gap: frame.gap }}
      onClick={state.mark === "pending" ? () => setOpened("row") : undefined}
    >
      {mark()}
      {opened && (
        <span
          data-testid={`${state.id}-opened-${opened}`}
          className="absolute inset-e-0 size-1 bg-status-success"
          style={{ top: (frame.height - 4) / 2 }}
        />
      )}
    </div>
  );
}

export function SessionRowMarksFixture() {
  useLayoutEffect(() => {
    const folders = useFolderPresenceStore.getState();
    const nodes = useNodesStore.getState().nodes;
    const missing = sessionRowMarksStates.flatMap((state) => state.mark === "folder" && state.presence === "missing" && state.directory ? [state.directory] : []);
    const knownMachine = sessionRowMarksStates.find((state) => state.mark === "folder" && state.machine);
    const name = knownMachine?.mark === "folder" ? knownMachine.machine : "";
    const marks = parseNodeMarks([{ id: folderMachineId, name, state: "complete", reach: "online", conflicts: 0, route: null, slots: null, projects: [] }]) ?? [];
    useFolderPresenceStore.setState({ missing: new Set(missing), checkedAt: new Map([["/present", 1]]) });
    useNodesStore.setState({ nodes: new Map(marks.map((mark) => [mark.id, mark])) });
    return () => {
      useFolderPresenceStore.setState(folders, true);
      useNodesStore.setState({ nodes });
    };
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagMarks} />
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: frame.rowGap, paddingInline: frame.paddingInline, paddingBlock: frame.paddingBlock }}>
              {sessionRowMarksStates.map((state) => <Marks key={state.id} state={state} />)}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
