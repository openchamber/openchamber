import { useLayoutEffect, useState } from "react";

import { closeMachineWorkDialog, useMachineWorkDialogs } from "@/components/machine-work/machineWorkDialogState";
import { SessionMachineMoveItems } from "@/components/session/sidebar/sessions/SessionMachineMoveItems";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatMessage } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { dict as en } from "@/lib/i18n/messages/en";
import { I18nContext } from "@/lib/i18n/react-context";
import { LOCALES, LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";
import { useNodesStore } from "@/lib/locations/nodes-store";
import type { NodeMark } from "@/lib/locations/nodes-store";

import {
  machineMoveEmptyStates, machineMoveFixtureID, machineMoveFixtureMarks,
  machineMoveFixtureViewport, sessionMachineMoveItemsStates,
} from "../../../src/ui/session-machine-move-items.states";
import { Tagger } from "./tag";

const id = (part: string) => `${machineMoveFixtureID}-${part}`;
const marks = new Map(machineMoveFixtureMarks.map(({ hubProjects, ...mark }): [string, NodeMark] => [
  mark.id,
  {
    ...mark, serverId: null, conflicts: 0, route: null, slots: null, state: "complete",
    projects: hubProjects.length ? [{
      directory: "/checkout", path: "/checkout", name: "OpenChamber", identity: null,
      hubProjectDirectory: null, hubProjectDirectories: [...hubProjects], worktrees: [], chosenWorktrees: [],
    }] : [],
  },
]).reverse());

const control = "flex h-7 flex-row items-center px-2 typography-ui-label";
function tag(root: HTMLElement) {
  const machines = [...useNodesStore.getState().nodes.values()].sort((left, right) => left.name.localeCompare(right.name));
  for (const state of [...sessionMachineMoveItemsStates, ...machineMoveEmptyStates]) {
    const group = root.querySelector(`[data-testid="${state.id}-frame"] > [role="group"]`);
    if (!group) continue;
    group.setAttribute("data-testid", state.id);
    group.firstElementChild?.setAttribute("data-testid", `${state.id}-heading`);
    const targets = machines.filter((machine) => machine.id !== state.props.source).map((machine) => machine.id);
    if (state.props.source) targets.unshift("local");
    group.querySelectorAll('[role="menuitem"]').forEach((row, index) => {
      const rowId = `${state.id}-${targets[index]}`;
      row.setAttribute("data-testid", rowId);
      row.querySelector(":scope > span:nth-of-type(2)")?.setAttribute("data-testid", `${rowId}-status`);
    });
  }
}

export function SessionMachineMoveItemsFixture() {
  const [empty, setEmpty] = useState(false);
  const [locale, setLocale] = useState<"en" | "ar">("en");
  const [open, setOpen] = useState(true);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const ready = useNodesStore((state) => state.loaded);
  const request = useMachineWorkDialogs((state) => state.open);
  const t: NonNullable<React.ContextType<typeof I18nContext>>["t"] = (key, params) => formatMessage(locale === "ar" ? ar : en, key, params);

  useLayoutEffect(() => {
    const previous = useNodesStore.getState();
    useNodesStore.setState({ nodes: marks, loaded: true });
    closeMachineWorkDialog();
    return () => {
      useNodesStore.setState({ nodes: previous.nodes, loaded: previous.loaded });
      closeMachineWorkDialog();
    };
  }, []);

  return (
    <I18nContext.Provider value={{
      locale, direction: locale === "ar" ? "rtl" : "ltr", t, locales: LOCALES,
      label: (language) => t(LOCALE_LABEL_KEYS[language]), setLocale: (next) => setLocale(next === "ar" ? "ar" : "en"),
    }}>
      <Tagger apply={tag} />
      <div data-slot="dialog-content" className="flex flex-col items-start bg-background p-4 text-foreground" style={machineMoveFixtureViewport}>
        <button type="button" data-testid={id("clear-machines")} className={control} onClick={() => {
          useNodesStore.setState({ nodes: new Map() });
          setEmpty(true);
        }}>
          {t("machineWork.picker.none")}
        </button>
        <button type="button" data-testid={id(locale === "ar" ? "translated" : "translate")} className={control} onClick={() => setLocale("ar")}>
          {t("common.language.arabic")}
        </button>
        <DropdownMenu open={open && anchor !== null && ready} onOpenChange={setOpen} modal={false}>
          <DropdownMenuTrigger ref={setAnchor} data-testid={id("trigger")} className={control}>
            {t("sessions.sidebar.session.menu.moveTo")}
          </DropdownMenuTrigger>
          {anchor && ready ? (
            <DropdownMenuContent anchor={anchor} side="bottom" align="start" className="w-[328px]">
              {(empty ? machineMoveEmptyStates : sessionMachineMoveItemsStates).map((state) => (
                <div key={state.id} data-testid={`${state.id}-frame`} dir={state.direction} style={{ display: "flex", flexDirection: "column", width: state.width }}>
                  <SessionMachineMoveItems
                    Item={DropdownMenuItem}
                    directory={state.props.directory}
                    source={state.props.source}
                    projectLabel={state.props.projectLabel}
                    sessionId={state.props.sessionId}
                    title={state.props.title}
                  />
                </div>
              ))}
            </DropdownMenuContent>
          ) : null}
        </DropdownMenu>
        {request ? (
          <div data-testid={id(request.kind)} className={control}>
            {request.kind === "move-session" ? t("machineWork.move.title") : t("machineWork.send.title", { project: request.label })}
          </div>
        ) : null}
      </div>
    </I18nContext.Provider>
  );
}
