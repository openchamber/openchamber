import * as React from "react";

import { JsonTreeView } from "@/components/ui/JsonTreeView";
import { I18nProvider } from "@/lib/i18n";

import { jsonTreeStates } from "../../../src/ui/json-tree/json-tree.states";
import type { JsonTreeState } from "../../../src/ui/json-tree/json-tree.states";

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagTree(box: HTMLElement, id: string) {
  const view = box.firstElementChild;
  tag(view, id);
  const card = view?.querySelector(".oc-surface-code.rounded-md");
  if (card) {
    tag(card, `${id}-card`);
    tag(card.children[0], `${id}-title`);
    tag(card.children[1], `${id}-message`);
    return;
  }
  const [toolbar, body] = [...(view?.children ?? [])];
  const [expand, collapse] = [...(toolbar?.querySelectorAll("button") ?? [])];
  tag(expand, `${id}-expand`);
  tag(collapse, `${id}-collapse`);
  tag(body, `${id}-body`);
  body?.querySelectorAll(".font-mono.whitespace-nowrap").forEach((row, index) => {
    tag(row, `${id}-row-${index}`);
    tag(row.querySelector("button"), `${id}-toggle-${index}`);
    const key = row.querySelector("span.font-semibold");
    tag(key, `${id}-key-${index}`);
    tag(key?.nextElementSibling, `${id}-colon-${index}`);
    tag(row.lastElementChild, `${id}-value-${index}`);
  });
}

function Tree(props: { state: JsonTreeState }) {
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (box.current) tagTree(box.current, props.state.id);
  }, [props.state.id]);
  return (
    <div ref={box} style={{ width: 360, height: props.state.height, display: "flex", flexDirection: "column" }}>
      <JsonTreeView
        jsonString={props.state.json}
        format={props.state.format}
        initiallyExpandedDepth={props.state.initiallyExpandedDepth}
        className="h-full"
      />
    </div>
  );
}

export function JsonTreeFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 16, padding: 16, width: 784 }}>
        {jsonTreeStates.map((state) => (
          <Tree key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
