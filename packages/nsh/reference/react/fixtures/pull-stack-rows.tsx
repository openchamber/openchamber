import { useState } from "react";

import { PullStackRows } from "@/components/references/PullStackRows";
import type { PullRequestStackLayer } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";

import { pullStackRowsStates } from "../../../src/ui/pull-stack-rows.states";
import { Tagger } from "./tag";

function tagRows(root: HTMLElement) {
  for (const { id, props } of pullStackRowsStates) {
    const list = root.querySelector(`[data-testid="${id}-frame"] > ol`);
    if (!list) continue;
    list.setAttribute("data-testid", id);
    [...props.stack.layers].reverse().forEach((layer, index) => {
      const row = list.children[index]?.firstElementChild;
      const rowID = `${id}-${layer.number}`;
      row?.setAttribute("data-testid", rowID);
      row?.children[0]?.setAttribute("data-testid", `${rowID}-icon`);
      row?.children[1]?.setAttribute("data-testid", `${rowID}-number`);
      row?.children[2]?.setAttribute("data-testid", `${rowID}-title`);
    });
    const trunk = list.lastElementChild;
    trunk?.setAttribute("data-testid", `${id}-trunk`);
    trunk?.children[0]?.setAttribute("data-testid", `${id}-trunk-icon`);
    trunk?.children[1]?.setAttribute("data-testid", `${id}-trunk-branch`);
  }
}

function StackFrame({ state, dynamic }: { state: (typeof pullStackRowsStates)[number]; dynamic: boolean }) {
  const { id, width, direction, interactive, props } = state;
  const [opened, setOpened] = useState<PullRequestStackLayer | null>(null);
  const [current, setCurrent] = useState(props.current);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <PullStackRows {...props} current={current} onOpen={interactive ? setOpened : undefined} />
      {dynamic ? <button type="button" data-testid={`${id}-switch-current`} onClick={() => setCurrent(105)}>Change current layer</button> : null}
      {opened ? <div className="typography-meta" data-testid={`${id}-opened-${opened.number}`}>{opened.title}</div> : null}
    </div>
  );
}

export function PullStackRowsFixture() {
  const dynamic = new URLSearchParams(location.search).get("state") === "pull-stack-rows-current-changes";
  const states = dynamic ? pullStackRowsStates.slice(0, 1) : pullStackRowsStates;
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 p-4 text-foreground">
        {states.map((state) => <StackFrame key={state.id} state={state} dynamic={dynamic} />)}
        <Tagger apply={tagRows} />
      </div>
    </I18nProvider>
  );
}
