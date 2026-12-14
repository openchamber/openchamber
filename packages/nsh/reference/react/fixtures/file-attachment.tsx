import { useState } from "react";

import { ActiveEditorFileSuggestion, MessageFilesDisplay } from "@/components/chat/FileAttachment";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { I18nProvider } from "@/lib/i18n";
import { useInputStore } from "@/sync/input-store";
import { createWebAPIs } from "../../../../web/src/api";

import { fileAttachmentEditor, fileAttachmentStates } from "../../../src/ui/file-attachment.states";
import { Tagger } from "./tag";

let seeded = false;

function seed() {
  if (seeded) return;
  seeded = true;
  useInputStore.setState({ activeEditorFile: fileAttachmentEditor, attachedFiles: [] });
}

function tagParts(fixture: HTMLElement) {
  for (const state of fileAttachmentStates) {
    const frame = fixture.querySelector<HTMLElement>(`[data-testid="${state.id}-frame"]`);
    const root = frame?.firstElementChild;
    if (!root) continue;
    root.setAttribute("data-testid", state.id);
    if (state.kind === "editor") {
      const chip = root.firstElementChild;
      chip?.setAttribute("data-testid", `${state.id}-selection`);
      chip?.querySelector("button")?.setAttribute("data-testid", `${state.id}-pin`);
      chip?.querySelector(":scope > span")?.setAttribute("data-testid", `${state.id}-selection-label`);
      continue;
    }
    if (state.compact) {
      Array.from(root.querySelectorAll<HTMLElement>("button")).forEach((tile, index) => {
        tile.setAttribute("data-testid", `${state.id}-tile-${index}`);
        const [name, meta] = Array.from(tile.querySelectorAll<HTMLElement>(":scope > span"));
        name?.setAttribute("data-testid", `${state.id}-tile-${index}-name`);
        meta?.querySelector(":scope > span")?.setAttribute("data-testid", `${state.id}-tile-${index}-kind`);
      });
      continue;
    }
    Array.from(root.children).forEach((tile, index) => {
      tile.setAttribute("data-testid", `${state.id}-file-${index}`);
      if (tile.tagName === "BUTTON") tile.querySelector("p")?.setAttribute("data-testid", `${state.id}-file-${index}-name`);
    });
  }
}

export function FileAttachmentFixture() {
  seed();
  const [apis] = useState(() => {
    const web = createWebAPIs();
    return { ...web, runtime: { ...web.runtime, isVSCode: true } };
  });
  return (
    <I18nProvider>
      <RuntimeAPIProvider apis={apis}>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {fileAttachmentStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              {state.kind === "editor" ? (
                <ActiveEditorFileSuggestion />
              ) : (
                <MessageFilesDisplay files={state.files.map((entry) => entry.file)} compact={state.compact} onShowPopup={() => undefined} />
              )}
            </div>
          ))}
        </div>
      </RuntimeAPIProvider>
    </I18nProvider>
  );
}
