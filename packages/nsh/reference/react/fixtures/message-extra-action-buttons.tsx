import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef } from "react";

import { MessageExtraActionButtons } from "@/components/chat/message/body/MessageExtraActionButtons";
import { Icon } from "@/components/icon/Icon";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { messageExtraActionButtonsStates } from "../../../src/ui/message-extra-action-buttons.states";

type State = (typeof messageExtraActionButtonsStates)[number];

function ActionFrame({ id, actions, direction, width, open }: State) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trigger = frame.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
    if (!trigger) return;
    trigger.dataset.testid = id;

    const tagOverlays = () => {
      const menu = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
      if (menu) {
        menu.parentElement?.setAttribute("dir", direction);
        menu.querySelectorAll('[role="menuitem"]').forEach((item, index) => {
          const action = actions?.[index];
          if (action) item.setAttribute("data-testid", `${id}-action-${action.id}`);
        });
      }
      if (trigger.hasAttribute("data-popup-open") && trigger.getAttribute("aria-expanded") !== "true") {
        const hint = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
        if (hint) hint.dataset.testid = `${id}-tooltip`;
      }
    };
    const observer = new MutationObserver(tagOverlays);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-controls", "aria-expanded", "data-open", "data-popup-open"],
    });
    const initialPress = open ? requestAnimationFrame(() => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", {
        pointerType: "mouse", bubbles: true, buttons: 1, width: 1, height: 1, pressure: 0.5,
      }));
      trigger.dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true, detail: 1 }));
    }) : undefined;
    return () => {
      observer.disconnect();
      if (initialPress !== undefined) cancelAnimationFrame(initialPress);
    };
  }, [actions, direction, id, open]);

  return (
    <DirectionProvider direction={direction}>
      <div
        ref={frame}
        dir={direction}
        data-slot="dialog-content"
        data-testid={`${id}-frame`}
        style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", width, height: 32 }}
      >
        <MessageExtraActionButtons
          actions={actions?.map((action) => ({
            ...action,
            icon: action.icon ? <Icon name={action.icon} className="size-3.5" /> : null,
            onSelect: () => undefined,
          }))}
        />
      </div>
    </DirectionProvider>
  );
}

export function MessageExtraActionButtonsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div className="bg-background text-foreground" style={{
          display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16,
          width: 472, height: 400, padding: "48px 16px 0",
        }}>
          {messageExtraActionButtonsStates.map((state) => <ActionFrame key={state.id} {...state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
