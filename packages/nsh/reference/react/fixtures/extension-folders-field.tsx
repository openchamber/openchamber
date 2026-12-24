import { useCallback, useLayoutEffect, useState } from "react";

import { ExtensionFoldersSection, ExtensionInstallFolders } from "@/components/sections/extensions/ExtensionFoldersField";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useDirectoryStore } from "@/stores/useDirectoryStore";

import {
  EXTENSION_FOLDERS_HOME,
  extensionFoldersFieldStates,
  extensionFoldersGuest,
} from "../../../src/ui/extension-folders-field.states";
import { Tag, Tagger } from "./tag";

const noop = () => {};

export function ExtensionFoldersFieldFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useDirectoryStore.setState({ homeDirectory: EXTENSION_FOLDERS_HOME, synchronizeHomeDirectory: noop });
    setReady(true);
  }, []);

  const apply = useCallback((root: HTMLElement) => {
    for (const { id } of extensionFoldersFieldStates) {
      const field = [...root.querySelectorAll(`[data-testid="${id}-frame"] .space-y-2`)].at(-1);
      if (!field) continue;
      field.setAttribute("data-testid", `${id}-field`);
      field.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-field-everywhere`);
      field.querySelectorAll("li").forEach((row, index) => {
        row.setAttribute("data-testid", `${id}-field-folder-${index}`);
        row.querySelector("span")?.setAttribute("data-testid", `${id}-field-folder-${index}-path`);
        row.querySelector("button")?.setAttribute("data-testid", `${id}-field-folder-${index}-remove`);
      });
      field.querySelector("input")?.setAttribute("data-testid", `${id}-field-input`);
      const buttons = field.lastElementChild?.querySelectorAll(":scope > button");
      buttons?.[buttons.length - 1]?.setAttribute("data-testid", `${id}-field-add`);
    }
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {extensionFoldersFieldStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                {state.kind === "section" ? (
                  <ExtensionFoldersSection guest={extensionFoldersGuest(state.id, state.folders)} busy={state.busy} />
                ) : (
                  <ExtensionInstallFolders folders={state.folders} draft={state.draft} onDraftChange={noop} onChange={noop} />
                )}
              </Tag>
            </div>
          ))}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}
