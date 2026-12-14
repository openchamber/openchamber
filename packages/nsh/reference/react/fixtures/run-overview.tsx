import { useEffect, useState } from "react";

import { RunOverview } from "@/components/multirun/RunOverview";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { MISSING_RUN_KEY, RUN_FRAME } from "../../../src/ui/run-overview.states";

export function RunOverviewFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useState(() => {
    useUIStore.setState({ runOverviewKey: MISSING_RUN_KEY });
    return true;
  });
  useEffect(() => {
    if (!frame) return;
    const tag = () => {
      const surface = frame.firstElementChild?.firstElementChild;
      surface?.setAttribute("data-testid", "run-overview-missing");
    };
    const observer = new MutationObserver(tag);
    observer.observe(frame, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div ref={setFrame} data-testid="fixture" style={{ ...RUN_FRAME, position: "relative" }}>
      <I18nProvider>
        <TooltipProvider>
          <RunOverview />
        </TooltipProvider>
      </I18nProvider>
    </div>
  );
}
