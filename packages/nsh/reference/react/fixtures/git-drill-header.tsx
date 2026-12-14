import { useState } from "react";
import type { CSSProperties } from "react";
import { Popover } from "@base-ui/react/popover";

import { Icon } from "@/components/icon/Icon";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { GitDrillHeader } from "@/components/views/git/GitDrillHeader";
import { formatMessage } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { gitDrillHeaderStates } from "../../../src/ui/git-drill-header.states";
import type { GitDrillHeaderState } from "../../../src/ui/git-drill-header.states";
import { Tagger } from "./tag";

function tagHeaderParts(root: HTMLElement) {
  for (const { id } of gitDrillHeaderStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const back = frame?.querySelector('[data-slot="tooltip-trigger"]');
    back?.setAttribute("data-testid", `${id}-back`);
    const header = back?.parentElement;
    header?.setAttribute("data-testid", id);
    const title = header?.querySelector(':scope > div > [dir="auto"][title]:not([title=""])');
    title?.setAttribute("data-testid", `${id}-title`);
    frame?.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", `${id}-back-tooltip`);
  }
}

function HeaderFrame({ state }: { state: GitDrillHeaderState }) {
  const { id, width, direction, title, meta, focusOnMount, action } = state;
  const [focusRequested, setFocusRequested] = useState(focusOnMount);
  const [wentBack, setWentBack] = useState(false);
  const [refreshing, setRefreshing] = useState(action === "disabled");
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const style: CSSProperties & { "--oc-ui-start"?: string } = { width };
  if (direction === "rtl") style["--oc-ui-start"] = "right";
  return (
    <div ref={setFrame} data-testid={`${id}-frame`} dir={direction} style={style}>
      <Popover.Root>
        <Popover.Portal keepMounted container={frame}>
          <GitDrillHeader
            backLabel={formatMessage(french, "commitComparison.backToList")}
            title={wentBack ? formatMessage(french, "gitView.history.commitsPlaceholder") : title}
            meta={meta.map((part, index) => (
              <span
                key={index}
                data-testid={`${id}-meta-${index}`}
                className={index === 0 ? "min-w-0 truncate" : "shrink-0"}
              >
                {part}
              </span>
            ))}
            actions={action ? (
              <Button
                data-testid={`${id}-action`}
                size="sm"
                variant="ghost"
                className="size-7 p-0 text-muted-foreground hover:text-foreground"
                disabled={refreshing}
                aria-label={formatMessage(french, "session.githubIssuePicker.actions.refresh")}
                onClick={() => setRefreshing(true)}
              >
                <Icon name="refresh" className="size-4" />
              </Button>
            ) : null}
            focusOnMount={focusRequested}
            onFocused={() => setFocusRequested(false)}
            onBack={() => setWentBack(true)}
          />
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

export function GitDrillHeaderFixture() {
  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={150}>
      <Tagger apply={tagHeaderParts} />
      <div className="flex flex-col items-start gap-3 p-4">
        {gitDrillHeaderStates.map((state) => <HeaderFrame key={state.id} state={state} />)}
      </div>
    </TooltipProvider>
  );
}
