import { useCallback } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ImageArtifact } from "@/components/views/files/previews/ImageArtifact";
import { I18nProvider } from "@/lib/i18n";

import { imageArtifactStates } from "../../../src/ui/image-artifact.states";
import { Tag, Tagger } from "./tag";

const noop = () => {};

const tag = (element: Element | null | undefined, id: string, on = true) => {
  if (!element) return;
  if (on) element.setAttribute("data-testid", id);
  else if (element.getAttribute("data-testid") === id) element.removeAttribute("data-testid");
};

export function ImageArtifactFixture() {
  const apply = useCallback((root: HTMLElement) => {
    for (const { id, props } of imageArtifactStates) {
      const view = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
      if (!view) continue;
      const [bar, viewer] = Array.from(view.children);
      tag(bar, `${id}-bar`);
      const actions = bar ? Array.from(bar.querySelectorAll("button")) : [];
      const names = ["zoom-out", "actual", "zoom-in", "fit", "fullscreen"];
      actions.forEach((button, index) => tag(button, `${id}-${names[index]}`));
      tag(viewer, `${id}-viewer`);
      if (!viewer) continue;
      const image = viewer.querySelector("img");
      tag(image, `${id}-image`, image ? !image.classList.contains("invisible") : false);
      tag(viewer.querySelector(".overlay-scrollbar-target")?.firstElementChild, `${id}-content`);
      const failed = viewer.firstElementChild && !viewer.firstElementChild.classList.contains("overlay-scrollbar-wrapper") && viewer.firstElementChild.querySelector("button")
        ? viewer.firstElementChild
        : null;
      tag(failed, `${id}-failed`);
      if (failed) {
        const texts = failed.querySelectorAll(":scope > div > div");
        tag(texts[0], `${id}-failed-title`);
        tag(texts[1], `${id}-failed-description`);
        tag(failed.querySelector("button"), `${id}-retry`);
      }
      const loading = Array.from(viewer.children).find((child) => child.classList.contains("pointer-events-none"));
      tag(loading, `${id}-loading`);
      tag(loading?.querySelector("[data-spinner]"), `${id}-loading-spinner`);
      tag(loading?.querySelector(":scope > span"), `${id}-loading-label`);
      if (props.neighbors) {
        const neighbors = Array.from(viewer.querySelectorAll(":scope > button"));
        tag(neighbors[0], `${id}-previous`);
        tag(neighbors[1], `${id}-next`);
      }
    }
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {imageArtifactStates.map(({ id, width, height, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
              <Tag id={id}>
                <ImageArtifact
                  src={props.src}
                  name={props.name}
                  sizeBytes={props.sizeBytes}
                  lead={props.lead}
                  neighbors={props.neighbors
                    ? { previous: { name: props.neighbors.previous, open: noop }, next: { name: props.neighbors.next, open: noop } }
                    : null}
                  fullscreen={props.fullscreen ? { active: props.fullscreen.active, toggle: noop } : undefined}
                />
              </Tag>
            </div>
          ))}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}
