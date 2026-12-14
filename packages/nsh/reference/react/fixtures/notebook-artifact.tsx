import { NotebookArtifact } from "@/components/views/files/previews/NotebookArtifact";
import { I18nProvider } from "@/lib/i18n";

import { notebookArtifactStates } from "../../../src/ui/notebook-artifact.states";
import { Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  for (const { id } of notebookArtifactStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const top = frame?.firstElementChild;
    if (!top) continue;
    top.setAttribute("data-testid", id);
    if (top.tagName.toLowerCase() !== "div" || !top.classList.contains("flex-col")) continue;
    top.firstElementChild?.setAttribute("data-testid", `${id}-meta`);
    frame?.querySelectorAll("section").forEach((section, index) => {
      section.setAttribute("data-testid", `${id}-cell-${index}`);
      Array.from(section.children).slice(1).forEach((output, outputIndex) => output.setAttribute("data-testid", `${id}-cell-${index}-output-${outputIndex}`));
    });
  }
};

export function NotebookArtifactFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {notebookArtifactStates.map(({ id, width, height, direction, content, sizeBytes }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
            <NotebookArtifact content={content} sizeBytes={sizeBytes} />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
