import { useLayoutEffect, useRef, useState } from "react";

import { SourceBoardChoicePicker } from "@/components/sourceBoard/SourceBoardChoicePicker";
import type { BoardChoice } from "@/components/sourceBoard/SourceBoardChoicePicker";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  choicePickerError,
  choicePickerGallery,
  choicePickerID,
  choicePickerRows,
  choicePickerSelection,
  choicePickerStrings,
  sourceBoardChoicePickerStates,
} from "../../../src/ui/source-board-choice-picker.states";
import type { FixtureChoice } from "../../../src/ui/source-board-choice-picker.states";

type State = typeof sourceBoardChoicePickerStates[number];

function choice(row: FixtureChoice): BoardChoice {
  return { ...row, content: <span data-choice={row.id} className="min-w-0 shrink truncate">{row.label}</span> };
}

function tag(element: Element | null | undefined, id: string) {
  if (element?.getAttribute("data-testid") !== id) element?.setAttribute("data-testid", id);
}

function PickerCase({ state, initiallyOpen, opened }: {
  state: State;
  initiallyOpen: boolean;
  opened: (state: State) => void;
}) {
  const { t } = useI18n();
  const selection = choicePickerSelection(state);
  const [selected, setSelected] = useState<readonly string[]>(selection.selected);
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const button = frame.current?.querySelector("button");
    tag(button, state.id);
    if (initiallyOpen) button?.click();
  }, [initiallyOpen, state.id]);

  return (
    <div ref={frame} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width ?? 320 }}>
      <SourceBoardChoicePicker
        {...choicePickerStrings(state, t)}
        busy={state.busy === true}
        disabled={state.disabled}
        sheet={state.sheet}
        single={state.single}
        selected={selected}
        selectedChoices={selection.selectedChoices.map(choice)}
        loadChoices={() => {
          opened(state);
          if (state.status === "loading") return new Promise(() => {});
          if (state.status === "error") return Promise.reject(new Error(choicePickerError));
          if (state.concurrentSelection) setSelected(["archived", "build", "external"]);
          return Promise.resolve(choicePickerRows(state).map(choice));
        }}
        onCommit={setSelected}
      />
    </div>
  );
}

function Cases() {
  const { t } = useI18n();
  const params = new URLSearchParams(location.search);
  const only = sourceBoardChoicePickerStates.find(state => state.id === (params.get("state") ?? location.hash.slice(1)));
  const ready = sourceBoardChoicePickerStates.find(state => state.id === choicePickerID("ready"));
  const active = useRef<State | null>(null);
  const tooltipOwner = useRef<string | null>(null);

  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const apply = () => {
      const popup = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1);
      const state = active.current;
      if (popup && state && !popup.hasAttribute("data-testid")) {
        tag(popup, `${state.id}-${state.sheet ? "sheet" : "popup"}`);
        if (state.direction) popup.dir = state.direction;
      }
      if (popup && state && popup.getAttribute("data-testid")?.startsWith(`${state.id}-`)) {
        const search = popup.querySelector("input");
        tag(state.sheet ? search?.closest(".border-b") : search, `${state.id}-search`);
        tag(popup.querySelector('[role="listbox"]'), `${state.id}-list`);
        tag(popup.querySelector('[role="alert"]'), `${state.id}-error`);
        for (const status of popup.querySelectorAll('[role="status"]')) {
          tag(status, `${state.id}-${status.querySelector("svg") ? "loading" : "empty"}`);
        }
        for (const row of popup.querySelectorAll<HTMLElement>("[data-choice]")) {
          const choice = row.closest('[role="option"], button');
          const id = `${state.id}-row-${row.dataset.choice}`;
          tag(choice, id);
          if (!state.sheet) tag(choice?.firstElementChild?.querySelector("svg"), `${id}-check`);
        }
        if (state.sheet) tag(popup.querySelector("button"), "panel-close");
      }
      const tooltip = document.querySelector('[role="tooltip"]');
      if (tooltip && tooltipOwner.current) tag(tooltip, `${tooltipOwner.current}-tooltip`);
      for (const portal of document.body.children) {
        if (portal !== fixture && portal.querySelector("[data-testid]")) fixture.append(portal);
      }
    };
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
    apply();
    return () => observer.disconnect();
  }, []);

  const opened = (state: State) => { active.current = state; };
  return (
    <div
      style={{ display: "flex", alignItems: "flex-start", gap: 32, padding: "40px 16px 16px" }}
      onPointerOver={event => {
        if (!(event.target instanceof Element)) return;
        const frame = event.target.closest<HTMLElement>('[data-testid$="-frame"]');
        tooltipOwner.current = frame?.dataset.testid?.slice(0, -6) ?? null;
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
        {only
          ? <PickerCase key={only.id} state={only} initiallyOpen={only.open === true} opened={opened} />
          : choicePickerGallery.filter(state => state !== ready).map(state => <PickerCase key={state.id} state={state} initiallyOpen={false} opened={opened} />)}
        <button type="button" data-testid={choicePickerID("outside")} className={`${only ? "mt-80 " : ""}h-6 typography-ui-label`}>{t("dialog.common.actions.close")}</button>
      </div>
      {!only && ready ? <PickerCase state={ready} initiallyOpen opened={opened} /> : null}
    </div>
  );
}

export function SourceBoardChoicePickerFixture() {
  return <I18nProvider><Cases /></I18nProvider>;
}
