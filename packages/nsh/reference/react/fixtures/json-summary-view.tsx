import { useLayoutEffect, useRef, useState } from "react";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { JsonSummaryView } from "@/components/chat/message/parts/JsonSummaryView";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { jsonSummaryViewStates } from "../../../src/ui/json-summary-view.states";
import type { JsonSummaryFixtureData } from "../../../src/ui/json-summary-view.states";

function tag(element: Element | null | undefined, id: string, visible: boolean) {
  if (visible) element?.setAttribute("data-testid", id);
  else element?.removeAttribute("data-testid");
}

function tagValue(node: Element | null | undefined, value: JsonSummaryFixtureData, id: string, visible = true, root = false) {
  if (!node) return;
  const record = value !== null && Object(value) === value && !Array.isArray(value);
  const entries: [string, JsonSummaryFixtureData][] = Array.isArray(value)
    ? value.flatMap((item, index) => [[String(index), item]])
    : record
      ? Object.entries(value ?? {})
        .filter(([key]) => !["id", "identifier", "title", "name"].includes(key))
        .map(([key, item]) => [`field-${encodeURIComponent(JSON.stringify(key).slice(1, -1)).replaceAll("-", "%2D")}`, item])
      : [];
  const details = node instanceof HTMLDetailsElement ? node : null;
  if (details) {
    const summary = details.firstElementChild;
    const panel = details.lastElementChild;
    tag(details, `${id}-section`, visible);
    tag(summary, `${id}-summary`, visible);
    tag(summary?.firstElementChild, `${id}-chevron`, visible);
    tag(panel, `${id}-body`, visible && details.open);
    tag(panel?.firstElementChild, `${id}-line`, visible && details.open);
    const content = panel?.lastElementChild;
    entries.forEach(([key, item], index) => tagValue(content?.children[index], item, `${id}-${key}`, visible && details.open));
  } else if (root && record) {
    entries.forEach(([key, item], index) => tagValue(node.lastElementChild?.children[index], item, `${id}-${key}`, visible));
  } else {
    tag(node, `${id}-row`, visible);
    const label = node.firstElementChild;
    const value = node.lastElementChild;
    if (label?.textContent) tag(label, `${id}-key`, visible);
    tag(value, `${id}-${value?.localName === "a" ? "link" : "value"}`, visible);
  }
}

function SummaryCase({ id, width, direction, props }: (typeof jsonSummaryViewStates)[number]) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const update = () => {
      const root = element.firstElementChild;
      if (root instanceof HTMLElement) root.style.display = "flow-root";
      tag(root, id, true);
      tagValue(root?.firstElementChild, props.data, id, true, true);
    };
    update();
    element.addEventListener("toggle", update, true);
    return () => element.removeEventListener("toggle", update, true);
  }, [id, props.data]);
  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <JsonSummaryView {...props} />
    </div>
  );
}

export function JsonSummaryViewFixture() {
  const selected = new URLSearchParams(location.search).get("case");
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:json-summary-view";
    return {
      childStores,
      runtimeKey,
      directory: "",
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => "", subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  useLayoutEffect(() => {
    const open = window.open;
    window.open = () => null;
    return () => { window.open = open; };
  }, []);
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={sync}>
        <SyncContext.Provider value={sync}>
          <ChatColumnSessionContext.Provider value={{ sessionId: null, directory: null }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 330px)", alignItems: "start", gap: 12, padding: 16 }}>
              {jsonSummaryViewStates.filter(({ id }) => !selected || id === selected).map((state) => <SummaryCase key={state.id} {...state} />)}
            </div>
          </ChatColumnSessionContext.Provider>
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
