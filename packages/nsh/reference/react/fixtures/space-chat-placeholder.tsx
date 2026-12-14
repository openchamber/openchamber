import { useState } from "react";

import { SpaceChatPlaceholder } from "@/components/session/spaces/SpaceChatPlaceholder";
import { I18nProvider } from "@/lib/i18n";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore, type SpaceActionState } from "@/lib/spaces/spaces-store";

import { spaceChatPlaceholderStates } from "../../../src/ui/space-chat-placeholder.states";
import { Tag, Tagger } from "./tag";

const tagParts = (root: HTMLElement) => {
  for (const { id } of spaceChatPlaceholderStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    const column = unit.firstElementChild;
    const children = column ? [...column.children] : [];
    tag(children[0], "icon");
    tag(children[1], "title");
    const start = column?.querySelector(":scope > button");
    if (start) {
      tag(children[2], "description");
      tag(start, "start");
    } else {
      tag(children[2], "status");
    }
  }
};

export function SpaceChatPlaceholderFixture() {
  useState(() => {
    const journey = new Map<string, SpaceEntry>();
    const actions = new Map<string, SpaceActionState>();
    for (const state of spaceChatPlaceholderStates) {
      if (state.entry) journey.set(state.spaceId, state.entry);
      if (state.action) actions.set(state.spaceId, state.action);
    }
    useSpacesStore.setState({ journey, actions });
    return null;
  });
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {spaceChatPlaceholderStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height, display: "flex", flexDirection: "column" }}>
            <Tag id={state.id}>
              <SpaceChatPlaceholder directory={`/spaces/${state.spaceId}`} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
