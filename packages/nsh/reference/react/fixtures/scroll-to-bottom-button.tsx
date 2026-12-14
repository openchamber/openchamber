import { OpenCode } from "@opencode/client";

import ScrollToBottomButton from "@/components/chat/components/ScrollToBottomButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { SyncProvider } from "@/sync/sync-context";

import { SCROLL_BOTTOM_FRAME_HEIGHT, scrollToBottomButtonStates } from "../../../src/ui/scroll-to-bottom-button.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://scroll.test", fetch: () => new Promise<Response>(() => undefined) });

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of scrollToBottomButtonStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"] .absolute`);
    if (!root) continue;
    tag(root, id);
    const pill = root.querySelector(".oc-surface-floating");
    tag(pill, `${id}-pill`);
    const buttons = [...(pill?.querySelectorAll("button") ?? [])];
    tag(buttons.shift(), `${id}-bottom`);
  }
};

export function ScrollToBottomButtonFixture() {
  return (
    <SyncProvider sdk={sdk} directory="">
      <I18nProvider>
        <TooltipProvider>
          <Tagger apply={tagAll} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {scrollToBottomButtonStates.map(({ id, width, direction, props }) => (
              <div
                key={id}
                dir={direction}
                data-testid={`${id}-frame`}
                style={{ width, height: SCROLL_BOTTOM_FRAME_HEIGHT, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}
              >
                <div style={{ position: "relative", height: 8, width: "100%" }}>
                  <ScrollToBottomButton {...props} onClick={() => undefined} />
                </div>
              </div>
            ))}
          </div>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
