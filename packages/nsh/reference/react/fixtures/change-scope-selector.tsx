import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ChangeScopeSelector } from "@/components/views/ChangeScopeSelector";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { changeScopeFixtureStates } from "../../../src/ui/change-scope-selector.states";
import { PortalsInFixture } from "./portals";

type Frame = ReturnType<typeof changeScopeFixtureStates>[number];

function fixtureState() {
  return new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
}

function rowValues(state: Frame, historical: boolean) {
  return [
    ...(historical ? ["historical-turn"] : []),
    "turn",
    "working",
    ...(!state.props.hideStagedOption ? ["staged"] : []),
    ...(state.props.showCommitOption ? ["commit"] : []),
    ...(state.props.showBranchOption ? ["branch"] : []),
    ...(state.props.showCommitOption ? ["pr"] : []),
  ];
}

function ScopeFrame({ state }: { state: Frame }) {
  const frame = useRef<HTMLDivElement>(null);
  const [scope, setScope] = useState(state.props.scope);
  const [historicalTurn, setHistoricalTurn] = useState(state.props.historicalTurn);
  const historical = scope === "turn" && Boolean(historicalTurn);
  const startedOpen = useRef(false);

  useLayoutEffect(() => {
    const button = frame.current?.querySelector("button");
    if (!button) return;
    button.dataset.testid = state.id;
    const tagRows = () => {
      if (button.getAttribute("aria-expanded") !== "true") return;
      const menuId = button.getAttribute("aria-controls");
      const menu = menuId ? document.getElementById(menuId) : null;
      const values = rowValues(state, historical);
      menu?.querySelectorAll('[role="menuitemradio"]').forEach((row, index) => {
        const id = `${state.id}-${values[index]}`;
        row.setAttribute("data-testid", id);
        const content = row.lastElementChild;
        content?.firstElementChild?.setAttribute("data-testid", `${id}-label`);
        content?.lastElementChild?.setAttribute("data-testid", `${id}-count`);
      });
    };
    const observer = new MutationObserver(tagRows);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "aria-controls"] });
    tagRows();
    if (state.open && !startedOpen.current) {
      startedOpen.current = true;
      button.click();
    }
    return () => observer.disconnect();
  }, [state, historical]);

  return (
    <DirectionProvider direction={state.direction}>
      <div
        ref={frame}
        dir={state.direction}
        data-git-header-scope-short={state.compact ? "" : undefined}
        data-testid={`${state.id}-frame`}
        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: state.width }}
      >
        <ChangeScopeSelector
          {...state.props}
          scope={scope}
          historicalTurn={historicalTurn}
          onScopeChange={state.readOnly ? undefined : (next) => {
            setScope(next);
            setHistoricalTurn(null);
          }}
        />
      </div>
    </DirectionProvider>
  );
}

export function ChangeScopeSelectorFixture() {
  const [stateId, setStateId] = useState(fixtureState);
  const states = changeScopeFixtureStates(stateId);
  const targetLocale = states.length === 1 && states[0].translated ? "ar" : "en";
  const locale = useI18nStore((state) => state.locale);
  const tooltipAnchor = useRef<string | undefined>(undefined);

  useEffect(() => {
    const selectState = () => setStateId(fixtureState());
    window.addEventListener("hashchange", selectState);
    return () => window.removeEventListener("hashchange", selectState);
  }, []);

  useEffect(() => {
    void useI18nStore.getState().setLocale(targetLocale);
  }, [targetLocale]);

  useLayoutEffect(() => {
    const observer = new MutationObserver(() => {
      const tooltip = document.querySelector('[data-slot="tooltip-content"]:not([data-testid])');
      if (tooltipAnchor.current) tooltip?.setAttribute("data-testid", `${tooltipAnchor.current}-tooltip`);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const rememberAnchor = (target: EventTarget) => {
    if (!(target instanceof Element)) return;
    tooltipAnchor.current = target.closest<HTMLButtonElement>("button[data-testid]")?.dataset.testid;
  };
  return (
    <I18nProvider>
      <div
        dir="ltr"
        className="self-start flex min-w-[352px] min-h-[300px] flex-col items-start gap-1.5 bg-background p-4 text-foreground antialiased"
        onFocusCapture={(event) => rememberAnchor(event.target)}
        onMouseOver={(event) => rememberAnchor(event.target)}
      >
        {locale === targetLocale ? states.map((state) => <ScopeFrame key={state.id} state={state} />) : null}
        <PortalsInFixture />
        <button type="button" tabIndex={-1} data-testid="change-scope-selector-outside" className="h-4 w-8" />
      </div>
    </I18nProvider>
  );
}
