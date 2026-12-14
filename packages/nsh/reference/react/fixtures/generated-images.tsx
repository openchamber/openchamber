import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { GeneratedImages } from "@/components/chat/message/parts/GeneratedImages";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { I18nProvider } from "@/lib/i18n";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { generatedImagesPart, generatedImagesStates } from "../../../src/ui/generated-images.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://images.test", fetch: () => new Promise<Response>(() => undefined) });

const DIRECTORY = "/workspace/openchamber";

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of generatedImagesStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"] [data-generated-images]`);
    if (!root) continue;
    root.setAttribute("data-testid", id);
    [...root.children].forEach((image, index) => {
      const imageID = `${id}-image-${index}`;
      image.setAttribute("data-testid", imageID);
      const toolbar = image.firstElementChild;
      toolbar?.setAttribute("data-testid", `${imageID}-toolbar`);
      toolbar?.querySelector("button")?.setAttribute("data-testid", `${imageID}-download`);
    });
  }
};

export function GeneratedImagesFixture() {
  const [api] = useState(() => createWebAPIs());
  useEffect(() => {
    useContextWindowStore.setState({ followedDirectory: DIRECTORY });
  }, []);
  return (
    <SyncProvider sdk={sdk} directory={DIRECTORY}>
      <I18nProvider>
        <TooltipProvider>
          <RuntimeAPIContext.Provider value={api}>
            <Tagger apply={tagAll} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {generatedImagesStates.map(({ id, width, direction, props }) => (
                <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                  <GeneratedImages {...props} part={generatedImagesPart} />
                </div>
              ))}
            </div>
          </RuntimeAPIContext.Provider>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
