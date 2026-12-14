import { useState } from "react";

import { Button } from "@/components/ui/button";
import { WalkthroughToc } from "@/components/views/walkthrough/WalkthroughToc";
import { I18nProvider } from "@/lib/i18n";

import { walkthroughTocStates } from "../../../src/ui/walkthrough-toc.states";
import type { WalkthroughTocState } from "../../../src/ui/walkthrough-toc.states";
import { Tagger } from "./tag";

const scrollCase = new URLSearchParams(location.search).get("case") === "walkthrough-toc-scroll";

function tagParts(root: HTMLElement) {
  for (const { id, view } of walkthroughTocStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    if (!frame) continue;
    frame.firstElementChild?.setAttribute("data-testid", id);
    frame.querySelectorAll("section").forEach((section, index) => {
      const chapter = view.chapters[index]?.chapter.id;
      if (chapter) section.setAttribute("data-testid", `${id}-chapter-${chapter}`);
    });
    frame.querySelectorAll("li > button").forEach((button, index) => {
      const stop = view.stops[index]?.stop.id;
      if (!stop) return;
      button.setAttribute("data-testid", `${id}-stop-${stop}`);
      button.querySelector(":scope > span > span")?.setAttribute("data-testid", `${id}-stop-${stop}-badge`);
      button.querySelector(":scope > span:nth-child(2)")?.setAttribute("data-testid", `${id}-stop-${stop}-files`);
    });
  }
}

function State({ state }: { state: WalkthroughTocState }) {
  const { id, frameWidth, height, direction, view, visitedStopIds, reviewedPaths, totalFileCount, width } = state;
  const [active, setActive] = useState(state.activeStopId);
  const [visited] = useState(() => new Set(visitedStopIds));
  const [reviewed] = useState(() => (reviewedPaths ? new Set(reviewedPaths) : undefined));
  return (
    <div dir={direction} data-testid={`${id}-frame`} className="relative flex" style={{ width: frameWidth, height }}>
      <WalkthroughToc
        view={view}
        activeStopId={active}
        visitedStopIds={visited}
        reviewedPaths={reviewed}
        totalFileCount={totalFileCount}
        width={width}
        onSelectStop={setActive}
      />
      {scrollCase ? <Button data-testid="walkthrough-toc-jump" size="xs" className="absolute end-0 top-0" onClick={() => setActive("s5")}>Jump to last stop</Button> : null}
    </div>
  );
}

export function WalkthroughTocFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {walkthroughTocStates.filter(({ id }) => !scrollCase || id === "walkthrough-toc-scroll").map((state) => (
          <State key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
