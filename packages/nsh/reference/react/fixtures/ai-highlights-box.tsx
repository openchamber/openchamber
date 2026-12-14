import { Popover } from "@base-ui/react/popover";

import { AIHighlightsBox } from "@/components/views/git/AIHighlightsBox";
import { I18nProvider } from "@/lib/i18n";

import { aiHighlightsBoxStates } from "../../../src/ui/ai-highlights-box.states";
import { Tag, Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const { id } of aiHighlightsBoxStates) {
    const box = root.querySelector(`[data-testid="${id}"]`);
    const button = box?.querySelector("button");
    button?.setAttribute("data-testid", `${id}-insert`);
    box?.querySelectorAll("li").forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-highlight-${index}`);
    });

    const popupId = button?.getAttribute("aria-describedby");
    if (popupId) document.getElementById(popupId)?.setAttribute("data-testid", `${id}-insert-tooltip`);
  }
}

export function AIHighlightsBoxFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <Popover.Root>
        <Popover.Portal keepMounted container={document.getElementById("fixture")}>
          <div className="flex flex-col items-start gap-3 bg-background p-4 pt-12 pe-20 text-foreground">
            {aiHighlightsBoxStates.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <Tag id={id}>
                  <AIHighlightsBox {...props} onInsert={() => undefined} />
                </Tag>
              </div>
            ))}
          </div>
        </Popover.Portal>
      </Popover.Root>
    </I18nProvider>
  );
}
