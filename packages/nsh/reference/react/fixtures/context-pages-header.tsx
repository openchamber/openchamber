import { useLayoutEffect, useState } from "react";

import { ContextPagesHeader } from "@/components/layout/ContextPagesHeader";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict } from "@/lib/i18n/messages/uk";
import { useUIStore } from "@/stores/useUIStore";

import {
  contextPagesHeaderChild,
  contextPagesHeaderFixtureTab,
  contextPagesHeaderLocale,
  contextPagesHeadersFor,
} from "../../../src/ui/context-pages-header.states";
import type { ContextPagesHeaderState } from "../../../src/ui/context-pages-header.states";
import { Tagger } from "./tag";

const states = contextPagesHeadersFor(new URLSearchParams(location.search).get("unit"));
const language = states[0]?.locale ?? contextPagesHeaderLocale;

function HeaderRow({ state }: { state: ContextPagesHeaderState }) {
  const tab = useUIStore((store) => contextPagesHeaderFixtureTab(store, state.props));
  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction} className="flex h-10 items-stretch" style={{ width: state.width }}>
      <ContextPagesHeader tab={tab} directoryKey={state.props.directoryKey}>
        <div data-testid={state.width >= 384 || state.props.tab?.mode !== "pages" ? `${state.id}-child` : undefined} className="flex min-w-0 flex-1 items-center">
          <span className="typography-ui-label text-foreground">{contextPagesHeaderChild}</span>
        </div>
      </ContextPagesHeader>
    </div>
  );
}

function tagHeaderParts(root: HTMLElement) {
  for (const { id, width, props } of states) {
    if (props.tab?.mode !== "pages") continue;
    const header = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    header?.setAttribute("data-testid", id);
    if (width >= 384) continue;
    const compact = header?.lastElementChild;
    compact?.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-back`);
    compact?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-list-icon`);
    compact?.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-label`);
  }
}

export function ContextPagesHeaderFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const { contextPanelByDirectory, contextSurfaceZones } = useUIStore.getState();
    useI18nStore.setState({ locale: language, dictionary: language === "ar" ? arabic : dict });
    useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {} });
    setReady(true);
    return () => {
      useI18nStore.setState({ locale, dictionary });
      useUIStore.setState({ contextPanelByDirectory, contextSurfaceZones });
    };
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 p-4 antialiased">
        {states.map((state) => <HeaderRow key={state.id} state={state} />)}
        <Tagger apply={tagHeaderParts} />
      </div>
    </I18nProvider>
  );
}
