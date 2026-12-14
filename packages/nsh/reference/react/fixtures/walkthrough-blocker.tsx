import { WalkthroughBlocker } from "@/components/views/walkthrough/WalkthroughBlocker";
import { I18nProvider } from "@/lib/i18n";

import { walkthroughBlockerStates } from "../../../src/ui/walkthrough-blocker.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const ignore = () => undefined;

function tagParts(root: HTMLElement) {
  for (const { id } of walkthroughBlockerStates) {
    const blocker = root.querySelector(`[data-testid="${id}"]`);
    if (!blocker) continue;
    blocker.querySelector("h3")?.setAttribute("data-testid", `${id}-title`);
    blocker.querySelector("h3 + p")?.setAttribute("data-testid", `${id}-description`);
    blocker.querySelector(":scope > div")?.setAttribute("data-testid", `${id}-choose`);
    const last = blocker.lastElementChild;
    if (last?.tagName === "BUTTON") last.setAttribute("data-testid", `${id}-retry`);
  }
  root.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", "walkthrough-blocker-empty-diff-retry-tooltip");
}

export function WalkthroughBlockerFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {walkthroughBlockerStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <WalkthroughBlocker {...props} onRetry={ignore} onModelSaved={ignore} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
