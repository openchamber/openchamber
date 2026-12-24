import { useLayoutEffect, useState } from "react";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { MobileModelButton } from "@/components/chat/MobileModelButton";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useConfigStore } from "@/stores/useConfigStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  mobileModelButtonConfig,
  mobileModelButtonLocale,
  mobileModelButtonSpace,
  mobileModelButtonUnknownSpace,
  mobileModelButtonStates,
} from "../../../src/ui/mobile-model-button.states";
import { Tagger } from "./tag";

const space: SpaceEntry = {
  id: mobileModelButtonSpace.split("/").at(-1) ?? "",
  name: "Fixture",
  placeId: "local",
  machine: null,
  projectDirectory: null,
  directory: mobileModelButtonSpace,
  projectFolder: { path: null, found: null },
  state: "running",
  stoppedIdle: false,
  step: null,
  failure: null,
  network: { mode: "allowlist", domains: [] },
  grants: [],
  access: "granted",
  needsAccess: [],
  accessFailures: [],
  damage: null,
  setup: null,
};

function tag(root: HTMLElement) {
  for (const { id } of mobileModelButtonStates) {
    const button = root.querySelector(`[data-testid="${id}-frame"] > button`);
    button?.setAttribute("data-testid", id);
    button?.querySelector("img, svg")?.setAttribute("data-testid", `${id}-icon`);
  }
}

function useConfigAgainAfterStoreStartReset(loadedLocale: string) {
  useLayoutEffect(() => {
    useConfigStore.setState(mobileModelButtonConfig);
  }, [loadedLocale]);
}

export function MobileModelButtonFixture() {
  const [opened, setOpened] = useState<string | null>(null);
  const locale = useI18nStore((state) => state.locale);
  useConfigAgainAfterStoreStartReset(locale);
  useLayoutEffect(() => {
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, newSessionDraft: null });
    const unknown: SpaceEntry = {
      ...space,
      id: mobileModelButtonUnknownSpace.split("/").at(-1) ?? "",
      directory: mobileModelButtonUnknownSpace,
      access: "unknown",
    };
    useSpacesStore.setState({ journey: new Map([[space.id, space], [unknown.id, unknown]]) });
    void useI18nStore.getState().setLocale(mobileModelButtonLocale);
  }, []);

  if (locale !== mobileModelButtonLocale) return null;

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div dir="ltr" className="flex flex-col items-start gap-3 p-4">
        {mobileModelButtonStates.map(({ id, width, direction, disabled, props: { className, model, columnDirectory } }) => {
          const frame = (
            <div dir={direction} className="relative flex" data-testid={`${id}-frame`} style={{ width }}>
              <MobileModelButton model={model} className={className} onOpenModel={() => setOpened(id)} />
              {opened === id
                ? <div data-testid={`${id}-opened`} className="absolute end-0 top-2.5 size-2 rounded-full bg-primary" />
                : null}
            </div>
          );
          return (
            <ChatColumnSessionContext.Provider key={id} value={{ sessionId: null, directory: columnDirectory ?? null }}>
              {disabled ? <fieldset disabled className="m-0 min-w-0 border-0 p-0">{frame}</fieldset> : frame}
            </ChatColumnSessionContext.Provider>
          );
        })}
      </div>
    </I18nProvider>
  );
}
