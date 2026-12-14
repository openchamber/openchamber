import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { PdfArtifact } from "@/components/views/files/previews/PdfArtifact";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { openPdfFor, PDF_DOWNLOAD_KEY, pdfArtifactStates } from "../../../src/ui/pdf-artifact.states";
import { Tagger } from "./tag";

let viewerEnabled = true;
Object.defineProperty(navigator, "pdfViewerEnabled", { configurable: true, get: () => viewerEnabled });

function WithViewer({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  viewerEnabled = enabled;
  return children;
}

const BUTTONS: ReadonlyArray<[string, string]> = [
  ["filesView.artifact.pdf.zoomOut", "zoom-out"],
  ["filesView.artifact.pdf.actualTitle", "actual"],
  ["filesView.artifact.pdf.zoomIn", "zoom-in"],
  ["filesView.artifact.pdf.fitTitle", "fit"],
];

function makeTag(t: (key: string) => string) {
  return (root: HTMLElement) => {
    for (const { id, kind } of pdfArtifactStates) {
      const unit = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
      if (!unit) continue;
      unit.setAttribute("data-testid", id);
      if (kind === "viewer") {
        unit.querySelector("iframe")?.setAttribute("data-testid", `${id}-webview`);
        continue;
      }
      unit.children[0]?.setAttribute("data-testid", `${id}-meta`);
      for (const [key, suffix] of BUTTONS) {
        unit.querySelector(`button[aria-label="${t(key)}"]`)?.setAttribute("data-testid", `${id}-${suffix}`);
      }
      const body = unit.children[1];
      if (!body) continue;
      if (kind === "loading") body.setAttribute("data-testid", `${id}-loading`);
      if (kind === "unreadable" || kind === "read-failed") {
        body.setAttribute("data-testid", `${id}-failed`);
        body.firstElementChild?.setAttribute("data-testid", `${id}-message`);
      }
      if (body.classList.contains("overlay-scrollbar-wrapper")) body.setAttribute("data-testid", `${id}-viewport`);
      for (const page of unit.querySelectorAll("[data-pdf-page]")) {
        page.setAttribute("data-testid", `${id}-page-${page.getAttribute("data-pdf-page")}`);
      }
    }
  };
}

function Frames() {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={makeTag(t)} />
      {pdfArtifactStates.map(({ id, width, height, direction, kind, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
          <WithViewer enabled={kind === "viewer"}>
            <PdfArtifact
              {...props}
              openPdf={openPdfFor(kind)}
              download={<Button data-testid={`${id}-download`} variant="outline" size="sm">{t(PDF_DOWNLOAD_KEY)}</Button>}
            />
          </WithViewer>
        </div>
      ))}
    </div>
  );
}

export function PdfArtifactFixture() {
  return (
    <I18nProvider>
      <Frames />
    </I18nProvider>
  );
}
