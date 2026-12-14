import * as React from "react";

import { WebSearchResults } from "@/components/chat/message/parts/WebSearchResults";
import { I18nProvider } from "@/lib/i18n";
import type { WebSearchSnapshot } from "@/stores/useWebSearchStore";
import { useWebSearchStore } from "@/stores/useWebSearchStore";

import { NAMED_PROVIDER, webSearchResultsStates } from "../../../src/ui/web-search-results.states";
import { Tagger } from "./tag";

const seed = () => {
  const snapshot: WebSearchSnapshot = JSON.parse(JSON.stringify({
    scope: "global", directory: null, providers: [NAMED_PROVIDER], selection: { kind: "auto" }, access: null, connectable: [], projectOverride: null,
  }));
  useWebSearchStore.setState({ state: { kind: "ready", snapshot } });
};

const tag = (fixture: HTMLElement) => {
  for (const { id } of webSearchResultsStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!root) continue;
    root.setAttribute("data-testid", id);
    const [list, provider] = [...root.children];
    if (list?.tagName === "UL") {
      [...list.children].forEach((item, index) => {
        const link = item.querySelector("a");
        const testID = `${id}-result-${index}`;
        link?.setAttribute("data-testid", testID);
        link?.querySelector(":scope > span:first-child > *")?.setAttribute("data-testid", `${testID}-icon`);
        const texts = link?.querySelector(":scope > span.min-w-0.flex-1");
        texts?.children[0]?.setAttribute("data-testid", `${testID}-title`);
        const meta = texts?.children[1];
        meta?.children[0]?.setAttribute("data-testid", `${testID}-host`);
        meta?.children[1]?.setAttribute("data-testid", `${testID}-published`);
        texts?.children[2]?.setAttribute("data-testid", `${testID}-snippet`);
      });
    } else {
      list?.setAttribute("data-testid", `${id}-empty`);
    }
    provider?.setAttribute("data-testid", `${id}-provider`);
  }
};

export function WebSearchResultsFixture() {
  React.useState(seed);
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {webSearchResultsStates.map(({ id, width, direction, output, providerId }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <WebSearchResults output={output} providerId={providerId} />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
