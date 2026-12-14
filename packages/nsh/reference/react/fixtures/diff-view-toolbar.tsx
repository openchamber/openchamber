import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef, useState } from "react";

import { Icon } from "@/components/icon/Icon";
import { ContextPanelHeaderSlotProvider } from "@/components/layout/contextPanelHeaderSlot";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DiffViewToolbar } from "@/components/views/diffView/DiffViewToolbar";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { I18nContext } from "@/lib/i18n/react-context";

import {
  diffToolbarProps,
  diffToolbarRows,
  diffViewToolbarLocale,
  diffViewToolbarPath,
  diffViewToolbarReviewKey,
} from "../../../src/ui/diff-view-toolbar.states";

const itemLabels = new Map([
  [dict["walkthrough.action.open"], "walkthrough"],
  [dict["diffView.actions.wrapLines"], "wrap"],
  [dict["diffView.actions.hideWhitespace"], "whitespace"],
  [dict["diffView.layout.sideBySide"], "layout"],
]);

type State = ReturnType<typeof diffToolbarRows>[number][number];

function tagPopup(popup: HTMLElement, id: string, direction: "ltr" | "rtl") {
  popup.dataset.testid = id;
  popup.parentElement?.setAttribute("dir", direction);
}

function ToolbarFrame({ state, open }: { state: State; open: boolean }) {
  const { id, width, direction, child, fit, inPanelHeader, reviewDisabled } = state;
  const frame = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const opened = useRef(false);
  useLayoutEffect(() => {
    const tag = () => {
      const row = frame.current?.querySelector(".diff-toolbar__more")?.parentElement ?? frame.current?.firstElementChild;
      if (!row) return;
      row.setAttribute("data-testid", id);
      const trigger = row.querySelector<HTMLButtonElement>('[data-slot="dropdown-menu-trigger"]');
      if (!trigger) return;
      trigger.dataset.testid = `${id}-trigger`;
      if (open && !opened.current) {
        opened.current = true;
        trigger.click();
      }

      const menuID = trigger.getAttribute("aria-controls");
      const menu = menuID && document.getElementById(menuID);
      if (menu && trigger.getAttribute("aria-expanded") === "true") {
        tagPopup(menu, `${id}-menu`, direction ?? "ltr");
        for (const item of menu.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
          const part = itemLabels.get(item.textContent ?? "");
          if (!part) continue;
          item.dataset.testid = `${id}-${part}`;
          item.querySelector('svg use[href="#oc-check"]')?.parentElement?.setAttribute("data-testid", `${id}-${part}-check`);
        }
      }

      if (trigger.parentElement?.hasAttribute("data-popup-open")) {
        const tooltip = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
        if (tooltip) tagPopup(tooltip, `${id}-tooltip`, direction ?? "ltr");
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-expanded", "aria-controls", "data-popup-open", "data-open"],
    });
    tag();
    return () => observer.disconnect();
  }, [direction, id, open, slot]);

  const props = diffToolbarProps(state);
  const toolbar = (
    <DiffViewToolbar
      {...props}
      setDiffWrapLines={() => undefined}
      setDiffHideWhitespace={() => undefined}
      handleHeaderLayoutChange={() => undefined}
      openWalkthrough={() => undefined}
    >
      {child === "fit-example" ? (
        <span
          data-testid={`${id}-path`}
          className="w-[150px] shrink-0 typography-ui-label"
          style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {diffViewToolbarPath}
        </span>
      ) : null}
      {child ? (
        <Button
          data-testid={`${id}-review`}
          variant="outline"
          size="sm"
          className="diff-toolbar__review-button shrink-0 gap-1.5 px-2"
          aria-label={dict[diffViewToolbarReviewKey]}
          disabled={reviewDisabled}
        >
          <Icon name="check" className="size-4" />
          <span className="diff-toolbar__review-label typography-ui-label">{dict[diffViewToolbarReviewKey]}</span>
        </Button>
      ) : null}
      {props.showWalkthroughButton && child === "fit-example" ? (
        <Button
          data-testid={fit === "walkthrough-in-menu" ? undefined : `${id}-walkthrough-inline`}
          variant="outline"
          size="sm"
          className="diff-toolbar__walkthrough-button shrink-0 gap-1.5 px-2"
          aria-label={dict["walkthrough.action.open"]}
        >
          <Icon name="route" className="size-4" />
          <span className="diff-toolbar__walkthrough-label typography-ui-label">{dict["walkthrough.action.open"]}</span>
        </Button>
      ) : null}
    </DiffViewToolbar>
  );

  return (
    <div style={{ width: 408, height: 172 }}>
      <div ref={frame} data-testid={`${id}-frame`} dir={direction ?? "ltr"} style={{ width }}>
        <DirectionProvider direction={direction ?? "ltr"}>
          {inPanelHeader ? (
            <>
              <div ref={setSlot} className="flex" />
              {slot ? <ContextPanelHeaderSlotProvider value={slot}>{toolbar}</ContextPanelHeaderSlotProvider> : null}
            </>
          ) : toolbar}
        </DirectionProvider>
      </div>
    </div>
  );
}

function ToolbarStates() {
  const i18n = useI18n();
  const params = new URLSearchParams(location.search);
  const stateID = params.get("state") ?? undefined;
  const rows = diffToolbarRows(stateID);
  return (
    <I18nContext.Provider value={{ ...i18n, locale: diffViewToolbarLocale, t: (key, values) => formatMessage(dict, key, values) }}>
      <TooltipProvider delayDuration={300}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {rows.map((row) => (
            <div key={row[0].id} style={{ display: "flex", gap: 12 }}>
              {row.map((state) => <ToolbarFrame key={state.id} state={state} open={stateID === state.id && params.get("popup") === "menu"} />)}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nContext.Provider>
  );
}

export function DiffViewToolbarFixture() {
  return <I18nProvider><ToolbarStates /></I18nProvider>;
}
