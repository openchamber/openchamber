import { ArchiveArtifact } from "@/components/views/files/previews/ArchiveArtifact";
import { I18nProvider } from "@/lib/i18n";

import { zipSync } from "fflate";

import { archiveArtifactStates, archiveFileBytes } from "../../../src/ui/archive-artifact.states";
import type { ArchiveArtifactState } from "../../../src/ui/archive-artifact.states";
import { Tagger } from "./tag";

const loaderOf = (state: ArchiveArtifactState) => async () => {
  if (state.load === "loading") return new Promise<Uint8Array<ArrayBuffer>>(() => undefined);
  if (state.load === "failed") throw new Error("unreadable");
  return new Uint8Array(zipSync(Object.fromEntries(state.files.map((file) => [file.name, archiveFileBytes(file)]))));
};

const loaders = new Map(archiveArtifactStates.map((state) => [state.id, loaderOf(state)]));

const tagArtifacts = (root: HTMLElement) => {
  for (const state of archiveArtifactStates) {
    const view = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!view) continue;
    view.setAttribute("data-testid", state.id);
    const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${state.id}-${part}`);
    view.querySelectorAll("ul > li > button").forEach((button, index) => tag(button, `entry-${index}`));
    tag(view.querySelector("pre"), "text");
    tag(view.querySelector('button[aria-label="Back to the file list"]'), "back");
  }
};

export function ArchiveArtifactFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagArtifacts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {archiveArtifactStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
            <ArchiveArtifact {...state.props} loadBytes={loaders.get(state.id) ?? loaderOf(state)} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
