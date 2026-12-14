import { useLayoutEffect } from "react";

import { FileTreeDropIndicator } from "@/components/layout/sidebarFilesTree/FileTreeDropIndicator";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";

import { fileTreeDropIndicatorFixtureLocale, fileTreeDropIndicatorStates } from "../../../src/ui/file-tree-drop-indicator.states";
import { Tagger } from "./tag";

function tagIndicators(root: HTMLElement) {
  for (const { id } of fileTreeDropIndicatorStates) {
    const indicator = root.querySelector(`[data-testid="${id}-frame"] > div`);
    indicator?.setAttribute("data-testid", id);
    const icon = indicator?.querySelector("svg");
    const href = icon?.querySelector("use")?.getAttribute("href");
    if (href) icon?.setAttribute("data-testid", `${id}-${href.slice("#oc-".length)}`);
  }
}

export function FileTreeDropIndicatorFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: fileTreeDropIndicatorFixtureLocale, dictionary: dict });
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tagIndicators} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {fileTreeDropIndicatorStates.map(({ id, width, height, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ position: "relative", width, height }}>
            <FileTreeDropIndicator {...props} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
