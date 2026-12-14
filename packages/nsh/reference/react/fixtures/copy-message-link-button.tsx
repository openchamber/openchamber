import { useLayoutEffect, useState } from "react";

import { CopyMessageLinkButton } from "@/components/chat/message/body/CopyMessageLinkButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";

import {
  copyMessageLinkButtonLocale,
  copyMessageLinkButtonStates,
  type CopyMessageLinkButtonState,
} from "../../../src/ui/copy-message-link-button.states";
import { Tag } from "./tag";

function CopyLinkFrame({ id, width, direction }: CopyMessageLinkButtonState) {
  const [copies, setCopies] = useState(0);
  const [parentPresses, setParentPresses] = useState(0);
  const [parentPointerDowns, setParentPointerDowns] = useState(0);

  return (
    <div
      dir={direction}
      data-testid={`${id}-frame`}
      data-copies={copies}
      data-parent-presses={parentPresses}
      data-parent-pointer-downs={parentPointerDowns}
      style={{ display: "flex", width }}
      onClick={() => setParentPresses((count) => count + 1)}
      onPointerDown={() => setParentPointerDowns((count) => count + 1)}
    >
      <Tag id={id}>
        <CopyMessageLinkButton onCopyLink={() => setCopies((count) => count + 1)} />
      </Tag>
    </div>
  );
}

export function CopyMessageLinkButtonFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: copyMessageLinkButtonLocale, dictionary: dict });

    for (const { id } of copyMessageLinkButtonStates) {
      document.querySelector(`[data-testid="${id}"] svg`)?.setAttribute("data-testid", `${id}-icon`);
    }

    const tagTooltip = () => {
      const owner = document.querySelector('#fixture [data-slot="tooltip-trigger"][data-popup-open][data-testid]');
      const id = owner?.getAttribute("data-testid");
      if (id) {
        document.querySelector('[data-slot="tooltip-content"][data-open]')?.setAttribute("data-testid", `${id}-tooltip`);
      }
    };
    const observer = new MutationObserver(tagTooltip);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    tagTooltip();
    return () => {
      observer.disconnect();
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 48, padding: "56px 96px" }}>
          {copyMessageLinkButtonStates.map((state) => <CopyLinkFrame key={state.id} {...state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
