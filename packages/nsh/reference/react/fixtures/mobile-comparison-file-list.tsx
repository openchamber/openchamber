import * as React from "react";

import { MobileComparisonFileList } from "@/apps/MobileComparisonFileList";
import { I18nProvider } from "@/lib/i18n";

import { mobileComparisonFileListStates } from "../../../src/ui/mobile-comparison-file-list.states";
import { tagTextsWithoutRoom } from "./tag";

const noop = () => undefined;

function tag(root: HTMLElement) {
  for (const state of mobileComparisonFileListStates) {
    const list = root.querySelector(`[data-testid="${state.id}-frame"] ul`);
    if (!list) continue;
    list.setAttribute("data-testid", state.id);
    Array.from(list.querySelectorAll(":scope > li > button")).forEach((button, index) => {
      const file = state.files[index];
      if (file) button.setAttribute("data-testid", `${state.id}-row-${file.path}`);
    });
  }
  tagTextsWithoutRoom(root);
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function MobileComparisonFileListFixture() {
  return (
    <I18nProvider>
      <Tagger />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
        {mobileComparisonFileListStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
            <MobileComparisonFileList files={state.files} onSelect={noop} memoryKey={null} memoryReady />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
