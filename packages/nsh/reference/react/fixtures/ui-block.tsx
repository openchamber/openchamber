import { useState } from "react";
import type * as React from "react";
import { OpenCode } from "@opencode/client";

import { UiBlock } from "@/components/chat/uiBlocks/UiBlock";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { I18nProvider } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";
import { SyncProvider } from "@/sync/sync-context";

import { uiBlockStates } from "../../../src/ui/ui-block.states";
import type { UiBlockState } from "../../../src/ui/ui-block.states";
import { Tag, Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://ui-block.test", fetch: () => new Promise<Response>(() => {}) });

// SAFETY: UiBlock reads only `currentTheme` from the theme system, as its own test supplies it.
const themeSystem = { currentTheme: getDefaultTheme(false) } as React.ContextType<typeof ThemeSystemContext>;

type Host = React.ComponentProps<typeof UiBlock>["host"];

const hostOf = (state: UiBlockState): Host => {
  if (state.host === "page") return { kind: "page", answered: null, submit: () => Promise.resolve() };
  if (state.host === "reply") return { kind: "reply", answered: null, submit: () => Promise.resolve() };
  return undefined;
};

function State({ state }: { state: UiBlockState }) {
  const [host] = useState(() => hostOf(state));
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <Tag id={state.id}>
        <UiBlock source={state.source} complete host={host} />
      </Tag>
    </div>
  );
}

const tagParts = (root: HTMLElement) => {
  for (const { id } of uiBlockStates) {
    for (const button of root.querySelectorAll(`[data-testid="${id}-frame"] button`)) {
      const label = button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "";
      if (label === "Source") button.setAttribute("data-testid", `${id}-source`);
      else if (label) button.setAttribute("data-testid", `${id}-button-${label}`);
    }
  }
};

export function UiBlockFixture() {
  return (
    <SyncProvider sdk={sdk} directory="/repo">
      <I18nProvider>
        <TooltipProvider>
          <ThemeSystemContext.Provider value={themeSystem}>
            <Tagger apply={tagParts} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {uiBlockStates.map((state) => (
                <State key={state.id} state={state} />
              ))}
            </div>
          </ThemeSystemContext.Provider>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
